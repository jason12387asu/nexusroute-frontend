import {schedule} from './backup.js'
import {defaultBasisPoints} from './catalog.js'
import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {RequestError,open,ensure,hash,token,now} from './db.js'
import {auth} from './auth.js'
import {gateway} from './gateway.js'
import {engine,micro} from './prices.js'
import {commerce} from './commerce.js'
const ok={success:true}
function text(v,max=80){ensure(typeof v==='string'&&v.trim()&&v.length<=max);return v.trim()}
export async function create(env=process.env){
  const origin=env.ORIGIN
  ensure(origin&&new URL(origin).origin===origin&&(origin.startsWith('https:')||/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)),500,'设置 ORIGIN')
  if(env.NODE_ENV==='production'){
    ensure(origin.startsWith('https://')&&env.BACKUP_KEY,500,'生产需 HTTPS 与备份密钥')
    ensure(!env.ADMIN_EMAIL||(env.SMTP_URL&&env.MAIL_FROM),500,'管理员邮箱验证待配置')
    ensure(!env.ADMIN_PASSWORD||env.ADMIN_PASSWORD.length>=16,500,'管理员密码至少 16 位')
    ensure(!env.STRIPE_SECRET||env.STRIPE_WEBHOOK,500,'支付回调待配置')
    ensure(env.PROCURE_ENABLED!=='yes'||(env.PROCURE_TOKEN&&env.PROCURE_VENDOR&&env.PROCURE_URL?.startsWith('https://')&&[env.PROCURE_MAX_CENTS,env.PROCURE_DAILY_CENTS,env.PROCURE_BP].every(v=>Number.isSafeInteger(+v)&&+v>0)&&+env.PROCURE_BP<=10000),500,'采购配置不完整')
    ensure(!env.STRIPE_SECRET||env.STRIPE_SECRET.startsWith('sk_live_'),500,'生产支付配置无效')
    ensure(env.ALLOW_PASSWORD_SIGNUP!=='yes',500,'生产必须使用邮箱验证')
  }
  const channels=JSON.parse(env.UPSTREAMS||'{}')
  for(const [key,c] of Object.entries(channels)){
    ensure(/^[a-z0-9_-]{1,36}$/.test(key)&&c.base&&c.key&&c.base.endsWith('/v1')&&(new URL(c.base).protocol==='https:'||env.NODE_ENV==='test'&&c.base.startsWith('http://127.0.0.1:')))
  }
  const d=open(env.DB_FILE||'data/che.sqlite')
  const {all,one,run,tx,audit,setting,set}=d
  run("UPDATE usage_records SET state='review' WHERE state='running'")
  run('DELETE FROM sessions WHERE expires<?',now())
  const stopBackup=schedule(d,env)
  const hits=new Map()
  function limit(id,n){
    if(!hits.has(id)&&hits.size>100000)ensure(false,429)
    const val=(hits.get(id)||0)+1;hits.set(id,val);ensure(val<=n,429,'请求过于频繁')
  }
  const a=await auth(d,env,limit),p=engine(d,env.PRICE_FEED_URL,channels),g=gateway(d,p,channels),c=commerce(d,env)
  run("UPDATE purchases SET state='review' WHERE state='sending'")
  let last=Number(setting('check','0'))
  const clock=setInterval(()=>{
    hits.clear()
    run('DELETE FROM sessions WHERE expires<?',now());run('DELETE FROM codes WHERE expires<?',now())
    if(now()-Math.max(last,Number(setting('check','0')))>=Number(setting('hours','6'))*3600000){
      last=now();p.sync().catch(()=>{})
    }
  },60000)
  const worker=setInterval(()=>c.dispatch().catch(()=>{}),10000)
  const accounts=(actor)=>({
    user:actor,wallet:one('SELECT balance,credits FROM wallets WHERE user=?',actor.id),
    sessions:all('SELECT id,device,expires FROM sessions WHERE user=? AND expires>?',actor.id,now()),
    keys:all('SELECT id,name,prefix,created FROM api_keys WHERE user=?',actor.id),
    orders:all('SELECT * FROM orders WHERE user=? ORDER BY created DESC LIMIT 50',actor.id),
    transactions:all('SELECT * FROM wallet_transactions WHERE user=? ORDER BY id DESC LIMIT 100',actor.id),
    usage:all('SELECT id,model,input,output,cached,amount,state,created FROM usage_records WHERE user=? ORDER BY created DESC LIMIT 100',actor.id),
    totals:one("SELECT SUM(input+output) tokens,SUM(amount) amount FROM usage_records WHERE user=? AND state='done'",actor.id)
  })
  function admin(){
    return {
      users:all('SELECT u.id,u.email,u.banned,u.role,w.balance FROM users u JOIN wallets w ON w.user=u.id ORDER BY u.id DESC LIMIT 300'),
      orders:all('SELECT * FROM orders ORDER BY created DESC LIMIT 100'),
      purchases:all('SELECT * FROM purchases ORDER BY created DESC LIMIT 80'),
      prices:p.list(true),history:all('SELECT * FROM price_history ORDER BY id DESC LIMIT 100'),
      channels:all('SELECT * FROM api_channels'),plans:all('SELECT * FROM plans'),
      logs:all('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 100'),
      pending:all("SELECT id,user,model,created FROM usage_records WHERE state='review'"),
      bp:Number(setting('bp',String(defaultBasisPoints))),hours:Number(setting('hours','6')),feed:!!env.PRICE_FEED_URL,procure:c.procure,
      stats:one("SELECT SUM(input+output) tokens,SUM(amount) revenue,SUM(cost) cost FROM usage_records WHERE state='done'")
    }
  }
  async function manage(route,b,u){
    if(route==='sync'){await p.sync(u);return ok}
    if(route==='refund'){await c.reconcile(u,b.id);return ok}
    if(route==='settle'){
      ensure(b.failed===true||b.usage?.prompt_tokens>=0)
      g.settle(text(b.id),b.usage,b.failed===true);audit(u,route,b.id);return ok
    }
    return tx(()=>{
      switch(route){
        case 'user':
          ensure(run("UPDATE users SET banned=? WHERE id=? AND role='user'",+!!b.banned,b.id).changes,403)
          if(b.banned)run('DELETE FROM sessions WHERE user=?',b.id)
          break
        case 'channel':ensure(run('UPDATE api_channels SET enabled=? WHERE id=?',+!!b.enabled,b.id).changes);break
        case 'model':
          ensure(Object.hasOwn(channels,b.channel)&&/^[-a-z0-9_./:]{1,120}$/i.test(b.upstream))
          ensure(run('UPDATE models SET channel=?,upstream=?,enabled=? WHERE id=?',b.channel,b.upstream,+!!b.enabled,b.id).changes);break
        case 'plan':{
          const price=micro(b.cost),credits=micro(b.credits)
          ensure(price>0&&credits>0)
          run('INSERT OR REPLACE INTO plans VALUES(?,?,?,?,?)',text(b.id),text(b.title),price,credits,+!!b.active);break
        }
        case 'settings':{
          ensure(Number.isInteger(b.hours)&&b.hours>=1&&b.hours<=168&&Number.isInteger(b.bp)&&b.bp>0&&b.bp<=10000)
          const old=Number(setting('bp',String(defaultBasisPoints)))
          set('hours',b.hours);set('bp',b.bp);set('notice',String(b.notice||'').slice(0,500))
          const dollars=x=>x&&Object.fromEntries(Object.entries(x).map(([k,v])=>[k,v/1e6]))
          if(old!==b.bp)for(const m of p.list(true))p.stage({...m,official:dollars(m.official),buy:dollars(m.buy)},u)
          break
        }
        case 'price':p.stage(b,u);break
        case 'review':p.review(b.id,b.action,u);break
        default:ensure(false,404)
      }
      audit(u,route,b.id??'设置');return ok
    })
  }
  async function route(req,res,path){
    const ip=env.TRUST_PROXY==='yes'?req.headers['x-real-ip']||req.socket.remoteAddress:req.socket.remoteAddress
    const post=req.method==='POST'
    ensure(post||req.method==='GET',405)
    limit('ip:'+ip,240)
    if(!post&&path==='/health')return ok
    if(!post&&path==='/api/catalog')return {bp:Number(setting('bp',String(defaultBasisPoints))),models:p.list(),check:Number(setting('check','0')),notice:setting('notice'),plans:all('SELECT * FROM plans WHERE active=1'),mail:a.mail,pay:c.enabled,signup:a.mail||env.ALLOW_PASSWORD_SIGNUP==='yes'}
    const bearer=path.startsWith('/v1/')
    const hook=path==='/api/stripe'&&post
    if(post&&!bearer&&!hook){
      ensure(req.headers.origin===origin&&req.headers['content-type']?.split(';')[0]==='application/json',403,'请求来源无效')
    }
    let b={}
    if(post){
      const chunks=[];let size=0
      for await(const buf of req){size+=buf.length;ensure(size<=(hook?1000000:150000),413);chunks.push(buf)}
      const raw=Buffer.concat(chunks)
      if(hook){c.webhook(raw,req.headers['stripe-signature']);return ok}
      try{b=JSON.parse(raw.toString())}catch{ensure(false)}
      ensure(b&&typeof b==='object'&&!Array.isArray(b))
    }
    if(post&&/^\/api\/auth\/(login|register|otp|send|reset)$/.test(path))return a.handle(path.split('/').pop(),b,req,res,ip)
    const u=bearer?one("SELECT u.id,u.role,u.banned FROM api_keys k JOIN users u ON k.user=u.id WHERE k.digest=?",hash(req.headers.authorization?.match(/^Bearer (che_[\w-]+)$/)?.[1]||'')):a.current(req)
    ensure(u,401,'请先登录或提供有效密钥')
    ensure(!u.banned,403,'账户已停用')
    const id=u.id
    limit('user:'+id,120)
    const idem=text(req.headers['idempotency-key']||randomUUID(),100)
    if(!post&&path==='/v1/models')return {object:'list',data:p.list().filter(m=>m.live).map(m=>({id:m.id,object:'model',owned_by:'che'}))}
    if(post&&['/v1/chat/completions','/api/chat'].includes(path))return g.chat(id,b,idem,res)
    if(!post&&path==='/api/me')return accounts(u)
    if(path==='/api/admin'||path.startsWith('/api/admin/')){
      ensure(!bearer&&u.role==='admin',403,'需要管理员权限')
      if(!post&&path==='/api/admin')return admin()
      if(post)return manage(path.slice('/api/admin/'.length),b,id)
    }
    if(post){
      switch(path){
        case '/api/logout':a.logout(res,u);return ok
        case '/api/session/revoke':ensure(run('DELETE FROM sessions WHERE id=? AND user=?',b.id,id).changes,404);break
        case '/api/keys':{
          ensure(Number(one('SELECT COUNT(*) n FROM api_keys WHERE user=?',id).n)<50)
          const key='che_'+token()
          run('INSERT INTO api_keys VALUES(?,?,?,?,?,?)',randomUUID(),id,hash(key),text(b.name,40),key.slice(0,11),now())
          audit(id,'创建密钥',key.slice(0,11));return {key}
        }
        case '/api/keys/revoke':ensure(run('DELETE FROM api_keys WHERE id=? AND user=?',b.id,id).changes,404);break
        case '/api/checkout':return c.checkout(id,b,idem)
        case '/api/plans':return c.plan(id,b.id,idem)
        case '/api/refund':c.refund(id,b.id);break
        default:ensure(false,404)
      }
      audit(id,path,b.id);return ok
    }
    ensure(false,404)
  }
  const server=createServer(async(req,res)=>{
    const path=req.url.split('?')[0]
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()')
    res.setHeader('Referrer-Policy','same-origin')
    res.setHeader('X-Frame-Options','DENY')
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'")
    res.setHeader('Content-Type','application/json; charset=utf-8')
    try{
      if(!/^\/(api\/|v1\/|health$)/.test(path)){
        const file=path==='/'?'/index.html':path
        ensure(/^\/[\w/-]+\.(html|js|css|svg|webp|png|txt)$/.test(file)&&['GET','HEAD'].includes(req.method),404)
        let content
        try{content=readFileSync('dist'+file)}catch{ensure(false,404)}
        res.setHeader('Content-Type',({js:'text/javascript',html:'text/html',css:'text/css',svg:'image/svg+xml',webp:'image/webp',png:'image/png',txt:'text/plain'})[file.split('.').pop()])
        res.setHeader('Cache-Control',file.endsWith('.webp')?'public,max-age=86400':'no-cache')
        res.end(content);return
      }
      const result=await route(req,res,path)
      if(!res.writableEnded)res.end(JSON.stringify(result))
    }catch(e){
      const message=e instanceof RequestError?e.message:'服务暂时不可用'
      if(!res.headersSent){res.statusCode=e instanceof RequestError?e.status:500;res.end(JSON.stringify({error:{message}}))}
      else res.end('data: {"error":{"message":"Incomplete usage"}}\n\n')
    }
  })
  server.requestTimeout=30000
  server.on('close',()=>{stopBackup();clearInterval(clock);clearInterval(worker);d.db.close()})
  return {server,d,p,c}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const {server}=await create()
  server.listen(Number(process.env.PORT||4174),process.env.HOST||'127.0.0.1')
}
