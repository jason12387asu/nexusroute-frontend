import {marks,icons} from './marks.js'
import {config} from './config.js'
import {defaultBasisPoints,reference,reviewed,estimate,mergePricing} from './catalog.js'


const $=s=>document.querySelector(s)
const all=s=>[...document.querySelectorAll(s)]
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])
const i=(name,size=18)=>`<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</svg>`
const paths={home:'/',models:'/models/ModelsCatalog.html',prices:'/pricing/PricingUsage.html',compare:'/playground/InteractivePlayground.html',docs:'/docs.html',console:'/api-keys/ApiKeysBilling.html',detail:'/model-detail/ModelDetail.html'}
const names={home:'首页',models:'模型广场',prices:'价格',compare:'模型对比',docs:'接入文档'}
const page=Object.keys(paths).find(k=>paths[k]===location.pathname)||'home'
const params=new URLSearchParams(location.search)
const read=(k,d)=>{try{return JSON.parse(localStorage.getItem('che.'+k))??d}catch{return d}}
const save=(k,v)=>{try{localStorage.setItem('che.'+k,JSON.stringify(v))}catch{}}
let yuan=read('yuan',true),fav=new Set(read('favorites',[])),models=reference,ready=false,notice='服务筹备中',timer
const codeUrl=config.mode==='service'?location.origin+'/v1':config.mode==='live'?config.gateway+'/v1':'https://api.example.com/v1'
const money=n=>Number.isFinite(n)?(yuan?'¥':'$')+(n*(yuan?config.cny:1)).toLocaleString('en-US',{maximumFractionDigits:8,minimumFractionDigits:2}):'—'
const get=id=>models.find(m=>m.id===id)
const url=(where,m)=>paths[where]+(m?'?model='+encodeURIComponent(m.id):'')
const selected=()=>get(params.get('model'))||models[0]
const toast=t=>{clearTimeout(timer);$('#toast').textContent=t;timer=setTimeout(()=>$('#toast').textContent='',2300)}
const button=(href,label,type='',icon='arrow-right')=>`<a class="btn ${type}" href="${href}">${label}${icon?i(icon):''}</a>`
const brand=`<a class="brand" href="/"><img src="/brand.svg" width="37" height="37" alt="">车叔叔 <strong>API</strong></a>`
const mark=(m,cls='')=>`<span class="mark ${cls}">${marks[m.brand]||i('box',28)}</span>`
const status=m=>m.live?'网关价':'目标价'
const favBtn=m=>`<button class="icon fav" data-fav="${m.id}" aria-label="收藏 ${m.name}" aria-pressed="${fav.has(m.id)}">${i('bookmark')}</button>`
const moneySwitch=()=>`<button class="switch" data-money>${i('arrow-up-down',14)} ${yuan?'CNY ¥':'USD $'}</button>`
const details=m=>`<a class="modelLink" href="${url('detail',m)}">${mark(m)}<span><b>${m.name}</b><small>${m.provider}</small></span></a>`
const chips=m=>`<div class="chips">${m.tags.map(t=>`<span>${t}</span>`).join('')}</div>`
const options=(m,list=models)=>list.map(x=>`<option value="${x.id}" ${x===m?'selected':''}>${x.name}${x.live?' · 已接入':''}</option>`).join('')
const intro=(title,desc,action='')=>`<div class="intro row"><div><h1>${title}</h1><p>${desc}</p></div>${action}</div>`
const hint=()=>`<p class="hint">目标价仅供预算，已接入模型按网关价结算。具体折扣见模型详情。${yuan?'参考换算 1 USD ≈ '+config.cny+' CNY。':''} <a href="${paths.prices}#rules">计价说明 ↗</a></p>`
const copy=(s,label='')=>`<button class="copy" aria-label="复制${label||'内容'}" data-copy="${esc(s)}">${i('copy',16)}${label}</button>`
const action=(route,label,type='btn')=>`<button class="${type}" data-account="${route}">${label}</button>`
const tabs=Object.entries(names).map(([k,t])=>`<a href="${paths[k]}" class="${(page==='detail'?'models':page)===k?'active':''}">${t}</a>`).join('')
function chrome(){
  $('header').innerHTML=`<div class="wrap row bar">${brand}<nav>${tabs}</nav><div class="row tools"><button class="icon" data-search aria-label="搜索模型">${i('search',20)}</button>${action('sign-in','登录','login')}${action('dashboard','控制台','btn dark')}<button class="icon mobile" aria-expanded="false" aria-label="切换导航" data-menu>${i('menu',23)}</button></div></div>`
  $('footer').innerHTML=`<div class="wrap"><div class="row">${brand}<div class="links">${tabs}</div></div><div class="row legal"><span>© 2026 车叔叔 API</span><span>模型名称及商标归各自权利人所有</span></div></div>`
}
function card(m){
  return `<article class="card"><div class="row">${details(m)}${favBtn(m)}</div>
    <p>${m.description}</p>${chips(m)}
    <div class="cardPrice"><span>${status(m)} / 百万 Token</span>
    ${m.price?`<div><label>输入 <b>${money(m.price[0])}</b></label><label>输出 <b>${money(m.price[1])}</b></label></div>`:'按网关规则计费'}${i('arrow-up-right')}</div></article>`
}
function grid(list){return `<div class="grid">${list.map(card).join('')}</div>`}
function home(){
  return `<section class="hero"><div class="wrap">
    <div class="art" aria-hidden="true"><img src="/gateway.webp" width="1536" height="1024" alt="" fetchpriority="high"></div>
    <div class="headline"><h1>一个 API，<br>连接主流模型。</h1>
    <p>统一接口，按需切换模型。<br>目标价为官网标准价的 ${(publicInfo?.bp??defaultBasisPoints)/1000} 折。</p>
    <div class="buttons">${button(paths.models,'探索模型','blue',null)}${button(paths.docs,'接入文档','plain','chevron-right')}</div></div>
  </div></section>
  <section class="wrap section"><div class="row heading"><h2>精选模型</h2><a href="${paths.models}">查看全部 ${i('chevron-right',16)}</a></div><div class="spotlight">${grid(models.slice(0,6))}</div>${hint()}</section>
  <section class="wrap feature"><div><span class="eyebrow">${i('calculator',16)} 成本估算</span><h2>先算成本，再选模型。</h2><p>输入预计用量，比较官方价格和车叔叔 API 目标价。<br>按输入与输出分别计算，结果随用量实时更新。</p>${button(paths.prices,'查看完整定价','dark')}</div>${calc(selected())}</section>
  <section class="wrap section"><div class="row heading"><h2>从一次请求开始</h2><a href="${paths.docs}">接入文档 ${i('arrow-right',17)}</a></div>${sample(selected())}</section>`
}
let filters={text:params.get('q')||'',tag:'全部',provider:'',sort:'',saved:false,live:false}
function catalog(){
  const tags=['全部',...new Set(models.flatMap(m=>m.tags))]
  return `<section class="wrap page">${intro('模型广场',`浏览 ${models.length} 个模型，按能力、厂商和价格筛选。`,moneySwitch())}
    <div class="filters"><label class="input">${i('search')}<input id="query" type="search" placeholder="搜索模型、厂商或模型 ID" value="${esc(filters.text)}" aria-label="搜索模型"></label>
    <select id="provider" aria-label="厂商"><option value="">全部厂商</option>${[...new Set(models.map(m=>m.provider))].map(p=>`<option ${p===filters.provider?'selected':''}>${p}</option>`).join('')}</select>
    <select id="sort" aria-label="排序">${['推荐排序','输入价从低到高','输出价从低到高','名称 A–Z'].map((t,j)=>`<option value="${j}" ${filters.sort==j?'selected':''}>${t}</option>`).join('')}</select></div>
    <div class="row categories"><div class="pills">${tags.map(t=>`<button data-tag="${t}" aria-pressed="${filters.tag===t}">${t}</button>`).join('')}</div><div class="pills"><button data-toggle="live" aria-pressed="${filters.live}">已接入</button><button data-toggle="saved" aria-pressed="${filters.saved}">${i('bookmark',15)} 收藏</button></div></div>
    <div id="results"></div>${hint()}</section>`
}
function match(q,list=models){
  const strings=q.trim().toLowerCase().split(/\s+/)
  return list.filter(m=>strings.every(x=>[m.id,m.name,m.provider,...m.tags].join(' ').toLowerCase().includes(x)))
}
function filter(){
  const f=filters
  const result=match(f.text).filter(m=>(!f.provider||f.provider===m.provider)&&(f.tag==='全部'||m.tags.includes(f.tag))&&(!f.saved||fav.has(m.id))&&(!f.live||m.live))
  if(+f.sort===3)result.sort((a,b)=>a.name.localeCompare(b.name))
  else if(+f.sort)result.sort((a,b)=>(a.price?.[f.sort-1]??Infinity)-(b.price?.[f.sort-1]??Infinity))
  $('#results').innerHTML=result.length?grid(result):`<div class="empty">${i('search',26)}<h3>${f.live&&!models.some(x=>x.live)?'暂无已接入的模型':f.saved&&!fav.size?'还没有收藏模型':'没有符合条件的模型'}</h3><button data-clear class="btn">查看全部模型</button></div>`
}
let usage=[1000000,200000],calcId
function calc(m){
  const list=models.filter(x=>x.price)
  const active=list.find(x=>x.id===(calcId||m.id))||list[0]
  if(!active)return '<p>用量价格请查看网关。</p>'
  return `<div class="panel calc"><div class="row"><h3>费用计算器</h3>${moneySwitch()}</div>
  <label>选择模型<select id="calc">${options(active,list)}</select></label>
  <div class="pair">${usage.map((n,j)=>`<label>${j?'输出':'输入'} Token 总量<input type="number" min="0" step="1" max="1000000000000" class="tokens" value="${n}"></label>`).join('')}</div>
  <div id="total" aria-live="polite"></div></div>`
}
function updateCost(){
  const m=get($('#calc').value)
  calcId=m.id
  usage=all('.tokens').map(el=>el.valueAsNumber)
  const cost=estimate(m.price,...usage)
  $('#total').innerHTML=cost===null?'<p>请输入 0 至 1 万亿之间的整数。</p>':`<div class="pair"><div>${status(m)}合计<strong>${money(cost)}</strong></div><div>官网合计<strong>${money(estimate(m.official,...usage))}</strong></div></div><small>按多次请求累计，${m.scope||'默认分组标准文本计价'}。</small>`
}
const source=m=>m.source?`<a class="text" href="${m.source}" target="_blank" rel="noopener">官网定价 ${i('arrow-up-right',14)}</a>`:'—'
function pricing(){
  return `<section class="wrap page">${intro('透明定价','按 Token 用量计费。每个模型的输入和输出单独计算。')}
  <div class="pricing"><div><span class="eyebrow">${i('coins',16)} 目标定价</span><h2>官网标准价的 <em>${(publicInfo?.bp??defaultBasisPoints)/1000} 折</em></h2><p>每 100 美元官网用量，目标费用 ${((publicInfo?.bp??defaultBasisPoints)/100).toFixed(2)} 美元。未接入模型仅作参考，已接入模型按下表实际单价结算。</p><a href="#rates" class="text">查看模型单价 ↓</a></div>${calc(selected())}</div>
  <div class="row heading" id="rates"><h2>模型单价</h2>${moneySwitch()}</div>
  <p>每百万文本 Token · ${yuan?'人民币参考价，1 USD ≈ '+config.cny+' CNY':'美元'} · 基准数据 ${reviewed}${publicInfo?.check?' · 上次检查 '+new Date(publicInfo.check).toLocaleString():''}</p>
  <div class="table"><table><thead><tr><th>模型</th><th>官网输入 / 输出</th><th>车叔叔输入 / 输出</th><th>价格类型</th><th>来源</th></tr></thead>
  <tbody>${models.map(m=>`<tr><td>${details(m)}</td><td>${m.official?.map(money).join(' / ')||'—'}</td><td class="price">${m.price?.map(money).join(' / ')||'查看网关'}</td><td>${status(m)}</td><td>${source(m)}${m.rate?' <small>'+(m.rate.origin.startsWith('catalog:')?reviewed:new Date(m.rate.time).toLocaleDateString())+'</small>':''}</td></tr>`).join('')}</tbody></table></div>
  <div class="callout"><h3>套餐与充值</h3>${publicInfo?.plans.map(p=>`<p>${esc(p.title)} · ${money(p.cost/1e6)} / 额度 ${money(p.credits/1e6)}</p>`).join('')||'<p>暂无已发布套餐。</p>'}${action('wallet','查看钱包')}</div><h2 id="rules">计价说明</h2>${[['用量如何计费？','输入和输出分别乘以相应单价，合计后除以一百万。按多次请求的总用量估算，不包含缓存、工具、图片、音视频和长上下文附加费用。'],['为什么实际价格可能不同？','每个模型详情页都标明了参考价格适用的条件。厂商可能调整时段、地区与上下文档位。网关的分组倍率和充值汇率也可能变化，请以账户实际结算为准。'],['怎样充值与查看账单？','服务开放后，在控制台的钱包中查看可用方式并充值，在用量日志中核对每次请求。未开放的渠道无法收款。']].map(([q,a])=>`<details><summary>${q}${i('chevron-down')}</summary><p>${a}</p></details>`).join('')}</section>`
}
let language='cURL',snippet
function code(m){
  const data={model:m.id,messages:[{role:'user',content:'用一句话介绍你自己。'}]}
  const body=JSON.stringify(data,null,2)
  if(language==='Python')return `import os
from openai import OpenAI

client = OpenAI(
    base_url="${codeUrl}",
    api_key=os.environ["CHE_API_KEY"]
)
response = client.chat.completions.create(
    model="${m.id}",
    messages=[{"role": "user", "content": "用一句话介绍你自己。"}]
)
print(response.choices[0].message.content)`
  if(language==='Node.js')return `import OpenAI from "openai"

const client = new OpenAI({
  baseURL: "${codeUrl}",
  apiKey: process.env.CHE_API_KEY
})
const response = await client.chat.completions.create(${body})
console.log(response.choices[0].message.content)`
  return `curl ${codeUrl}/chat/completions \\
  -H "Authorization: Bearer $CHE_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '${body}'`
}
function sample(m){
  snippet=m
  return `<div id="sample"><div class="code"><div class="row"><div class="langs">${['cURL','Python','Node.js'].map(l=>`<button data-lang="${l}" aria-pressed="${l===language}">${l}</button>`).join('')}</div>${copy(code(m),'复制代码')}</div>
  <pre><code>${esc(code(m)).replace(/(&quot;.*?&quot;)/g,'<span>$1</span>')}</code></pre></div>
  <p class="hint">${!m.live?'仅供预览 · 该模型尚未接入，请勿发送密钥。':''}${language==='cURL'?'Bash / zsh':language==='Python'?'依赖 pip install openai':'依赖 npm install openai，使用 .mjs 文件'} · 在服务端设置 CHE_API_KEY。</p></div>`
}
function rateInfo(m){
  if(!m.rate)return ''
  const r=m.rate
  const extra=[['cached','缓存 / 百万'],['image','图片 / 张'],['audio','音频 / 分'],['video','视频 / 秒']].filter(([k])=>r.sale[k]!=null)
  return '核价 '+(r.origin.startsWith('catalog:')?reviewed:new Date(r.time).toLocaleString())+' · 目标折扣 '+r.bp/100+'%。'+extra.map(([k,t])=>t+' '+money(r.sale[k]/1e6)).join(' · ')
}
function detail(){
  const key=params.get('model')
  const slug=key?.split('/').pop().replace(/^deepseek-v4.1-flash$/,'deepseek-flash')
  const m=!key?selected():get(key)||get(slug)||models.find(m=>m.id===slug?.replaceAll('.','-'))
  if(!m)return `<div class="wrap empty"><h2>没有找到这个模型</h2>${button(paths.models,'返回模型广场')}</div>`
  document.title=m.name+' · 车叔叔 API'
  return `<section class="wrap page"><a class="text" href="${paths.models}">${i('arrow-left')} 模型广场</a>
  <div class="intro row"><div><div class="modelLink">${mark(m)}<h1>${m.name}</h1>${favBtn(m)}</div><p>${m.description}</p>${chips(m)}</div>
  <div class="buttons">${action('playground','在线对话')}${button(url('compare',m),'加入对比','','scale')}${action('keys','使用模型','btn blue')}</div></div>
  <div class="duo"><div class="panel"><h3>模型信息</h3>
  ${[['厂商',m.provider],['模型 ID',`${m.id} ${copy(m.id)}`],['上下文',m.context],['接入状态',m.live?'网关已列出':'待接入']].map(([l,r])=>`<div class="row line"><span>${l}</span><b>${r}</b></div>`).join('')}</div>
  <div class="panel"><div class="row"><h3>每百万 Token</h3>${moneySwitch()}</div>
  <div class="row line"><span>${status(m)} · 输入 / 输出</span><b class="price">${m.price?.map(money).join(' / ')||'查看网关'}</b></div>
  <div class="row line">${source(m)}<b>${m.official?.map(money).join(' / ')||'—'}</b></div><p class="hint">${m.scope||'以网关为准'}。${rateInfo(m)}${m.live?'':'目标价仅供估算，尚未开售。'}</p></div></div>
  <div class="row heading"><h2>请求示例</h2>${button(url('prices',m),'估算成本','','calculator')}</div>${sample(m)}${hint()}</section>`
}
let comparison,comparisonMode='cost',sortMetric='default',needle='',pickerOpen=true
function compared(){
  if(!comparison){
    const requested=params.getAll('model').filter(id=>get(id))
    const saved=read('comparison',[])
    const ids=Array.isArray(saved)?saved.filter(id=>get(id)):[]
    comparison=new Set([...requested,...(ids.length?ids:models.map(m=>m.id))])
  }
  return [...comparison].map(get).filter(Boolean)
}
function choices(){
  const found=match(needle)
  return found.length?found.map(m=>`<button type="button" data-pick="${m.id}" aria-pressed="${comparison.has(m.id)}">${mark(m)}<span>${esc(m.name)}</span>${i('check',15)}</button>`).join(''):'<p>没有匹配的模型，试试其他名称。</p>'
}
function matrix(){
  const list=compared(),cost=m=>estimate(m.price,1000000,200000)
  if(!list.length)return `<div class="empty"><h3>请选择想对比的模型</h3><button class="btn" data-choose="all">全部加入</button></div>`
  if(sortMetric!=='default'){
    const metric=m=>sortMetric==='total'?cost(m):m.price?.[sortMetric]
    list.sort((a,b)=>(metric(a)??Infinity)-(metric(b)??Infinity))
  }
  const rates=comparisonMode==='cost'
  const headings=rates?['模型','输入单价','输出单价','预估费用','官网预估','价格类型']:['模型','上下文','能力','适用场景','接入状态']
  return `<div class="matrix" tabindex="0" aria-label="模型对比表，可横向滚动"><table>
    <thead><tr>${headings.map(t=>`<th scope="col">${t}</th>`).join('')}</tr></thead>
    <tbody>${list.map(m=>`<tr data-model="${m.id}"><th scope="row">${details(m)}<button class="icon" data-pick="${m.id}" aria-label="移除 ${esc(m.name)}">${i('x',15)}</button></th>
    ${rates?`<td>${money(m.price?.[0])}</td><td>${money(m.price?.[1])}</td><td class="price">${money(cost(m))}</td><td>${money(estimate(m.official,1000000,200000))}</td><td>${status(m)}</td>`:
      `<td>${m.context}</td><td>${chips(m)}</td><td class="usecase">${esc(m.description)}</td><td>${m.live?'已接入':'待接入'}</td>`}</tr>`).join('')}</tbody></table></div>`
}
function compare(){
  const n=compared().length
  return `<section class="wrap page comparePage">${intro('模型对比','选择任意数量的模型，对比同等用量下的费用与能力。',moneySwitch())}
  <div class="panel picker"><div class="row">
    <button class="pickTitle" data-expand aria-expanded="${pickerOpen}">选择模型 <span id="count">${n} / ${models.length}</span> ${i('chevron-down',17)}</button>
    <div class="pickActions"><button data-choose="all">全选</button><button data-choose="none">清空</button></div>
  </div>
  <div id="pickerBody" ${pickerOpen?'':'hidden'}>
    <label class="input">${i('search')}<input id="findModel" type="search" aria-label="查找对比模型" placeholder="搜索模型、厂商或能力" value="${esc(needle)}"></label>
    <div class="choices">${choices()}</div>
  </div></div>
  <div class="row matrixTop"><div class="pills"><button data-metric="cost" aria-pressed="${comparisonMode==='cost'}">价格与成本</button><button data-metric="specs" aria-pressed="${comparisonMode==='specs'}">能力与规格</button></div>
  <select id="compareSort" aria-label="对比排序">${[['default','选择顺序'],['total','预估费用最低'],['0','输入价格最低'],['1','输出价格最低']].map(([k,v])=>`<option value="${k}" ${sortMetric===k?'selected':''}>${v}</option>`).join('')}</select></div>
  <p class="hint" id="basis" ${comparisonMode==='cost'?'':'hidden'}>单价按每百万文本 Token 展示。预估费用按累计 100 万输入、20 万输出计算。</p>
  <div id="matrixBox">${matrix()}</div>${hint()}
  <div class="callout row"><div><h3>打开对话实验室</h3><p>登录后可选择已接入模型，发送请求按实际用量计费。</p></div>${action('playground','打开实验室')}</div></section>`
}
function refreshMatrix(){
  const box=$('.matrix'),x=box?.scrollLeft||0,y=box?.scrollTop||0
  $('#matrixBox').innerHTML=matrix()
  $('.matrix')?.scrollTo(x,y)
  $('#count').textContent=comparison.size+' / '+models.length
  all('.choices [data-pick]').forEach(b=>b.setAttribute('aria-pressed',comparison.has(b.dataset.pick)))
}
document.addEventListener('click',e=>{
  const b=e.target.closest('.comparePage button')
  if(!b)return
  const d=b.dataset
  if('expand'in d){
    pickerOpen=!pickerOpen;$('#pickerBody').hidden=!pickerOpen;b.setAttribute('aria-expanded',pickerOpen)
  }
  if(d.metric){
    comparisonMode=d.metric
    all('[data-metric]').forEach(t=>t.setAttribute('aria-pressed',t===b))
    $('#basis').hidden=d.metric!=='cost'
    refreshMatrix()
  }
  if(d.pick||d.choose){
    if(d.choose)comparison=new Set(d.choose==='all'?models.map(m=>m.id):[])
    else if(comparison.has(d.pick))comparison.delete(d.pick)
    else comparison.add(d.pick)
    save('comparison',[...comparison]);refreshMatrix()
  }
})
document.addEventListener('input',e=>{
  if(e.target.id==='findModel'){needle=e.target.value;$('.choices').innerHTML=choices()}
})
document.addEventListener('change',e=>{
  if(e.target.id==='compareSort'){sortMetric=e.target.value;refreshMatrix()}
})

const endpoint=()=>`<div class="line row"><span>Base URL</span>${ready?`<b>${codeUrl} ${copy(codeUrl)}</b>`:'接入后开放'}</div>`
function docs(){
  return `<section class="wrap page docs">${intro('快速接入','使用 OpenAI 兼容的 Chat Completions 接口。',action('dashboard','控制台','btn dark'))}
  <div class="callout"><h3>01　配置账户</h3><p>注册并登录后，进入钱包确认余额。打开「API 密钥」创建应用专用密钥，设置预算，并将密钥保存到服务端环境变量 CHE_API_KEY。</p>${endpoint()}<p class="hint">${ready?'请勿在网页、移动应用或公开仓库中写入真实密钥。':'平台尚未开放调用，api.example.com 是占位地址，切勿向它发送密钥。'}</p></div>
  <div class="row heading"><h3>02　选择模型，发送请求</h3><select id="docModel" aria-label="选择示例模型">${options(selected())}</select></div>
  ${sample(selected())}<h3>03　核对结果与费用</h3><p>从 choices[0].message.content 读取回答，通过 usage 查看 Token 消耗。控制台的用量日志会显示实际计费。</p>
  <div class="panel">${[['401','检查环境变量是否设置，确认密钥有效。'],['403','核对账户余额、分组权限和密钥可用范围。'],['429','降低并发，按响应提示退避重试。'],['503','当前没有可用渠道，请稍后再试或更换模型。']].map(([n,t])=>`<div class="line row"><b>${n}</b><span>${t}</span></div>`).join('')}</div></section>`
}
function consoleHome(){
  const saved=models.filter(m=>fav.has(m.id))
  return `<section class="wrap page">${intro('开发者控制台',ready?'登录账户后管理余额、密钥和用量。':'账户服务尚未开放。你可以先收藏模型，准备接入代码。',action('sign-in','登录账户','btn dark'))}
  <div class="workspace"><aside>${[['dashboard','layout-dashboard','账户概览'],['wallet','wallet','余额与充值'],['keys','key-round','API 密钥'],['usage-logs','chart-no-axes-column','用量与消费'],['profile','circle-user-round','个人设置']].map(([k,icon,t])=>action(k,i(icon)+t+i('arrow-up-right',15),'navItem')).join('')}</aside>
  <div class="panel"><div class="row"><h3>接入指南</h3><span class="eyebrow">${ready?'账户服务已开放':notice}</span></div>
  ${[['sign-up','注册账户','使用独立的开发者账户'],['wallet','充值余额','核对到账金额与计价币种'],['keys','创建 API 密钥','为每个应用设置独立额度']].map(([k,t,d],j)=>`<div class="row step"><span>0${j+1}</span><div><b>${t}</b><small>${d}</small></div>${action(k,t)}</div>`).join('')}
  ${endpoint()}<div class="row line"><span>请求模板</span><a class="text" href="${url('docs',selected())}">${selected().name} ${i('arrow-right')}</a></div></div></div>
  <div class="heading row"><h2>我的收藏</h2><a href="${paths.models}">浏览模型 ${i('arrow-right')}</a></div>${saved.length?grid(saved):'<p>点击模型旁的书签即可收藏。收藏只保存在此浏览器。</p>'}</section>`
}
const dialog=$('dialog')
function modal(title,body){
  dialog.classList.remove('access')
  dialog.setAttribute('aria-label',title)
  dialog.innerHTML=`<div class="row"><h3>${title}</h3><button data-close class="icon" aria-label="关闭">${i('x')}</button></div>${body}`
  if(!dialog.open)dialog.showModal()
}
function quick(){
  modal('搜索模型',`<label class="input">${i('search')}<input type="search" placeholder="输入名称、厂商或能力" id="quick" aria-label="搜索"></label><div id="matches"></div>`)
  $('#quick').focus()
  $('#quick').oninput=()=>$('#matches').innerHTML=match($('#quick').value).slice(0,6).map(details).join('')||'<p>未找到模型</p>'
  $('#quick').onkeydown=e=>{if(e.key==='Enter')$('#matches a')?.click()}
  $('#quick').oninput()
}
function render(){
  $('main').innerHTML=({home,models:catalog,prices:pricing,detail,compare,docs,console:consoleHome})[page]()

  if($('#calc'))updateCost()
  if($('#results'))filter()
}
document.addEventListener('input',e=>{
  if(e.target.matches('.tokens'))updateCost()
  if(e.target.id==='query'){filters.text=e.target.value;filter()}
})
document.addEventListener('change',({target:t})=>{
  if(t.id==='calc')updateCost()
  if(t.id==='provider'||t.id==='sort'){filters[t.id]=t.value;filter()}

  if(t.id==='docModel')$('#sample').outerHTML=sample(get(t.value))
})
document.addEventListener('keydown',e=>{
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();quick()}
  if(e.key==='Escape')$('nav').classList.remove('open')
})
document.addEventListener('click',async e=>{
  const b=e.target.closest('button')
  if(e.target===dialog)dialog.close()
  if(!b)return
  const d=b.dataset
  if('close'in d)dialog.close()
  if('menu'in d)b.setAttribute('aria-expanded',$('nav').classList.toggle('open'))
  if('search'in d)quick()
  if('copy'in d){
    try{await navigator.clipboard.writeText(d.copy);toast('已复制')}
    catch{modal('手动复制',`<textarea readonly>${esc(d.copy)}</textarea>`);$('textarea').select()}
  }
  if(d.lang){language=d.lang;$('#sample').outerHTML=sample(snippet)}
  if('money'in d){yuan=!yuan;save('yuan',yuan);render()}
  if(d.account){ if(guard)guard(d.account);else if(config.mode==='service')toast('正在连接账户服务');else openAccount(d.account) }
  if(d.auth)openAccount(destination,d.auth)
  if(d.fav){
    if(fav.has(d.fav))fav.delete(d.fav);else fav.add(d.fav)
    b.setAttribute('aria-pressed',fav.has(d.fav));save('favorites',[...fav])
    toast(fav.has(d.fav)?'已加入收藏':'已取消收藏')
    if(page==='console'||filters.saved)render()
  }
  if(d.tag||d.toggle||'clear'in d){
    if(d.tag)filters.tag=d.tag
    if(d.toggle)filters[d.toggle]=!filters[d.toggle]
    if('clear'in d)filters={text:'',provider:'',tag:'全部',sort:''}
    render()
  }
})
const services={dashboard:'开发者控制台',wallet:'余额与充值',keys:'API 密钥',playground:'模型实验室','usage-logs':'用量与消费',profile:'个人设置'}
let guard,publicInfo
let destination='dashboard'
function openAccount(route,mode=route==='sign-up'?'register':'login'){
  destination=Object.hasOwn(services,route)?route:'dashboard'
  const register=mode==='register'
  const label=register?'注册':'登录'
  const target=register?'/sign-up':'/sign-in?redirect='+encodeURIComponent('/'+destination)
  const title=register?'创建车叔叔账户':'登录车叔叔 API'
  dialog.classList.add('access')
  dialog.setAttribute('aria-label',title)
  dialog.innerHTML=`<button data-close aria-label="关闭" class="icon dismiss">${i('x',18)}</button>
    <img width="54" height="54" alt="" src="/brand.svg">
    <h2>${title}</h2>
    <p>${register?'一个账户，管理密钥、用量和账单。':'登录后继续访问'+services[destination]+'。'}</p>
    ${ready?button(config.gateway+target,'前往'+label,'blue','arrow-up-right'):
      `<div class="pending">${i('clock',19)}<span>${notice}，暂未开放${label}。<br>可先浏览模型，估算费用。</span></div>`}
    <div class="prompt">${register?'已有账户？':'还没有账户？'}<button data-auth="${register?'login':'register'}">${register?'返回登录':'注册账户'}</button></div>
    <a class="guide" href="${page==='console'?paths.models:paths.console}">${page==='console'?'浏览模型':'查看接入指南'} ${i('chevron-right',14)}</a>`
  if(!dialog.open)dialog.showModal()
  dialog.querySelector('.btn,[data-auth]').focus()
}

chrome()
render()
function update(info){
  publicInfo=info
  const rates=new Map(info.models.map(m=>[m.id,m]))
  const pairOf=r=>[r.input/1e6,r.output/1e6]
  models=reference.map(m=>{
    const r=rates.get(m.id)
    return !r?m:{...m,official:pairOf(r.official),price:pairOf(r.sale),live:r.live,source:r.source,rate:r}
  }).sort((a,b)=>Number(b.live)-Number(a.live))
  ready=models.some(m=>m.live)

  if($('.blocks')||$('main form'))return
  if($('#docModel'))params.set('model',$('#docModel').value)
  const active=document.activeElement?.id
  render()
  if(active)document.getElementById(active)?.focus()
  let bar=$('#announcement')
  if(!bar){bar=document.createElement('div');bar.id='announcement';$('header').after(bar)}
  bar.textContent=info.notice
}
if(config.mode==='service'){
  const {install}=await import('./account.js')
  guard=install({$,modal,dialog,esc,i,money,toast,paths,update})
}
if(config.mode==='live'){
  const load=async path=>{
    const r=await fetch(config.bridge+'/'+path,{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(8000)})
    if(!r.ok)throw Error()
    return r.json()
  }
  notice='正在确认网关状态'
  try{
    const [s,p]=await Promise.all([load('status'),load('pricing')])
    if(!s.success||s.data.setup!==true)throw Error()
    models=mergePricing(p)
    ready=models.some(m=>m.live)
    notice=ready?'服务已开放':'暂无已接入模型'

    render()
  }catch{notice='暂时无法确认服务状态';render()}
  if(dialog.open&&dialog.classList.contains('access'))openAccount(destination,dialog.querySelector('[data-auth]').dataset.auth==='login'?'register':'login')
}





if(page==='home'&&!matchMedia('(prefers-reduced-motion:reduce)').matches){
  let frame
  addEventListener('scroll',()=>{
    if(frame)return
    frame=requestAnimationFrame(()=>{
      frame=0
      if($('.art')&&scrollY<900)$('.art').style.translate='0 '+Math.min(26,scrollY*.06)+'px'
    })
  },{passive:true})
}



