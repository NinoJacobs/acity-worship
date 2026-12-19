// Exercises chart downloads against synthetic chart resources; no real auth or provider calls.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const {strict:assert}=require('node:assert');
(async()=>{
 const {seed}=await import('../dist/model.js');
 const state=seed(),service=state.services[0];state.userId='maya';
 const song={id:'chart-test',title:'Amazing Grace',artist:'Test',key:'G',resourceUrl:'https://www.praisecharts.com/songs/details/123'};
 state.songs=[song];service.published=true;service.setlist=[{...song,serviceKey:'F'}];
 const browser=await chromium.launch(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(7000);const requests=[];
  await page.route('**/auth-sdk.js',r=>r.fulfill({contentType:'text/javascript',body:"export function createAuthClient(){return {getSession:async()=>({data:{user:{email:'fixture@example.test'},session:{token:'fixture'}}})}}"}));
  await page.route('**/config.js',r=>r.fulfill({contentType:'text/javascript',body:"export default {apiUrl:location.origin+'/api',authUrl:location.origin,googleEnabled:false};"}));
  await page.route('**/api/**',r=>{
   const path=new URL(r.request().url()).pathname;
   if(path==='/api/state')return r.fulfill({json:state});
   if(path.endsWith('/status'))return r.fulfill({json:{enabled:true,connected:true}});
   if(path.endsWith('/resources'))return r.fulfill({json:{keys:[
    {key:'B',files:[{id:'b',name:'Chord Chart',fileType:'pdf'}]},
    {key:'F',files:[{id:'archive',name:'All parts',fileType:'zip'}]},
    {key:'D',files:[{id:'chords',name:'Chord Chart',fileType:'pdf'},{id:'piano',name:'Piano/Vocal',fileType:'pdf'},{id:'bundle',name:'Chord Chart',fileType:'zip'}]},
    {key:'G',files:[{id:'original',name:'Chord Chart',fileType:'pdf'}]}
   ]}});
   if(path.endsWith('/download')){
    const data=r.request().postDataJSON();requests.push({path,...data});
    const zip=['archive','bundle'].includes(data.fileId);
    return r.fulfill({headers:{'Content-Type':zip?'application/zip':'application/pdf','Content-Disposition':'attachment; filename="provider-file"'},body:zip?'PK-fixture':'%PDF-1.7\nSynthetic chart'});
   }
   return r.fulfill({json:{}});
  });
  const base=process.env.BASE_URL||'http://127.0.0.1:5180/';
  await page.goto(base+'?service='+service.id);
  await page.locator('.setlist-panel').waitFor();
  assert.equal(await page.getByRole('link',{name:/Open chords/}).count(),0);
  await page.locator('.setlist-panel [data-action="service-chart"]').click();
  const key=page.getByLabel('Download key',{exact:true}),capo=page.getByLabel('Capo',{exact:true}),preview=page.locator('#chart-preview-button'),download=page.locator('#chart-download-button');
  await key.waitFor();assert.equal(await key.inputValue(),'F');assert.equal(await preview.isVisible(),false);
  const zip=page.waitForEvent('download');await download.click();assert.equal((await zip).suggestedFilename(),'Amazing Grace - F.zip');
  assert.equal(requests.at(-1).key,'F');
  await key.selectOption('B');
  assert.equal(await capo.locator('option[value="4"]').textContent(),'Fret 4 (play in G)');
  await capo.selectOption('4');
  await page.getByText('Key B · Capo 4 · Play in G',{exact:true}).waitFor();
  await key.selectOption('F');
  assert.equal(await capo.locator('option[value="3"]').textContent(),'Fret 3 (play in D)');
  await capo.selectOption('1');assert.equal(await download.isEnabled(),false);
  await capo.selectOption('3');await page.getByText('Key F · Capo 3 · Play in D',{exact:true}).waitFor();
  assert.equal(await key.inputValue(),'F');assert.equal(await page.getByLabel('Chart',{exact:true}).locator('option').count(),1);
  const pdf=page.waitForEvent('download');await download.click();
  assert.equal((await pdf).suggestedFilename(),'Amazing Grace - F (Capo 3, D shapes).pdf');
  assert.equal(requests.at(-1).key,'D');assert.equal(requests.at(-1).fileId,'chords');
  const openerAddress=page.url(),context=page.context(),newTab=context.waitForEvent('page');
  await preview.click();const tab=await newTab;
  await page.waitForFunction(()=>document.querySelector('#chart-preview-button').textContent==='Open PDF in new tab');
  assert.equal(requests.at(-1).key,'D');assert.equal(await context.pages().length,2);assert.equal(page.url(),openerAddress);
  assert.equal(await tab.evaluate(()=>window.opener===null),true);
  await tab.getByText('Amazing Grace · Key F · Capo 3 · Play in D',{exact:true}).waitFor();
  const frame=await tab.locator('iframe[title="PDF chart"]').getAttribute('src');
  assert.match(frame,/^blob:/);assert.equal(await page.evaluate(async url=>(await fetch(url)).headers.get('Content-Type'),frame),'application/pdf');
  assert.equal(await tab.getByRole('link',{name:'Download PDF'}).getAttribute('download'),'Amazing Grace - F (Capo 3, D shapes).pdf');
  await tab.close();
  await page.goto(base);
  await page.locator('[data-nav="songs"]:visible').click();await page.locator('[data-action="song-chart"]').click();
  const original=page.waitForEvent('download');await download.click();
  assert.equal((await original).suggestedFilename(),'Amazing Grace - G.pdf');
  console.log('Mobile chart UI: normal PDF/ZIP filenames, capo shapes and unsupported options, and separate PDF tab verified using synthetic charts.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
