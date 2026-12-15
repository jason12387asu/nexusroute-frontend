import Stripe from 'stripe'
import {randomUUID} from 'node:crypto'
import {ensure,now} from './db.js'
export function commerce(d,env){
  const {one,run,tx,audit,move,db}=d
  const stripe=env.STRIPE_SECRET&&env.STRIPE_WEBHOOK?new Stripe(env.STRIPE_SECRET,{timeout:12000}):null
  const buy=env.PROCURE_ENABLED==='yes'&&env.PROCURE_TOKEN&&env.PROCURE_URL?.startsWith('https://')&&env.PROCURE_VENDOR
  db.exec(`CREATE TABLE IF NOT EXISTS purchases(id TEXT PRIMARY KEY,order_id TEXT UNIQUE,vendor TEXT,cents INTEGER,state TEXT,created INTEGER,receipt TEXT) STRICT;
  CREATE INDEX IF NOT EXISTS purchase_time ON purchases(created)`)
  const lookup=id=>one('SELECT * FROM orders WHERE id=?',id)
  function queue(order){
    const cap=Number(env.PROCURE_DAILY_CENTS),max=Number(env.PROCURE_MAX_CENTS),bp=Number(env.PROCURE_BP)
    if(!buy||![cap,max,bp].every(n=>Number.isSafeInteger(n)&&n>0)||bp>10000)return
    const cents=Math.floor(order.amount/10000*bp/10000)
    if(!cents||cents>max||cents+one('SELECT COALESCE(SUM(cents),0) s FROM purchases WHERE created>?',now()-86400000).s>cap){
      audit(null,'采购超限',order.id);return
    }
    run("INSERT INTO purchases VALUES(?,?,?,?,'queued',?,NULL)",randomUUID(),order.id,buy,cents,now())
  }
  async function dispatch(){
    if(!buy)return
    const item=one("SELECT * FROM purchases WHERE vendor=? AND state='queued' ORDER BY created LIMIT 1",buy)
    if(!item||!run("UPDATE purchases SET state='sending' WHERE id=? AND state='queued'",item.id).changes)return
    try{
      const r=await fetch(env.PROCURE_URL,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json','Authorization':'Bearer '+env.PROCURE_TOKEN,'Idempotency-Key':item.id},signal:AbortSignal.timeout(10000),body:JSON.stringify({reference:item.id,currency:'USD',amount_cents:item.cents})})
      ensure(r.ok)
      const v=await r.json()
      ensure(v.reference===item.id&&v.currency==='USD'&&v.amount_cents===item.cents&&v.status==='fulfilled'&&typeof v.receipt==='string'&&v.receipt.length>0&&v.receipt.length<150)
      run("UPDATE purchases SET state='fulfilled',receipt=? WHERE id=?",v.receipt,item.id)
      audit(null,'采购已确认',item.id)
    }catch{
      run("UPDATE purchases SET state='review' WHERE id=?",item.id)
      audit(null,'采购待人工核对',item.id)
    }
  }
  async function checkout(user,body,idem){
    ensure(stripe,503,'支付待配置')
    const cents=body.cents
    ensure(Number.isInteger(cents)&&cents>=100&&cents<=100000)
    const order=tx(()=>{
      const old=one('SELECT * FROM orders WHERE user=? AND idem=?',user,idem)
      if(old){ensure(old.kind==='deposit'&&old.amount===cents*10000&&old.status==='pending'&&now()-old.created<3600000,409);return old}
      const id=randomUUID()
      run("INSERT INTO orders VALUES(?,?,'deposit',?,'pending',?,?)",id,user,cents*10000,now(),idem)
      return lookup(id)
    })
    const base=env.ORIGIN+'/api-keys/ApiKeysBilling.html'
    const s=await stripe.checkout.sessions.create({mode:'payment',allowed_payment_method_types:['card'],client_reference_id:order.id,line_items:[{price_data:{currency:'usd',unit_amount:cents,product_data:{name:'Che API 账户充值'}},quantity:1}],success_url:base+'?service=wallet',cancel_url:base+'?service=wallet'},{idempotencyKey:order.id})
    ensure(s.url?.startsWith('https://checkout.stripe.com/'),502)
    run("INSERT OR IGNORE INTO payments VALUES(?,?,?,'pending',?)",s.id,order.id,order.amount,now())
    return {url:s.url}
  }
  function webhook(raw,sig){
    ensure(stripe,503)
    let event
    try{event=stripe.webhooks.constructEvent(raw,sig,env.STRIPE_WEBHOOK)}catch{ensure(false,400)}
    ensure(event.livemode===env.STRIPE_SECRET.startsWith('sk_live_'))
    if(!['checkout.session.completed','checkout.session.async_payment_succeeded','checkout.session.expired'].includes(event.type))return
    const s=event.data.object
    tx(()=>{
      const order=lookup(s.client_reference_id)
      if(!order)return
      const p=one('SELECT * FROM payments WHERE id=? AND order_id=?',s.id,order.id)
      ensure(p&&s.mode==='payment'&&s.currency==='usd'&&s.amount_total*10000===order.amount&&p.amount===order.amount,409)
      if(order.status!=='pending')return
      const paid=s.payment_status==='paid'
      if(!paid&&event.type!=='checkout.session.expired')return
      const state=paid?'paid':'expired'
      run('UPDATE payments SET status=? WHERE id=?',state,p.id)
      run('UPDATE orders SET status=? WHERE id=?',state,order.id)
      if(paid){move(order.user,order.amount,0,'充值',order.id);queue(order)}
      audit(order.user,state,order.id)
    })
  }
  function plan(user,id,idem){
    return tx(()=>{
      const p=one('SELECT * FROM plans WHERE id=? AND active=1',id)
      ensure(p,404)
      const old=one('SELECT * FROM orders WHERE user=? AND idem=?',user,idem)
      if(old){ensure(old.kind==='plan:'+id,409);return {id:old.id}}
      const ref=randomUUID()
      run("INSERT INTO orders VALUES(?,?,?,?,'paid',?,?)",ref,user,'plan:'+id,p.cost,now(),idem)
      move(user,-p.cost,p.credits,'购买套餐',ref)
      return {id:ref}
    })
  }
  function refund(user,id){
    const order=lookup(id)
    ensure(order&&order.user===user&&order.kind==='deposit'&&order.status==='paid',409)
    run("UPDATE orders SET status='refund_requested' WHERE id=?",id)
    audit(user,'申请退款',id)
  }
  async function reconcile(actor,id){
    ensure(stripe,503)
    const p=one('SELECT * FROM payments WHERE order_id=?',id)
    ensure(p,404)
    const s=await stripe.checkout.sessions.retrieve(p.id,{expand:['payment_intent.latest_charge']})
    const result=typeof s.payment_intent==='object'?s.payment_intent?.latest_charge:null
    const charge=typeof result==='object'?result:null
    ensure(charge?.refunded===true&&charge.currency==='usd'&&charge.amount_refunded*10000===p.amount,409,'尚未核实全额退款')
    tx(()=>{
      const order=lookup(id)
      ensure(['paid','refund_requested'].includes(order.status),409)
      move(order.user,-order.amount,0,'退款',id)
      run("UPDATE orders SET status='refunded' WHERE id=?",id)
      run("UPDATE payments SET status='refunded' WHERE id=?",p.id)
      audit(actor,'核实退款',id)
    })
  }
  return {checkout,webhook,plan,refund,dispatch,reconcile,enabled:!!stripe,procure:!!buy}
}
