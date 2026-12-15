import test from 'node:test'
import assert from 'node:assert/strict'
import {charge,engine,micro} from './prices.js'
import {open} from './db.js'
test('fixed precision micro USD and cache usage',()=>{
  assert.equal(charge({input:1000000,output:2000000,cached:100000},100,10,20),102)
  assert.equal(charge({input:15000,output:75000},1,0,0),1)
  assert.throws(()=>micro(-1))
  assert.throws(()=>charge({},10,0,11))
})
test('price review, profit warning, historic restoration, failed sync keeps price',async()=>{
  const d=open(':memory:'),p=engine(d,'http://invalid',{})
  const old=p.list()[0]
  p.stage({id:old.id,official:{input:100,output:390},buy:{input:30,output:80},source:old.source},null,'feed')
  assert.equal(p.list()[0].version,old.version)
  const r=d.one("SELECT * FROM price_history WHERE status='pending'")
  p.review(r.id,'approve',1)
  assert.equal(p.list(true)[0].loss,true)
  assert.equal(p.list()[0].live,false)
  p.review(old.version,'rollback',1)
  await assert.rejects(p.sync())
  assert.deepEqual(p.list()[0].sale,old.sale)
  d.db.close()
})
test('backup restores balances, clears sessions and never overwrites a target',async()=>{
  const {snapshot,restore}=await import('./backup.js')
  const {randomBytes}=await import('node:crypto')
  const {mkdtemp}=await import('node:fs/promises')
  const {tmpdir}=await import('node:os')
  const {join}=await import('node:path')
  const dir=await mkdtemp(join(tmpdir(),'che-sandbox-'))
  const key=randomBytes(32).toString('hex')
  const db=open(':memory:')
  const {commerce}=await import('./commerce.js')
  commerce(db,{})
  db.run("INSERT INTO users(email,password) VALUES('a@example.test','unused')")
  db.run("INSERT INTO sessions(id,user) VALUES('test',1)")
  db.run('INSERT INTO wallets VALUES(1,1500000,10000)')
  const file=await snapshot(db.db,dir,key),target=join(dir,'restored.db')
  await assert.rejects(restore(file,target,randomBytes(32).toString('hex')))
  await restore(file,target,key)
  await assert.rejects(restore(file,target,key))
  const next=open(target)
  assert.equal(next.one('SELECT balance FROM wallets').balance,1500000)
  assert.equal(next.all('SELECT * FROM sessions').length,0)
  db.db.close();next.db.close()
})
test('contract feed refresh, cost control and last good value on error',async t=>{
  const d=open(':memory:'),p=engine(d,'https://feed.example.test',{})
  const m=p.list()[0]
  let amount=8.1
  t.mock.method(globalThis,'fetch',async()=>({ok:true,json:async()=>[{id:m.id,official:{input:amount,output:40},source:m.source}]}))
  await p.sync()
  assert.equal(p.list()[0].sale.input,1036800)
  amount=-1
  await assert.rejects(p.sync())
  assert.equal(p.list()[0].sale.input,1036800)
  d.db.close()
})
test('supplier order is bounded, idempotent and independent of the customer session',async t=>{
  const {commerce}=await import('./commerce.js')
  const Stripe=(await import('stripe')).default
  const d=open(':memory:')
  const env={STRIPE_SECRET:'sk_test_fixture',STRIPE_WEBHOOK:'test_fixture',PROCURE_ENABLED:'yes',PROCURE_VENDOR:'test',PROCURE_DAILY_CENTS:'80',PROCURE_MAX_CENTS:'75',PROCURE_BP:'7000',PROCURE_TOKEN:'not-a-real-key',PROCURE_URL:'https://supplier.example.test'}
  const c=commerce(d,env)
  d.run("INSERT INTO users(email,password) VALUES('a@example.test','unused')")
  d.run('INSERT INTO wallets VALUES(1,0,0)')
  for(const id of ['a','b']){
    d.run("INSERT INTO orders VALUES(?,1,'deposit',1000000,'pending',0,?)",id,id)
    d.run("INSERT INTO payments VALUES(?,?,1000000,'pending',0)",id,id)
    const raw=JSON.stringify({type:'checkout.session.completed',livemode:false,data:{object:{id,client_reference_id:id,mode:'payment',currency:'usd',amount_total:100,payment_status:'paid'}}})
    const sig=new Stripe(env.STRIPE_SECRET).webhooks.generateTestHeaderString({payload:raw,secret:env.STRIPE_WEBHOOK})
    c.webhook(raw,sig);c.webhook(raw,sig)
  }
  let requests=0
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    requests++
    const payload=JSON.parse(opts.body)
    assert.equal(url,env.PROCURE_URL)
    assert.equal(payload.amount_cents,70)
    assert.deepEqual(Object.keys(payload).sort(),['amount_cents','currency','reference'])
    return {ok:true,json:async()=>({...payload,status:'fulfilled',receipt:'fixture'})}
  })
  await c.dispatch();await c.dispatch()
  assert.equal(requests,1)
  assert.equal(d.one('SELECT state FROM purchases').state,'fulfilled')
  assert.equal(d.one('SELECT balance FROM wallets').balance,2000000)
  d.db.close()
})
