// Real staging login + disabled integration. Connected provider flows are simulated
// because Acity does not yet have PraiseCharts developer credentials.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');const {readFileSync}=require('node:fs');const assert=require('node:assert/strict');
const creds=JSON.parse(readFileSync('.env.staging-test','utf8'));if(!readFileSync('dist/config.js','utf8').includes(creds.auth))throw Error('Configure staging first.');
(async()=>{const browser=await chromium.launch();try{
 const errors=[],base=process.env.BASE_URL||'http://127.0.0.1:5180/';
 const context=await browser.newContext(),page=await context.newPage();let authToken;page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.url().startsWith(creds.api)&&r.headers().authorization)authToken=r.headers().authorization;});
 await page.goto(base);await page.getByLabel('Email address',{exact:true}).fill(creds.admin.email);await page.getByLabel('Password',{exact:true}).fill(creds.admin.password);await page.getByRole('button',{name:'Sign in with email',exact:true}).click();await page.getByRole('button',{name:'Account menu'}).waitFor({timeout:60000});
 await page.locator('.sidebar [data-nav="songs"]').click();await page.getByRole('button',{name:'PraiseCharts',exact:true}).click();await page.getByText('Account linking is awaiting Acity’s PraiseCharts developer credentials.',{exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'Connect my PraiseCharts account'}).count(),0);assert.equal(await page.locator('#modal input[type="password"]').count(),0);
 await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.screenshot({path:'/tmp/acity-praisecharts-setup-mobile.png',fullPage:true});await page.getByRole('button',{name:'Close dialog'}).click();await page.setViewportSize({width:1440,height:1000});
 let response=await fetch(creds.api+'/integrations/praisecharts/status');assert.equal(response.status,401);
 response=await fetch(creds.api+'/integrations/praisecharts/start',{method:'POST',headers:{Authorization:authToken,'Content-Type':'application/json'},body:JSON.stringify({binding:'a'.repeat(43)})});assert.equal(response.status,503);
 // Exercise the connected UI with explicit simulated provider/API responses.
 let connected=false,completed=false,startedBinding;
 await page.route(creds.api+'/integrations/praisecharts/**',async route=>{const req=route.request(),url=new URL(req.url()),path=url.pathname;let data;
  if(path.endsWith('/status'))data={enabled:true,connected};
  else if(path.endsWith('/start')){startedBinding=req.postDataJSON().binding;assert.match(startedBinding,/^[A-Za-z0-9_-]{43}$/);data={authorizeUrl:'https://www.praisecharts.com/api/oauth/authorize?oauth_token=simulated-request'};}
  else if(path.endsWith('/complete')){const body=req.postDataJSON();assert.equal(body.binding,startedBinding);assert.equal(body.token,'simulated-request');assert.equal(body.verifier,'simulated-verifier');completed=true;connected=true;data={connected:true};}
  else if(path.endsWith('/search'))data={items:[{id:'74388',title:'PraiseCharts simulated import',artist:'Test artist',key:'',resourceUrl:'https://www.praisecharts.com/songs/details/74388',owned:true}],from:0};
  else if(path.endsWith('/disconnect')){connected=false;data={connected:false};}
  else throw Error('Unexpected integration route');await route.fulfill({json:data});
 });
 await page.route('https://www.praisecharts.com/api/oauth/authorize?*',route=>route.fulfill({contentType:'text/html',body:'<p>Simulated PraiseCharts authorization screen.</p>'}));
 await page.getByRole('button',{name:'PraiseCharts',exact:true}).click();await page.getByRole('button',{name:'Connect my PraiseCharts account'}).click();await page.waitForURL('https://www.praisecharts.com/api/oauth/authorize?*');
 await page.goto(base+'#praisecharts=callback&oauth_token=simulated-request&oauth_verifier=simulated-verifier');await page.getByText('Your account is connected',{exact:true}).waitFor();assert.equal(completed,true);assert.equal(new URL(page.url()).hash,'');assert.equal(await page.evaluate(()=>sessionStorage.getItem('acity-praisecharts-pending')),null);
 await page.locator('#praisecharts-search input').fill('Test song');await page.getByRole('button',{name:'Search PraiseCharts',exact:true}).click();await page.getByRole('button',{name:'Add to Acity',exact:true}).click();assert.equal(await page.getByLabel('Song title',{exact:true}).inputValue(),'PraiseCharts simulated import');assert.equal(await page.getByLabel('Chord chart / resource link',{exact:true}).inputValue(),'https://www.praisecharts.com/songs/details/74388');await page.getByLabel('Key',{exact:true}).fill('G');await page.getByRole('button',{name:'Save song',exact:true}).click();await page.locator('#toast').filter({hasText:'Song saved'}).waitFor();await page.locator('.song-row').filter({hasText:'PraiseCharts simulated import'}).waitFor();
 await page.getByRole('button',{name:'PraiseCharts',exact:true}).click();await page.getByRole('button',{name:'Disconnect',exact:true}).click();await page.getByRole('button',{name:'Connect my PraiseCharts account'}).waitFor();await page.getByRole('button',{name:'Close dialog'}).click();
 await page.locator('.song-row').filter({hasText:'PraiseCharts simulated import'}).getByRole('button',{name:'Delete',exact:true}).click();await page.getByRole('button',{name:'Delete song',exact:true}).click();await page.locator('#toast').filter({hasText:'Song deleted'}).waitFor();assert.deepEqual(errors,[]);
 console.log('Real staging: disabled setup screen, mobile layout, anonymous 401 and unconfigured 503 passed. Simulated connected UI: browser-bound authorization, fragment cleanup, search, admin-reviewed metadata import and disconnect passed. No real PraiseCharts account was connected.');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exit(1)});
