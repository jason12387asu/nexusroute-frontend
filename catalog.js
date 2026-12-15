// Standard non-cached USD per million text tokens. Reconfirm before enabling a route.
export const reviewed = '2026-12-16'
export const defaultBasisPoints = 1280
export const ratio = defaultBasisPoints/10000
export const providers = {
  openai: ['OpenAI','https://developers.openai.com/api/docs/pricing','Standard 短上下文，单次输入 ≤ 272K'],
  claude: ['Anthropic','https://platform.claude.com/docs/en/about-claude/pricing','全球标准推理价'],
  gemini: ['Google','https://ai.google.dev/gemini-api/docs/pricing','Gemini API 付费标准档，输出含思考'],
  deepseek: ['DeepSeek','https://api-docs.deepseek.com/quick_start/pricing/','高峰时段，缓存未命中。非高峰单价减半'],
  qwen: ['Alibaba Cloud','https://www.alibabacloud.com/help/en/model-studio/model-pricing','新加坡 International 档，输入 ≤ 1M'],
  grok: ['xAI','https://docs.x.ai/developers/models','标准文本价格'],
  zhipu: ['Z.ai','https://docs.z.ai/guides/overview/pricing','国际站文本价格']
}
/** @type {Array<[string,string,string,number,number,string,string,string,string?]>} */
const rows = [
  ['openai','GPT-6.3 Astra','gpt-6.3-astra',8,40,'1.05M','推理 编程 视觉','适合复杂工程开发、视觉设计与多步骤研究。'],
  ['claude','Claude Opus 5.5','claude-opus-5-5',4,20,'1M','编程 推理 智能体','适合跨文件重构和需要持续推理的长任务。'],
  ['gemini','Gemini 4 Neon','gemini-4-neon',3,15,'1M','视觉 推理 长文本','综合图片与长文档，提取跨材料的关键信息。'],
  ['deepseek','DeepSeek V4.1 Flash','deepseek-flash',0.3,1.2,'1M','视觉 推理 工具调用','支持切换思考模式，适合批量问答与结构化提取。'],
  ['qwen','Qwen4 Max','qwen4-max',1.5,4.5,'1M','视觉 编程 推理','处理中文长文、图表理解与代码生成任务。'],
  ['grok','Grok 4.7','grok-4.7',2,6,'500K','编程 工具调用 智能体','可调节推理强度，适合编排多步工具调用。'],
  ['claude','Claude Sonnet 5.5','claude-sonnet-5-5',2,10,'1M','编程 智能体 长文本','在日常代码审查、任务规划和响应速度之间取得平衡。'],
  ['openai','GPT-6.2 Sol','gpt-6.2-sol',2,10,'1.05M','视觉 工具调用','结合文本、图像和外部工具处理产品工作流。'],
  ['zhipu','GLM-5.4','glm-5.4',1.4,4.4,'1M','编程 智能体 长文本','适合大型代码库分析、工具协作与长文本推理。'],
  ['gemini','Gemini 4 Carbon','gemini-4-carbon',4,20,'1M','推理 编程 智能体','面向复杂软件工程、数学问题和长程推理。'],
  ['openai','GPT-6.1 Terra','gpt-6.1-terra',1,5,'1.05M','视觉 长文本','识别产品图片和工程图纸，提取跨页面信息。'],
  ['claude','Claude Fable 5.2','claude-fable-5-2',8,40,'1M','推理 智能体 长文本','处理多阶段研究和需要长期跟踪的复杂任务。'],
  ['deepseek','DeepSeek V4 Pro','deepseek-v4-pro',1.32,3.96,'1M','推理 工具调用 长文本','适合深度文本推理、函数调用与长文分析。'],
  ['openai','GPT-6 Luna','gpt-6-luna',0.1,0.5,'1.05M','轻量 长文本','适合高频短问答、分类与批量文本整理。'],
  ['claude','Claude Haiku 5.5','claude-haiku-5-5',0.1,0.5,'1M','轻量 长文本','面向低延迟的意图分类、信息抽取与请求路由。','单次输入 ≤ 100K 的标准档'],
  ['qwen','Qwen3.8 Max','qwen3.8-max',2,6,'1M','推理 长文本','可在思考与非思考模式之间切换，处理长篇材料。']
]
export const reference = rows.map(([brand,name,id,input,output,context,tags,description,note])=>{
  const [provider,source,scope]=providers[brand]
  return {brand,name,id,provider,source,scope:note||scope,context,tags:tags.split(' '),description,official:[input,output],price:[input*ratio,output*ratio],live:false}
})
export function estimate(pair,input,output) {
  if (!pair || ![input,output].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=1e12)) return null
  return (pair[0]*input+pair[1]*output)/1e6
}
// Match exact model IDs and the default group's plain text pricing only.
// Complex rules are delegated to the gateway, never approximated as a flat price.
export function mergePricing(payload) {
  if(!payload?.success || !Array.isArray(payload.data)) throw Error('pricing unavailable')
  const list = new Map(reference.map(m=>[m.id,m]))
  const rate = payload.group_ratio?.default
  for(const row of payload.data){
    const id=row?.model_name
    if(typeof id!=='string'||!/^[-a-z0-9_./:]{1,120}$/i.test(id)||!Array.isArray(row.enable_groups)||
       !row.enable_groups.some(g=>['default','all'].includes(g))||!row.supported_endpoint_types?.includes('openai')) continue
    const plain=row.quota_type===0 && (!row.billing_mode||row.billing_mode==='ratio')&&!row.billing_expr&&!row.billing_plugin_variants?.length&&
       [rate,row.model_ratio,row.completion_ratio].every(x=>Number.isFinite(x)&&x>=0)
    const input=2*rate*row.model_ratio
    const model=list.get(id)||{id,brand:'other',name:id,provider:'车叔叔 API',source:undefined,scope:undefined,official:undefined,context:'—',tags:['对话'],description:'使用默认分组的 Chat Completions 接口。'}
    list.set(id,{...model,live:true,price:plain?[input,input*row.completion_ratio]:null})
  }
  return Array.from(list.values()).sort((a,b)=>Number(b.live)-Number(a.live))
}
