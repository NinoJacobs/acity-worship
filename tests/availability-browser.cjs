const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {strict:assert}=require('node:assert');
(async()=>{
 const {seed}=await import('../dist/model.js');
 let state=seed(),service=state.services[0];state.userId='maya';
 const member=state.users.find(u=>u.id==='maya');
 member.availability={};
 service.slots=[{...service.slots[0],userId:null,locked:false}];
 for(const u of state.users)if(u!==member)u.availability[service.date]='unavailable';
 const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(7000);
  await page.route('**/auth-sdk.js',r=>r.fulfill({contentType:'text/javascript',body:"export function createAuthClient(){return {getSession:async()=>({data:{user:{email:'fixture@example.test'},session:{token:'fixture'}}})}}"}));
  await page.route('**/config.js',r=>r.fulfill({contentType:'text/javascript',body:"export default {apiUrl:location.origin+'/api',authUrl:location.origin,googleEnabled:false};"}));
  const {applyCommand,project}=await import('../server/domain.js');
  let actor='maya';
  state.revision=0;
  await page.route('**/api/**',r=>{
   const path=new URL(r.request().url()).pathname;
   if(path==='/api/commands')state=applyCommand(state,actor,r.request().postDataJSON());
   return r.fulfill({json:path==='/api/commands'||path==='/api/state'?project(state,actor,0):{}});
  });
  page.on('dialog',d=>d.accept());
  const base=process.env.BASE_URL||'http://127.0.0.1:5180/';
  await page.goto(base+'?service='+service.id);

  const picker=page.locator('[data-assign]');
  await picker.waitFor();
  assert.deepEqual(await picker.locator('option').evaluateAll(xs=>xs.map(x=>x.value)),['','maya']);
  await page.locator('[data-action="autoplan"]').click();
  await page.locator('[data-action="generate"]').click();
  await page.locator('[data-assign] option[value="maya"][selected]').waitFor({state:'attached'});
  assert.deepEqual(state.users.find(u=>u.id==='maya').availability,{});
  await page.locator('[data-nav="availability"]:visible').first().click();
  const choice=value=>page.locator(`[data-date="${service.date}"][data-availability="${value}"]`);
  await choice('available').waitFor();
  assert.equal(await choice('available').getAttribute('aria-pressed'),'true');
  await choice('unavailable').click();
  await page.locator(`[data-date="${service.date}"][data-availability="unavailable"][aria-pressed="true"]`).waitFor();
  await page.goto(base+'?service='+service.id);
  await picker.waitFor();
  assert.match(await picker.locator('option[value="maya"]').textContent(),/conflict/);
  actor='sarah';
  state.users.find(u=>u.id===actor).availability={};
  await page.goto(base);
  await page.locator('[data-nav="availability"]:visible').first().click();
  await choice('available').waitFor();
  assert.equal(await choice('available').getAttribute('aria-pressed'),'true');
  await choice('unknown').click();
  await page.locator(`[data-date="${service.date}"][data-availability="unknown"][aria-pressed="true"]`).waitFor();
  console.log('Mobile roster, auto-plan, default availability and saved opt-out passed');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
