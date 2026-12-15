import {randomUUID} from 'node:crypto'
import {now,ensure} from './db.js'
import {charge} from './prices.js'

export function gateway(d,pricing,channels){
  const {one,run,tx,move,audit}=d
  const busy=new Map()
  function reserve(user,m,idem,limit,bytes){
    const amount=charge({...m.sale,input:Math.max(m.sale.input,m.sale.cached||0)},bytes,limit,0)
    return tx(()=>{
      ensure(!one('SELECT 1 FROM usage_records WHERE user=? AND idem=?',user,idem),409,'重复请求')
      ensure(!one("SELECT 1 FROM usage_records WHERE user=? AND state='review'",user),409,'另有用量待核对')
      const w=one('SELECT * FROM wallets WHERE user=?',user)
      const credits=Math.min(amount,w.credits)
      const id=randomUUID()
      move(user,credits-amount,-credits,'预留',id)
      run("INSERT INTO usage_records(id,user,model,snapshot,state,created,idem) VALUES(?,?,?,?,'running',?,?)",id,user,m.id,JSON.stringify(m),now(),idem)
      return id
    })
  }
  function settle(id,usage,failed=false){
    tx(()=>{
      const log=one("SELECT * FROM usage_records WHERE id=? AND state IN ('running','review')",id)
      ensure(log,409)
      const held=one("SELECT * FROM wallet_transactions WHERE ref=? AND reason='预留'",id)
      const m=JSON.parse(log.snapshot)
      const input=failed?0:usage?.prompt_tokens,output=failed?0:usage?.completion_tokens
      const cached=failed?0:usage?.prompt_tokens_details?.cached_tokens??0
      const total=charge(m.sale,input,output,cached),cost=charge(m.buy,input,output,cached)
      const credits=Math.min(-held.credits,total)
      move(log.user,-held.amount-total+credits,-held.credits-credits,failed?'退回':'结算',id)
      run('UPDATE usage_records SET input=?,output=?,cached=?,amount=?,cost=?,state=? WHERE id=?',input,output,cached,total,cost,failed?'failed':'done',id)
      if(cost>total)audit(null,'请求亏损',id)
    })
  }
  async function chat(user,body,idem,res){
    const m=pricing.list(true).find(x=>x.id===body.model&&x.live)
    ensure(m,404,'模型暂不可用')
    const channel=channels[m.channel]
    const messages=body.messages
    ensure(Array.isArray(messages)&&messages.length>0&&messages.length<=100&&messages.every(x=>x&&['system','user','assistant'].includes(x.role)&&typeof x.content==='string'))
    const limit=body.max_tokens??1024
    ensure(Number.isInteger(limit)&&limit>0&&limit<=8192)
    ensure(Object.keys(body).every(k=>['model','messages','max_tokens','stream','temperature','stream_options'].includes(k)),400,'当前仅支持文本对话')
    const payload={model:m.upstream,messages:messages.map(({role,content})=>({role,content})),stream:body.stream===true,max_tokens:limit}
    if(body.temperature!=null){ensure(Number.isFinite(body.temperature)&&body.temperature>=0&&body.temperature<=2);payload.temperature=body.temperature}
    if(payload.stream)payload.stream_options={include_usage:true}
    const n=busy.get(user)||0
    ensure(n<3,429,'并发请求过多')
    const bytes=Buffer.byteLength(JSON.stringify(payload.messages))+32*messages.length+128
    ensure(bytes<95000,413,'请缩短输入')
    const id=reserve(user,m,idem,limit,bytes)
    busy.set(user,n+1)
    let done=false,usage
    res.setHeader('X-Request-Id',id)
    try{
      const r=await fetch(channel.base+'/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+channel.key,'Content-Type':'application/json'},redirect:'error',body:JSON.stringify(payload),signal:AbortSignal.timeout(90000)})
      if(!r.ok){
        settle(id,null,true);done=true
        ensure(false,r.status===429?429:502,'上游未接受请求')
      }
      if(payload.stream){
        ensure(r.headers.get('content-type')?.includes('text/event-stream'),502)
        res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','X-Accel-Buffering':'no'})
        const decoder=new TextDecoder()
        let buf='',end=false
        for await(const part of r.body){
          buf+=decoder.decode(part,{stream:true})
          ensure(buf.length<2000000,502)
          const lines=buf.split(/\r?\n/);buf=lines.pop()
          for(const line of lines){
            if(!line.startsWith('data:'))continue
            const data=line.slice(5).trim()
            if(!data)continue
            if(data==='[DONE]'){end=true;break}
            const event=JSON.parse(data)
            ensure(Array.isArray(event.choices)&&!event.error,502)
            usage=event.usage??usage
            if(!res.destroyed)res.write('data: '+JSON.stringify({id,object:'chat.completion.chunk',model:m.id,created:event.created,choices:event.choices,usage:event.usage})+'\n\n')
          }
          if(end)break
        }
        ensure(end,502)
        settle(id,usage);done=true
        res.end('data: [DONE]\n\n')
      }else{
        const data=await r.json()
        ensure(Array.isArray(data.choices)&&data.choices.length>0,502)
        settle(id,data.usage);done=true
        return {id,model:m.id,object:'chat.completion',created:data.created,choices:data.choices,usage:data.usage}
      }
    }catch(e){
      if(!done){
        run("UPDATE usage_records SET state='review' WHERE id=? AND state='running'",id)
        audit(null,'用量待核对',id)
        ensure(false,502,'用量待核对，请勿重复请求')
      }
      throw e
    }finally{
      const count=busy.get(user)-1
      if(count)busy.set(user,count);else busy.delete(user)
    }
  }
  return {chat,settle}
}
