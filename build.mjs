import {mkdir,copyFile,writeFile,access} from 'node:fs/promises'
import {dirname} from 'node:path'
const pages={
  'index.html':'首页','home/NexusRouteHome.html':'首页','models/ModelsCatalog.html':'模型广场',
  'model-detail/ModelDetail.html':'模型详情','pricing/PricingUsage.html':'价格',
  'api-keys/ApiKeysBilling.html':'开发者控制台','playground/InteractivePlayground.html':'模型对比','docs.html':'接入文档'
}
await mkdir('dist',{recursive:true})
for(const file of ['brand.svg','app.js','gateway.png','catalog.js','marks.js','config.js','theme.css','NOTICE.txt']) await copyFile(file,'dist/'+file)
for(const [path,title] of Object.entries(pages)){
  if(path!=='docs.html') await access(path)
  await mkdir('dist/'+dirname(path),{recursive:true})
  await writeFile('dist/'+path,`<!doctype html>
<html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>车叔叔 API · ${title}</title>
<meta name="description" content="比较主流 AI 模型的能力与价格，估算 Token 成本，使用 OpenAI 兼容接口接入你的应用。">
<link rel="icon" href="/brand.svg"><link rel="stylesheet" href="/theme.css">
<script type="module" src="/app.js"></script></head>
<body><a href="#main" class="skip">跳到正文</a><header></header><main id="main"><noscript>请启用 JavaScript 以浏览模型与价格。</noscript></main><footer></footer>
<dialog aria-label="快捷操作"></dialog><div id="toast" role="status"></div></body></html>`)
}
if(process.env.PUBLIC_GATEWAY){
  const u=new URL(process.env.PUBLIC_GATEWAY)
  if(u.protocol!=='https:'||u.origin!==process.env.PUBLIC_GATEWAY)throw Error('Provide an HTTPS origin only')
  const cfg={gateway:u.origin,bridge:'/bridge',mode:process.env.PUBLIC_MODE==='live'?'live':'preview',cny:7.3}
  await writeFile('dist/config.js','export const config = '+JSON.stringify(cfg))
}
