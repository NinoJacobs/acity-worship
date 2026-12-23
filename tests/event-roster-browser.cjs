const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path');
(async()=>{
 const {seed}=await import('../dist/model.js');
 const {applyCommand,project}=await import('../server/domain.js');
 let state=seed(), actor='maya',revision=0;
 const future=new Date();future.setUTCMonth(future.getUTCMonth()+6);const date=future.toISOString().slice(0,10),base=process.env.BASE_URL||'http://127.0.0.1:5180/';
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(10000);
  if(!process.env.BASE_URL)await page.route(base+'**',async r=>{
   const name=new URL(r.request().url()).pathname.slice(1)||'index.html',type={'.js':'text/javascript','.html':'text/html','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'}[path.extname(name)];
   if(!type)return r.abort();
   try{return await r.fulfill({contentType:type,body:await fs.readFile(path.join(__dirname,'../dist',name))});}catch{return r.abort();}
  });
  await page.route('**/auth-sdk.js',r=>r.fulfill({contentType:'text/javascript',body:"export function createAuthClient(){return {getSession:async()=>({data:{user:{email:'fixture@example.test'},session:{token:'fixture'}}})}}"}));
  await page.route('**/config.js',r=>r.fulfill({contentType:'text/javascript',body:"export default {apiUrl:location.origin+'/api',authUrl:location.origin,googleEnabled:false};"}));
  await page.route('**/api/**',r=>{
   const path=new URL(r.request().url()).pathname;
   if(path==='/api/commands'){state=applyCommand(state,actor,r.request().postDataJSON());revision++;}
   return r.fulfill({json:path==='/api/commands'||path==='/api/state'?project(state,actor,revision):{}});
  });
  await page.goto(base);
  await page.locator('[data-action="create"]').first().click();
  const form=page.locator('#service-form');
  await form.locator('[name=eventType]').selectOption('event');
  await form.locator('[name=title]').fill('Business event');
  await form.locator('[name=date]').fill(date);
  for(const b of await form.locator('[name=required-role]').all())await b.uncheck();
  await form.locator('[type=submit]').click();
  await page.getByRole('button',{name:'Add roster roles'}).click();
  await form.locator('[name=required-role][value=lead]').check();
  await form.locator('[type=submit]').click();
  await page.locator('[data-assign]').waitFor();
  const service=state.services.find(s=>s.title==='Business event');
  assert.equal(service.slots.length,1);
  assert.ok(await page.locator('[data-assign] option[value=maya]').count());
  actor='sarah';
  await page.goto(base);
  await page.locator('[data-nav=availability]:visible').first().click();
  const available=page.locator('[data-date="'+date+'"][data-availability=available]');
  await available.waitFor();assert.equal(await available.getAttribute('aria-pressed'),'true');
  await page.locator('[data-date="'+date+'"][data-availability=unavailable]').click();
  await page.locator('[data-date="'+date+'"][data-availability=unavailable][aria-pressed=true]').waitFor();
  actor='maya';await page.goto(base+'?service='+service.id);
  await page.locator('[data-assign]').waitFor();
  assert.equal(await page.locator('[data-assign] option[value=sarah]').count(),0);
  assert.equal(state.users.find(u=>u.id==='sarah').availability[date],'unavailable');
  console.log('Mobile Church Event: zero-role creation, add roster roles, future date visible, default available, and opt-out excludes member passed.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
