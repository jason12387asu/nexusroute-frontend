import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import Stripe from 'stripe'
import {create} from './server.js'
test('isolated account, payment, routing, concurrency, stream, ledger and access contracts',async t=>{
  let calls=0
  const source=createServer(async(req,res)=>{
    let raw=''
    for await(const b of req)raw+=b
    const q=JSON.parse(raw)
    assert.equal(q.model,'mapped')
    calls++
    const data={choices:[{message:{content:'fixture'}}],usage:{prompt_tokens:100,completion_tokens:10,total_tokens:110}}
    if(q.stream){
      res.setHeader('Content-Type','text/event-stream')
      res.end('data: '+JSON.stringify(data)+'\n\ndata: [DONE]\n\n')
    }else res.end(JSON.stringify(data))
  })
  source.listen(0,'127.0.0.1');await once(source,'listening')
  const origin='http://127.0.0.1:4174',pass='test-only-12345',secret='test_fixture'
  const env={ORIGIN:origin,ALLOW_PASSWORD_SIGNUP:'yes',DB_FILE:':memory:',NODE_ENV:'test',ADMIN_EMAIL:'admin@example.test',ADMIN_PASSWORD:pass,STRIPE_SECRET:'sk_test_fixture',STRIPE_WEBHOOK:secret,UPSTREAMS:JSON.stringify({demo:{base:'http://127.0.0.1:'+source.address().port+'/v1',key:'fixture'}})}
  const {server,d}=await create(env)
  t.after(()=>{server.close();source.close()})
  server.listen(0,'127.0.0.1');await once(server,'listening')
  const base='http://127.0.0.1:'+server.address().port
  async function req(path,cookie='',b,headers={},status=200){
    const r=await fetch(base+path,{method:b?'POST':'GET',headers:{cookie,origin,'content-type':'application/json',...headers},body:b?JSON.stringify(b):undefined})
    const data=await r.text()
    assert.equal(r.status,status,path+' '+data.slice(0,90))
    return {cookie:r.headers.get('set-cookie')?.split(';')[0],x:data.startsWith('data:')?data:JSON.parse(data)}
  }
  await req('/api/me','',null,{},401)
  await req('/v1/models','',null,{},401)
  const user=(await req('/api/auth/register','',{email:'u@example.test',password:pass})).cookie
  const other=(await req('/api/auth/register','',{email:'v@example.test',password:pass})).cookie
  const admin=(await req('/api/auth/login','',{email:env.ADMIN_EMAIL,password:pass})).cookie
  await req('/api/admin',user,null,{},403)
  const key=(await req('/api/keys',user,{name:'test'})).x.key
  const auth={authorization:'Bearer '+key}
  const me=(await req('/api/me',user)).x
  await req('/api/keys/revoke',other,{id:me.keys[0].id},{},404)
  assert.equal((await req('/api/me',other)).x.keys.length,0)
  const id='gpt-6.3-astra'
  await req('/api/admin/price',admin,{id,official:{input:8,output:40},buy:{input:0.5,output:1},source:'https://example.test/'})
  await req('/api/admin/review',admin,{id:d.one("SELECT id FROM price_history WHERE status='pending'").id,action:'approve'})
  await req('/api/admin/model',admin,{id,upstream:'mapped',channel:'demo',enabled:true})
  const body={model:id,messages:[{role:'user',content:'hi'}]}
  await req('/v1/chat/completions','',body,auth,402)
  d.run("INSERT INTO orders VALUES('order1',?,'deposit',1000000,'pending',0,'no')",me.user.id)
  d.run("INSERT INTO payments VALUES('pay1','order1',1000000,'pending',0)")
  const event={type:'checkout.session.completed',livemode:false,data:{object:{id:'pay1',client_reference_id:'order1',mode:'payment',currency:'usd',amount_total:100,payment_status:'paid'}}}
  const sig=new Stripe(env.STRIPE_SECRET).webhooks.generateTestHeaderString({payload:JSON.stringify(event),secret})
  for(let n=0;n<2;n++)await req('/api/stripe','',event,{'stripe-signature':sig})
  assert.equal((await req('/api/me',user)).x.wallet.balance,1000000)
  await Promise.all([0,1,2].map(n=>req('/v1/chat/completions','',body,{...auth,'idempotency-key':'r'+n})))
  await req('/v1/chat/completions','',body,{...auth,'idempotency-key':'r1'},409)
  const reply=await req('/v1/chat/completions','',{...body,stream:true},auth)
  assert.match(reply.x,/\[DONE\]/)
  const final=(await req('/api/me',user)).x
  assert.equal(final.wallet.balance,1000000-4*154)
  assert.equal(calls,4)
  assert.equal(final.totals.tokens,440)
  assert.equal(final.transactions.reduce((v,x)=>v+x.amount,0),final.wallet.balance)
  await req('/api/admin/plan',admin,{id:'p',title:'fixture',cost:0.9,credits:0.91,active:true})
  await req('/api/plans',user,{id:'p'})
  await req('/api/plans',user,{id:'p'},{},402)
  await req('/api/chat',user,body)
  assert.equal((await req('/api/me',user)).x.wallet.credits,910000-154)
  await req('/api/logout',user,{})
  await req('/api/me',user,null,{},401)
})
