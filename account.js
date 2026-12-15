// All protected actions pass through the same guard. Only the server grants access.
export function install({$,modal,dialog,esc,i,money,toast,paths,update}){
  let user,tab='dashboard',catalog,admin,mode='login',pending=false
  const sections={dashboard:'账户概览',wallet:'余额与充值',keys:'API 密钥','usage-logs':'用量与消费',playground:'在线对话',profile:'安全设置',admin:'管理后台'}
  const num=v=>v==null?'—':money(v/1e6)
  const date=v=>new Date(v).toLocaleString('zh-CN',{hour12:false})
  const btn=(act,label,id='',cls='btn')=>`<button class="${cls}" data-op="${act}" data-id="${esc(id)}">${label}</button>`
  const box=(label,body)=>`<section class="panel block"><h3>${label}</h3>${body}</section>`
  const row=(label,value)=>`<div class="line row"><span>${label}</span><b>${value}</b></div>`
  const input=(name,label,type='text',value='')=>`<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" required ${type==='password'?'minlength="10" maxlength="128"':''} ${type==='number'?'min="0" step="0.000001"':''}></label>`
  const form=(op,body,label)=>`<form data-form="${op}">${body}<button class="btn blue" type="submit">${label}</button><small role="alert"></small></form>`
  const list=(items,fn)=>items.length?items.map(fn).join(''):'<p>暂无记录</p>'
  async function api(path,b){
    const r=await fetch('/api/'+path,b?{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':crypto.randomUUID()},body:JSON.stringify(b)}:{cache:'no-store'})
    const x=await r.json()
    if(!r.ok){
      if(r.status===401&&!path.startsWith('auth/')){user=null;if($('.blocks'))$('main').innerHTML='<section class="wrap page">会话已过期，请重新登录。</section>';login()}
      throw Error(x.error?.message||'操作失败')
    }
    return x
  }
  function login(step='login',email=''){
    mode=step
    const titles={login:'登录车叔叔 API',register:'创建账户',otp:'验证码登录',reset:'重置密码'}
    modal(titles[step],`<p>继续访问${sections[tab]||'账户'}</p>${form('auth',
      input('email','邮箱','email',email)+(step!=='otp'?input('password',step==='reset'?'新密码，至少 10 位':'密码，至少 10 位','password'):'')+
      (step==='otp'||step==='reset'||step==='register'&&catalog.mail?`<div class="fields">${input('code','邮箱验证码')}<button type="button" class="btn" data-op="send">发送验证码</button></div>`:''),
      step==='login'?'登录':titles[step])}
      <div class="authlinks">${Object.keys(titles).filter(k=>k!==step&&((k==='register'&&catalog.signup)||k==='login'||(['reset','otp'].includes(k)&&catalog.mail))).map(k=>btn('mode',titles[k],k,'text')).join('')}</div>
      ${catalog.mail?'':'<small>邮件验证码与密码找回待配置</small>'}${catalog.signup?'':'<small>暂未开放注册</small>'}`)
    $('dialog input').focus()
  }
  function account(){
    const u=user.user
    const totals=box('账户概览',row('邮箱',esc(u.email))+row('钱包余额',num(user.wallet.balance))+row('套餐剩余额度',num(user.wallet.credits))+row('累计用量',(user.totals.tokens||0)+' Tokens')+row('累计消费',num(user.totals.amount||0)))
    const plans=box('可用套餐',list(catalog.plans,p=>row(esc(p.title)+' · 额度 '+num(p.credits),btn('buy','购买 '+num(p.cost),p.id))))
    const views={
      dashboard:()=>totals+plans,
      wallet:()=>box('钱包 · '+num(user.wallet.balance),catalog.pay?form('checkout',input('amount','充值金额（美元，1–1000）','number','10'),'前往 Stripe 支付'):'<p>支付待配置，暂不收款。</p>')+plans+
        box('订单与充值',list(user.orders,o=>row(esc(o.kind)+' · '+date(o.created)+'<small>'+esc(o.id)+'</small>',num(o.amount)+' · '+esc(o.status)+(o.kind==='deposit'&&o.status==='paid'?btn('refund','申请退款',o.id):'')))),
      keys:()=>box('API 密钥',form('keys',input('name','密钥名称'),'创建密钥')+list(user.keys,k=>row(esc(k.name)+' · '+esc(k.prefix)+'…',btn('revoke','撤销',k.id)))),
      'usage-logs':()=>box('用量记录',list(user.usage,r=>row(esc(r.model)+' · '+date(r.created)+'<small>'+esc(r.state)+' · 输入 '+(r.input??'—')+' / 输出 '+(r.output??'—')+' / 缓存 '+(r.cached??'—')+'</small>',num(r.amount))))+
        box('资金流水',list(user.transactions,r=>row(esc(r.reason)+' · '+date(r.time),num(r.amount)+' / 套餐 '+num(r.credits)))),
      profile:()=>box('登录设备',list(user.sessions,x=>row(esc(x.device)+'<small>到期 '+date(x.expires)+'</small>',btn('device',u.sid===x.id?'退出登录':'移除此设备',x.id)))+(catalog.mail?btn('mode','重置密码','reset'):'')),
      playground:()=>box('在线对话',catalog.models.some(m=>m.live)?form('chat',`<label>模型<select name="model">${catalog.models.filter(m=>m.live).map(m=>`<option>${esc(m.id)}</option>`).join('')}</select></label><textarea required name="message" placeholder="输入问题"></textarea><small>将按实际用量计费，最多输出 1024 Tokens。</small>`,'发送')+'<article id="reply"></article>':'<p>暂未接入可用渠道。</p>'),
      admin:()=>adminView()
    }
    dialog.close()
    $('main').innerHTML=`<section class="wrap page"><div class="row heading"><h2>${sections[tab]}</h2>${btn('logout','退出登录')}</div><div class="workspace"><aside>${Object.entries(sections).filter(([k])=>k!=='admin'||u.role==='admin').map(([k,v])=>btn('tab',v,k,'navItem '+(tab===k?'active':''))).join('')}</aside><div class="blocks">${views[tab]()}</div></div></section>`
    const l=$('.login');if(l)l.textContent='我的账户'
    window.scrollTo({top:0})
  }
  function adminView(){
    const a=admin
    const editor=(key,data,label)=>form('admin/'+key,`<label>${label}<textarea name="json">${esc(JSON.stringify(data,null,2))}</textarea></label>`,'提交')
    return box('运营数据',row('收入 / 采购成本',num(a.stats.revenue||0)+' / '+num(a.stats.cost||0))+row('累计 Tokens',a.stats.tokens||0)+row('自动采购',a.procure?'已配置':'未开启')+row('价格源',a.feed?'已配置':'手动维护')+btn('sync','检查价格源'))+
      box('公告与定价',editor('settings',{notice:catalog.notice,hours:a.hours,bp:a.bp},'notice 公告 · hours 间隔 · bp 折扣基点，改价需审核'))+
      box('模型与报价',list(a.prices,m=>row(esc(m.id)+(m.loss?' · 亏损，已停用':'')+'<small>输入 / 百万 · 成本 '+num(m.buy?.input)+' · 售价 '+num(m.sale.input)+'</small>',btn('price','定价',m.id)+btn('model','路由',m.id))))+
      box('审核与回滚',list(a.history,h=>`<details><summary>${esc(h.model)} #${h.id} · ${esc(h.status)}</summary><pre>${esc(JSON.stringify(JSON.parse(h.rate),null,2))}</pre>${h.status==='pending'?btn('approve','通过',h.id)+btn('reject','拒绝',h.id):h.status==='active'?btn('rollback','恢复此价',h.id):''}</details>`))+
      box('上游渠道',list(a.channels,x=>row(esc(x.id),btn('channel',x.enabled?'停用':'启用',x.id))))+
      box('套餐管理',editor('plan',{id:'',title:'',cost:0,credits:0,active:false},'按 ID 新增或更新 · 美元')+list(a.plans,x=>row(esc(x.id)+' · '+esc(x.title),num(x.cost))))+
      box('账户',list(a.users,x=>row(esc(x.email)+' · '+num(x.balance),x.role==='admin'?'管理员':btn('user',x.banned?'解封':'封禁',x.id))))+
      box('订单',list(a.orders,x=>row(esc(x.id)+' · '+esc(x.status),num(x.amount)+(x.status==='refund_requested'?btn('reconcile','核对退款',x.id):''))))+
      box('上游采购',list(a.purchases,x=>row(esc(x.vendor)+' · '+esc(x.state),num(x.cents*10000))))+
      box('待核对用量',list(a.pending,x=>row(esc(x.id),btn('settle','核对',x.id))))+
      box('事件与告警',list(a.logs,x=>row(date(x.time)+' · '+esc(x.event),esc(x.detail))))
  }
  async function guard(dest){
    if(Object.hasOwn(sections,dest))tab=dest
    try{
      user=await api('me')
      if(tab==='admin'&&user.user.role!=='admin')tab='dashboard'
      if(tab==='admin')admin=await api('admin')
      account()
    }catch(e){
      if(!user&&dialog.open&&dest==='sign-up'&&catalog.signup)login('register')
      else if(!dialog.open)toast(e.message)
    }
  }
  document.addEventListener('click',async e=>{
    const el=e.target.closest('[data-op]')
    if(!el||pending)return
    const {op,id}=el.dataset
    if(op==='tab')return guard(id)
    if(op==='mode')return login(id,$('dialog input')?.value||user?.user.email||'')
    if(op==='send'){
      try{el.disabled=true;await api('auth/send',{email:$('dialog [name=email]').value,purpose:mode});toast('验证码已发送')}catch(e){$('dialog [role=alert]').textContent=e.message}finally{el.disabled=false}
      return
    }
    if(['model','price','settle'].includes(op)){
      const m=admin.prices.find(x=>x.id===id)
      const asUSD=o=>Object.fromEntries(Object.entries(o).map(([k,v])=>[k,v/1e6]))
      const data=op==='settle'?{id,failed:false,usage:{prompt_tokens:null,completion_tokens:null}}:op==='model'?{id,upstream:m.upstream,channel:m.channel,enabled:!!m.enabled}:{id,official:asUSD(m.official),buy:m.buy?asUSD(m.buy):null,source:m.source}
      modal(el.textContent,form('admin/'+op,`<label>${op==='price'?'美元 / 百万 Token。buy 填写供货价 input、output 和 cached。':'核对参数后保存'}<textarea name="json">${esc(JSON.stringify(data,null,2))}</textarea></label>`,'提交'))
      return
    }
    if(!confirm('确认'+el.textContent+'？'))return
    const req={logout:['logout'],revoke:['keys/revoke',{id}],device:['session/revoke',{id}],refund:['refund',{id}],buy:['plans',{id}],sync:['admin/sync'],reconcile:['admin/refund',{id}],user:['admin/user',{id:+id,banned:el.textContent==='封禁'}],channel:['admin/channel',{id,enabled:el.textContent==='启用'}]}[op]||['admin/review',{id:+id,action:op}]
    try{
      pending=true;await api(req[0],req[1]||{})
      if(op==='logout'||op==='device'&&id===user.user.sid){location.assign(paths.home);return}
      await refresh();await guard(tab)
    }catch(err){toast(err.message)}finally{pending=false}
  })
  document.addEventListener('submit',async e=>{
    const f=e.target,op=f.dataset.form
    if(!op)return
    e.preventDefault()
    if(pending)return
    pending=true
    const b=Object.fromEntries(new FormData(f)),error=f.querySelector('[role=alert]')
    try{
      error.textContent='处理中…'
      if(op==='auth'){
        const result=await api('auth/'+mode,b)
        if(result.challenge){
          f.querySelector('[type=submit]').insertAdjacentHTML('beforebegin',input('code','管理员邮箱验证码'))
          f.querySelector('[name=code]').focus()
          error.textContent='验证码已发送，5 分钟内有效';return
        }
        if(mode==='reset')return login('login',b.email)
        return await guard(tab)
      }
      if(op==='chat'){
        const result=await api('chat',{model:b.model,messages:[{role:'user',content:b.message}]})
        $('#reply').textContent=result.choices[0].message.content;error.textContent='共使用 '+result.usage.total_tokens+' Tokens';return
      }
      if(op==='checkout'){
        const r=await api(op,{cents:Math.round(Number(b.amount)*100)})
        location.assign(r.url);return
      }
      const r=await api(op,b.json?JSON.parse(b.json):b)
      await refresh();await guard(tab)
      if(r.key)modal('密钥只显示一次',`<p>保存至服务端密钥管理系统。</p><textarea readonly>${esc(r.key)}</textarea>`)
    }catch(err){error.textContent=err.message}finally{pending=false}
  })
  let snapshot=''
  async function refresh(){
    catalog=await api('catalog')
    const next=JSON.stringify([catalog.models,catalog.notice,catalog.plans,catalog.bp])
    if(next!==snapshot){update(catalog);snapshot=next}
  }
  catalog={mail:false,signup:false}
  refresh().then(()=>{
    const service=new URLSearchParams(location.search).get('service')
    if(Object.hasOwn(sections,service))guard(service)
    else if(location.pathname===paths.console){
      fetch('/api/me',{cache:'no-store'}).then(r=>{if(r.ok&&!dialog.open)guard('dashboard')}).catch(()=>{})
    }
  }).catch(()=>toast('网关连接失败，显示参考价'))
  setInterval(()=>{if(!document.hidden)refresh().catch(()=>{})},60000)
  return guard
}
