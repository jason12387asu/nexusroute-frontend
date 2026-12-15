import {argon2,randomBytes,randomInt,timingSafeEqual,randomUUID} from 'node:crypto'
import {promisify} from 'node:util'
import {createTransport} from 'nodemailer'
import {hash,token,now,ensure} from './db.js'
const derive=promisify(argon2)
async function password(value,salt=randomBytes(16).toString('hex')){
  ensure(typeof value==='string'&&value.length>=10&&value.length<=128,400,'密码需为 10–128 个字符')
  const key=await derive('argon2id',{message:value,nonce:Buffer.from(salt,'hex'),memory:32768,parallelism:1,passes:3,tagLength:32})
  return salt+':'+key.toString('hex')
}
export async function auth(d,env,limit){
  const {one,run,tx,audit}=d
  const mail=env.SMTP_URL&&env.MAIL_FROM?createTransport(env.SMTP_URL):null
  const secure=env.ORIGIN.startsWith('https:')
  const name=secure?'__Host-che':'che'
  const cookie=(res,v,age)=>res.setHeader('Set-Cookie',name+'='+v+'; HttpOnly; SameSite=Lax; Path=/; Max-Age='+age+(secure?'; Secure':''))
  function create(email,encoded,role){
    return tx(()=>{
      ensure(!one('SELECT 1 FROM users WHERE email=?',email),409,'邮箱已注册')
      const id=run('INSERT INTO users(email,password,role,created) VALUES(?,?,?,?)',email,encoded,role,now()).lastInsertRowid
      run('INSERT INTO wallets(user) VALUES(?)',id)
      audit(id,'创建账户',role)
      return id
    })
  }
  const admin=env.ADMIN_EMAIL?.toLowerCase()
  if(admin&&env.ADMIN_PASSWORD&&!one('SELECT 1 FROM users WHERE email=?',admin))create(admin,await password(env.ADMIN_PASSWORD),'admin')
  function current(req){
    const val=req.headers.cookie?.split(/;\s*/).find(x=>x.startsWith(name+'='))?.slice(name.length+1)
    if(!val)return
    return one('SELECT u.id,u.email,u.role,s.id sid FROM users u JOIN sessions s ON u.id=s.user WHERE u.banned=0 AND s.digest=? AND s.expires>?',hash(val),now())
  }
  function consume(email,purpose,code){
    const c=one('SELECT * FROM codes WHERE email=? AND purpose=?',email,purpose)
    ensure(c&&c.tries<5&&c.expires>now(),400,'验证码无效或过期')
    run('UPDATE codes SET tries=tries+1 WHERE email=? AND purpose=?',email,purpose)
    ensure(hash(String(code))===c.digest,400,'验证码无效或过期')
    run('DELETE FROM codes WHERE email=? AND purpose=?',email,purpose)
  }
  let pending=0
  async function handle(method,b,req,res,ip){
    const email=String(b.email||'').trim().toLowerCase()
    ensure(/^[^\s@,<>;]+@[^\s@,<>;]+\.[^\s@,<>;]+$/.test(email)&&email.length<255,400,'请填写有效邮箱')
    limit('auth:'+ip,30);limit('auth:'+email,12)
    const u=one('SELECT * FROM users WHERE email=?',email)
    if(method==='send'){
      ensure(mail,503,'邮件服务待配置')
      ensure(['register','otp','reset'].includes(b.purpose))
      limit('mail:'+email,1)
      const code=String(randomInt(100000,1000000))
      run('INSERT OR REPLACE INTO codes VALUES(?,?,?,?,0)',email,b.purpose,hash(code),now()+600000)
      await mail.sendMail({to:email,from:env.MAIL_FROM,subject:'车叔叔 API 邮箱验证',text:'验证码 '+code+'，10 分钟内有效。请勿转发。'})
      return {}
    }
    ensure(pending<4,429)
    pending++
    try{
      let id=u?.id
      if(method==='register'){
        ensure(email!==admin,403)
        ensure(mail||env.ALLOW_PASSWORD_SIGNUP==='yes',503,'注册待配置')
        const encoded=await password(b.password)
        if(mail)consume(email,method,b.code)
        id=create(email,encoded,'user')
      }else if(method==='reset'){
        ensure(u?.role!=='admin',403,'管理员请通过受控运维流程恢复')
        const encoded=await password(b.password)
        consume(email,method,b.code)
        ensure(u,400)
        tx(()=>{
          run('UPDATE users SET password=? WHERE id=?',encoded,id)
          run('DELETE FROM sessions WHERE user=?',id)
          audit(id,'密码重设','')
        })
        return {}
      }else if(method==='login'){
        const check=await password(b.password,u?.password.split(':')[0])
        ensure(u&&timingSafeEqual(Buffer.from(check),Buffer.from(u.password))&&one('SELECT 1 FROM users WHERE id=? AND password=?',id,u.password),401,'邮箱或密码不正确')
        if(u.role==='admin'&&env.NODE_ENV==='production'){
          if(!b.code){
            ensure(mail,503,'管理员邮件验证待配置')
            limit('admin-mail:'+email,1)
            const code=String(randomInt(100000,1000000))
            run('INSERT OR REPLACE INTO codes VALUES(?,?,?,?,0)',email,'admin',hash(code),now()+300000)
            await mail.sendMail({to:email,from:env.MAIL_FROM,subject:'车叔叔 API 管理登录',text:'管理员验证码 '+code+'，5 分钟内有效。请勿转发。'})
            return {challenge:true}
          }
          consume(email,'admin',b.code)
        }
      }else{
        ensure(method==='otp'&&mail,400)
        ensure(u?.role!=='admin',403,'管理员需使用密码和二次验证')
        consume(email,method,b.code);ensure(u,401,'请先注册')
      }
      ensure(!u?.banned,403,'账户不可用')
      const secret=token(),lifetime=u?.role==='admin'?1800:604800
      run('INSERT INTO sessions VALUES(?,?,?,?,?)',randomUUID(),id,hash(secret),String(req.headers['user-agent']||'').slice(0,110),now()+lifetime*1000)
      cookie(res,secret,lifetime)
      audit(id,'登录',method)
      return {}
    }finally{pending--}
  }
  return {handle,current,mail:!!mail,logout:(res,u)=>{run('DELETE FROM sessions WHERE id=?',u.sid);cookie(res,'',0)}}
}
