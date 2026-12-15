import {defaultBasisPoints,reference,reviewed} from './catalog.js'
import {ensure,now} from './db.js'
export const fields=['input','output','cached','image','audio','video']
export function micro(n){
  ensure(typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=100000&&Math.abs(n*1e6-Math.round(n*1e6))<1e-5)
  return Math.round(n*1e6)
}
export function charge(price,input,output,cache){
  ensure([input,output,cache].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=10000000)&&cache<=input)
  const v=BigInt(price.input)*BigInt(input-cache)+BigInt(price.output)*BigInt(output)+BigInt(price.cached??price.input)*BigInt(cache)
  return Number((v+999999n)/1000000n)
}
function clean(row){
  ensure(row&&row.input!=null&&row.output!=null)
  return Object.fromEntries(fields.filter(k=>row[k]!=null).map(k=>[k,micro(row[k])]))
}
export function engine(d,feed,channels){
  const {one,all,run,tx,audit,setting,set}=d
  const get=id=>one('SELECT * FROM model_prices WHERE model=?',id)
  function make(row,origin){
    const official=clean(row.official),buy=row.buy?clean(row.buy):null
    const bp=Number(setting('bp',String(defaultBasisPoints)))
    const sale=Object.fromEntries(Object.entries(official).map(([k,v])=>[k,Math.round(v*bp/10000)]))
    const loss=buy&&fields.some(k=>(buy[k]??(k==='cached'?buy.input:0))>(sale[k]??(k==='cached'?sale.input:0)))
    ensure(typeof row.source==='string'&&/^https:\/\/[^\s]{3,300}$/.test(row.source))
    const url=new URL(row.source)
    ensure(!url.username&&!url.password&&url.protocol==='https:')
    return {official,buy,sale,bp,source:url.href,origin,loss:!!loss}
  }
  function write(id,rate,status,actor){
    const value=JSON.stringify(rate)
    const prev=get(id)?.version??0
    const v=run('INSERT INTO price_history(model,rate,prev,status,time) VALUES(?,?,?,?,?)',id,value,prev,status,now()).lastInsertRowid
    if(status==='active')run('INSERT OR REPLACE INTO model_prices VALUES(?,?,?)',id,v,value)
    if(rate.loss)audit(actor,'亏损预警',id)
    return v
  }
  function stage(row,actor,origin='manual'){
    ensure(reference.some(m=>m.id===row.id))
    const next=make(row,origin)
    const current=JSON.parse(get(row.id).rate)
    if(JSON.stringify(next)===JSON.stringify(current))return
    const anomaly=next.source!==current.source||next.loss||current.bp!==next.bp||['official','buy'].some(k=>fields.some(f=>{
      const was=current[k]?.[f],n=next[k]?.[f]
      return was!==n&&(was==null||n==null||Math.abs(n-was)>was*0.2||n===0)
    }))
    const state=actor||anomaly?'pending':'active'
    if(state==='pending'&&one("SELECT id FROM price_history WHERE model=? AND rate=? AND status='pending'",row.id,JSON.stringify(next)))return
    write(row.id,next,state,actor)
    audit(actor,state==='pending'?'价格待审核':'价格同步',row.id)
  }
  tx(()=>{
    for(const id of Object.keys(channels))run('INSERT OR IGNORE INTO api_channels(id) VALUES(?)',id)
    for(const m of reference){
      run('INSERT OR IGNORE INTO models(id,upstream) VALUES(?,?)',m.id,m.id)
      if(!get(m.id))write(m.id,make({official:{input:m.official[0],output:m.official[1]},source:m.source},'catalog:'+reviewed),'active',null)
    }
  })
  function review(version,action,actor){
    const h=one('SELECT * FROM price_history WHERE id=?',version)
    ensure(h,404)
    if(action==='rollback'){
      ensure(h.status==='active')
      write(h.model,JSON.parse(h.rate),'active',actor)
    }else{
      ensure(h.status==='pending',409,'已处理')
      if(action==='approve'){
        ensure(h.prev===get(h.model).version,409,'基准价格已变更，请重新提交')
        run('UPDATE model_prices SET rate=?,version=? WHERE model=?',h.rate,h.id,h.model)
      }else ensure(action==='reject')
      run('UPDATE price_history SET status=? WHERE id=?',action==='approve'?'active':'rejected',version)
    }
    audit(actor,action,version)
  }
  function list(admin=false){
    return all(`SELECT m.*,p.version,p.rate,h.time,c.enabled AS online FROM models m JOIN model_prices p ON p.model=m.id JOIN price_history h ON h.id=p.version LEFT JOIN api_channels c ON c.id=m.channel`).map(m=>{
      const {buy,loss,...publicRate}=JSON.parse(m.rate)
      const live=!!(m.enabled&&m.online&&channels[m.channel]&&buy&&!loss&&publicRate.sale.input&&publicRate.sale.output)
      return {id:m.id,version:m.version,time:m.time,live,...publicRate,...(admin?{buy,loss,channel:m.channel,upstream:m.upstream,enabled:m.enabled}:{})}
    })
  }
  let running=false
  async function sync(actor=null){
    ensure(!running,409);running=true
    try{
      if(feed){
        ensure(feed.startsWith('https://'))
        const res=await fetch(feed,{redirect:'error',signal:AbortSignal.timeout(12000)})
        ensure(res.ok,502)
        const rows=await res.json()
        ensure(Array.isArray(rows)&&rows.length>0&&rows.length<=reference.length&&new Set(rows.map(r=>r.id)).size===rows.length)
        tx(()=>{for(const r of rows)stage(r,null,'feed')})
      }
      set('check',now());audit(actor,feed?'价格源检查成功':'使用人工核价，无自动报价源',reviewed)
    }catch{
      audit(actor,'价格同步失败','已保留有效版本');ensure(false,502,'价格同步失败')
    }finally{running=false}
  }
  return {stage,review,list,sync}
}
