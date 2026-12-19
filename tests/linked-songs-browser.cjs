const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {strict:assert}=require('node:assert');
(async()=>{
 const {seed}=await import('../dist/model.js');
 let state=seed(),service=state.services[0];state.userId='maya';
 const song={id:'linked-test',title:'Amazing Grace',artist:'Test',key:'G'};
 state.songs=[song];service.published=true;service.setlist=[{...song,serviceKey:'F'}];
 const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(7000);
  await page.route('**/auth-sdk.js',r=>r.fulfill({contentType:'text/javascript',body:"export function createAuthClient(){return {getSession:async()=>({data:{user:{email:'fixture@example.test'},session:{token:'fixture'}}})}}"}));
  await page.route('**/config.js',r=>r.fulfill({contentType:'text/javascript',body:"export default {apiUrl:location.origin+'/api',authUrl:location.origin,googleEnabled:false};"}));
  const {applyCommand,project}=await import('../server/domain.js');
  const source=state.services[1];
  source.setlist=[{...song,serviceKey:'D'}];
  state.revision=0;
  await page.route('**/api/**',r=>{
   const path=new URL(r.request().url()).pathname;
   if(path==='/api/commands')state=applyCommand(state,'maya',r.request().postDataJSON());
   return r.fulfill({json:path==='/api/commands'||path==='/api/state'?project(state,'maya',0):{}});
  });
  page.on('dialog',d=>d.accept());
  await page.goto((process.env.BASE_URL||'http://127.0.0.1:5180/')+'?service='+service.id);
  const click=name=>page.getByRole('button',{name,exact:true}).click();
  await click('Choose songs');
  await page.getByText('Add songs from another service').click();
  await page.locator('#source-service').selectOption(source.id);
  await click('Link songs and keys');
  await page.locator(".setlist-panel").getByText(/Key of D/).waitFor();
  await page.locator('#modal').waitFor({state:'hidden'});
  await click('Choose songs');
  assert.equal(await page.locator('[data-service-song-key]').inputValue(),'D');
  await page.locator('[data-service-song-key]').selectOption('C');
  await click('Update all linked services');
  await page.locator(".setlist-panel").getByText(/Key of C/).waitFor();
  await page.locator('#modal').waitFor({state:'hidden'});
  assert.equal(state.services[1].setlist[0].serviceKey,'C');
  console.log('Mobile link and key update passed');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
