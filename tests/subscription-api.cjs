const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');const {readFileSync}=require('node:fs');const {createECDH,randomBytes,randomUUID}=require('node:crypto');const assert=require('node:assert/strict');
const creds=JSON.parse(readFileSync('.env.staging-test','utf8'));if(!readFileSync('dist/config.js','utf8').includes(creds.auth))throw Error('Subscription tests require staging.');
(async()=>{const browser=await chromium.launch(),registered=[];let tokens=[];try{
 for(const key of ['admin','member']){const context=await browser.newContext(),page=await context.newPage();await page.goto('http://127.0.0.1:5180');tokens.push(await page.evaluate(async({url,account})=>{const {createAuthClient}=await import('./auth-sdk.js');const auth=createAuthClient(url),r=await auth.signIn.email(account);if(r.error)throw Error(r.error.message);return (await auth.getSession()).data.session.token;},{url:creds.auth,account:creds[key]}));}
 const api=async(path,index,body)=>{const r=await fetch(creds.api+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+tokens[index],'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json()};};
 const key=createECDH('prime256v1');key.generateKeys();const endpoint='https://fcm.googleapis.com/fcm/send/acity-staging-'+randomUUID();const sub={endpoint,keys:{p256dh:key.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url')}};
 let result=await api('/push/config',0);assert.equal(result.data.enabled,true);assert.ok(result.data.publicKey);assert.equal(result.data.privateKey,undefined);
 result=await api('/push/subscribe',0,sub);assert.equal(result.status,200);registered.push(endpoint);assert.equal((await api('/push/status',0,{endpoint})).data.subscribed,true);
 assert.equal((await api('/push/subscribe',1,sub)).status,409);assert.equal((await api('/push/status',1,{endpoint})).data.subscribed,false);
 await api('/push/unsubscribe',1,{endpoint});assert.equal((await api('/push/status',0,{endpoint})).data.subscribed,true);
 await api('/push/unsubscribe',0,{endpoint});assert.equal((await api('/push/status',0,{endpoint})).data.subscribed,false);
 assert.equal((await api('/push/subscribe',0,{...sub,endpoint:'https://127.0.0.1/private'})).status,400);
 const raceEndpoint='https://fcm.googleapis.com/fcm/send/acity-staging-'+randomUUID();registered.push(raceEndpoint);
 const race=await Promise.all([api('/push/subscribe',0,{...sub,endpoint:raceEndpoint}),api('/push/subscribe',1,{...sub,endpoint:raceEndpoint})]);assert.deepEqual(race.map(x=>x.status).sort(),[200,409]);
 console.log('Live subscription registration, ownership isolation, cross-user removal protection, atomic registration races and SSRF rejection passed. No provider messages were sent.');
}finally{for(const endpoint of registered)for(const token of tokens)try{await fetch(creds.api+'/push/unsubscribe',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({endpoint})});}catch{}await browser.close();}})().catch(e=>{console.error(e);process.exit(1)});
