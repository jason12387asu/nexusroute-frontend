import {chromium} from 'playwright-core'
import {create} from './server.js'
import {once} from 'node:events'
import assert from 'node:assert/strict'
const origin='http://127.0.0.1:4198'
const {server}=await create({ORIGIN:origin,DB_FILE:':memory:',ALLOW_PASSWORD_SIGNUP:'yes'})
server.listen(4198,'127.0.0.1')
await once(server,'listening')
let browser
try{
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe'})
  for(const width of [390,768,1440]){
    const page=await browser.newPage({viewport:{width,height:870}})
    const errors=[]
    page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
    page.setDefaultTimeout(12500)
    for(const path of ['/','/models/ModelsCatalog.html','/pricing/PricingUsage.html','/model-detail/ModelDetail.html','/playground/InteractivePlayground.html','/docs.html','/api-keys/ApiKeysBilling.html']){
      const r=page.waitForResponse(r=>r.url().endsWith('/api/catalog'))
      await page.goto(origin+path);await r
      await page.waitForSelector('h1')
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,path)
    }
    await page.goto(origin+'/playground/InteractivePlayground.html')
    await page.waitForSelector('.matrix tbody tr')
    assert.equal(await page.locator('.matrix tbody tr').count(),16)
    await page.click('[data-choose=none]')
    await page.fill('#findModel','Claude')
    await page.locator('.choices button').first().click()
    await page.fill('#findModel','')
    for(const id of ['gpt-6.3-astra','gemini-4-neon','grok-4.7'])await page.click('.choices [data-pick="'+id+'"]')
    assert.equal(await page.locator('.matrix tbody tr').count(),4)
    await page.selectOption('#compareSort','total')
    await page.click('[data-metric=specs]')
    assert.equal(await page.locator('.matrix .usecase').count(),4)
    await page.locator('.matrix [data-pick]').first().click()
    assert.equal(await page.locator('.matrix tbody tr').count(),3)
    await page.click('[data-choose=all]')
    await page.click('[data-metric=cost]')
    assert.equal(await page.locator('.matrix tbody tr').count(),16)
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
    await page.goto(origin+'/api-keys/ApiKeysBilling.html')
    await page.waitForSelector('[data-account=keys]')

    await page.click('[data-account=keys]')
    await page.click('[data-id=register]')
    await page.fill('[name=email]','e'+width+'@example.test')
    await page.fill('[name=password]','test-only-example')
    await page.click('dialog form button[type=submit]')
    await page.waitForSelector('form[data-form=keys]')
    await page.fill('[name=name]','Example')
    await page.click('form button[type=submit]')
    await page.waitForSelector('dialog textarea')
    await page.keyboard.press('Escape')
    await page.click('[data-id=wallet]')
    await page.waitForSelector('text=支付待配置，暂不收款。')
    assert.deepEqual(errors,[])
    await page.close()
    console.log('E2E passed',width)
  }
}finally{await browser?.close();server.close()}



