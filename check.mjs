import assert from 'node:assert/strict'
import {reference,mergePricing,estimate} from './catalog.js'
assert.equal(new Set(reference.map(m=>m.id)).size,reference.length)
for(const m of reference){
  assert.ok(m.source.startsWith('https://'))
  assert.ok(Math.abs(estimate(m.price,155000,40000)-estimate(m.official,155000,40000)*0.128)<1e-8)
}
assert.equal(estimate([2,3],0,0),0)
for(const bad of [-1,NaN,Infinity,1.1,1e13])assert.equal(estimate([2,3],bad,0),null)
const row={model_name:'gpt-6.3-astra',model_ratio:2,completion_ratio:5,enable_groups:['default'],supported_endpoint_types:['openai'],quota_type:0}
const first=patch=>mergePricing({success:true,group_ratio:{default:0.2},data:[{...row,...patch}]})[0]
assert.deepEqual(first({}).price,[0.8,4])
assert.equal(first({billing_mode:'tiered_expr'}).price,null)
assert.equal(first({quota_type:1}).price,null)
assert.equal(first({model_name:'other-model'}).official,undefined)
assert.equal(first({enable_groups:['vip']}).live,false)
assert.equal(first({supported_endpoint_types:['gemini']}).live,false)
assert.throws(()=>mergePricing({success:false}))
console.log('Catalog, rate, estimate and routing checks passed.')
