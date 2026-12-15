import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,createHmac} from 'node:crypto';
import {tokenVault,oauthHeaders,createPraiseCharts,normaliseSearch} from '../server/praisecharts.js';
import {createApp} from '../server/api.js';
const encryptionKey=randomBytes(32).toString('base64');
function fakePool(){const pending=new Map(),accounts=new Map();const pool={pending,accounts,approved:new Set(['alice','bob']),async connect(){return {...pool,release(){}};},async query(sql,p=[]){
 if(/^(BEGIN|COMMIT|ROLLBACK|SET LOCAL|SELECT pg_advisory)/.test(sql))return {rows:[]};
 if(sql.includes('FROM public.acity_workspace'))return {rows:pool.approved.has(p[0])?[{ok:1}]:[]};
 if(sql.startsWith('INSERT INTO public.acity_praisecharts_pending')){pending.set(p[0],{hash:p[1],binding:p[2],encrypted_token:p[3],expires:Date.now()+600000});return {rows:[]};}
 if(sql.startsWith('SELECT encrypted_token FROM public.acity_praisecharts_pending')){const v=pending.get(p[0]);return {rows:v&&v.hash===p[1]&&v.binding===p[2]&&v.expires>Date.now()?[v]:[]};}
 if(sql.startsWith('DELETE FROM public.acity_praisecharts_pending')){if(p.length)pending.delete(p[0]);return {rows:[]};}
 if(sql.startsWith('INSERT INTO public.acity_praisecharts_connections')){accounts.set(p[0],{encrypted_token:p[1],connected_at:'2026-12-15T12:00:00Z'});return {rows:[]};}
 if(sql.startsWith('DELETE FROM public.acity_praisecharts_connections')){accounts.delete(p[0]);return {rows:[]};}
 if(sql.includes('FROM public.acity_praisecharts_connections'))return {rows:accounts.has(p[0])?[accounts.get(p[0])]:[]};
 throw Error('Unexpected test SQL');
 }};return pool;}
const settings={consumerKey:'consumer-key',consumerSecret:'consumer-secret',encryptionKey,callbackUrl:'https://api.example.com/integrations/praisecharts/callback',frontendUrl:'https://ninojacobs.github.io/acity-worship/'};
const binding='a'.repeat(43),otherBinding='b'.repeat(43);
function fixture(){const pool=fakePool(),calls=[];const pc=createPraiseCharts(pool,{...settings,fetcher:async(url,options)=>{calls.push({url,options});if(url.endsWith('/oauth/request_token'))return Response.json({oauth_token:'request-token',oauth_token_secret:'request-secret',oauth_callback_confirmed:true});if(url.endsWith('/oauth/access_token'))return Response.json({oauth_token:'access-token',oauth_token_secret:'access-secret'});return Response.json({in_library:{items:[{id:74388,details:{title:'Test song',artists:{names:['Artist']}}}]},other_results:{items:[]}});}});return {pc,pool,calls};}
test('OAuth signatures match the published OAuth 1.0 reference vector',()=>{
 const {Authorization}=oauthHeaders({consumerKey:'dpf43f3p2l4k3l03',consumerSecret:'kd94hf93k423kf44',url:'http://photos.example.net/photos?file=vacation.jpg&size=original',token:{key:'nnch734d00sl2jdk',secret:'pfkkdhi9sl3r4s00'},nonce:'kllo9940pd9333jh',timestamp:'1191242096'});
 assert.ok(Authorization.includes('oauth_signature="tR3%2BTy81lMeYAr%2FFid0kMTYa%2FWM%3D"'));
});
test('callbacks and verifiers are signed rather than appended after signing',()=>{
 const headers=oauthHeaders({...settings,url:'https://www.praisecharts.com/api/oauth/request_token',method:'POST',extra:{oauth_callback:settings.callbackUrl},nonce:'nonce',timestamp:'1'});
 const values=Object.fromEntries([...headers.Authorization.matchAll(/(oauth_\w+)="([^"]*)"/g)].map(m=>[m[1],decodeURIComponent(m[2])]));const signature=values.oauth_signature;delete values.oauth_signature;
 const encode=s=>encodeURIComponent(s).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());const parameters=Object.entries(values).sort().map(([k,v])=>encode(k)+'='+encode(v)).join('&');const base='POST&'+encode('https://www.praisecharts.com/api/oauth/request_token')+'&'+encode(parameters);
 assert.equal(signature,createHmac('sha1','consumer-secret&').update(base).digest('base64'));
});
test('stored tokens are encrypted, authenticated and bound to their account and purpose',()=>{
 const vault=tokenVault(encryptionKey),value={key:'private-token',secret:'private-secret'},sealed=vault.seal(value,'alice:account');assert.doesNotMatch(sealed,/private/);assert.deepEqual(vault.open(sealed,'alice:account'),value);assert.throws(()=>vault.open(sealed,'bob:account'));assert.throws(()=>vault.open(sealed,'alice:pending'));assert.throws(()=>vault.open(sealed.slice(0,-4)+'AAAA','alice:account'));assert.throws(()=>tokenVault('bad'));
});
test('unconfigured integrations fail closed without making provider calls',async()=>{
 let called=false;const pc=createPraiseCharts(fakePool(),{fetcher:async()=>{called=true;}});assert.deepEqual(await pc.status('alice'),{enabled:false,connected:false,connectedAt:null});await assert.rejects(()=>pc.start('alice',{binding}),/awaiting Acity developer credentials/);assert.equal(called,false);
});
test('authorization is browser-bound, per user, expiring and consumed once',async()=>{
 const {pc,pool,calls}=fixture();const start=await pc.start('alice',{binding});assert.match(start.authorizeUrl,/request-token/);assert.ok(!pool.pending.get('alice').encrypted_token.includes('request-secret'));
 await assert.rejects(()=>pc.complete('bob',{binding,token:'request-token',verifier:'verifier'}),/another browser or account/);
 await assert.rejects(()=>pc.complete('alice',{binding:otherBinding,token:'request-token',verifier:'verifier'}),/another browser or account/);
 await assert.rejects(()=>pc.complete('alice',{binding,token:'wrong-token',verifier:'verifier'}),/another browser or account/);assert.equal(calls.length,1);
 assert.deepEqual(await pc.complete('alice',{binding,token:'request-token',verifier:'verifier'}),{connected:true});assert.equal(pool.pending.size,0);assert.equal(pool.accounts.size,1);assert.ok(!pool.accounts.get('alice').encrypted_token.includes('access-secret'));
 await assert.rejects(()=>pc.complete('alice',{binding,token:'request-token',verifier:'verifier'}),/another browser or account/);
 await assert.rejects(()=>pc.search('bob',{q:'Test'}),/own PraiseCharts account/);
 const results=await pc.search('alice',{q:'Test & artist',scope:'library'});assert.equal(results.items[0].owned,true);assert.match(calls.at(-1).url,/q=Test\+%26\+artist/);assert.match(calls.at(-1).options.headers.Authorization,/access-token/);assert.doesNotMatch(JSON.stringify(results),/access-token|access-secret|request-secret/);
 await pc.disconnect('alice');assert.equal(pool.accounts.size,0);await assert.rejects(()=>pc.search('alice',{q:'Test'}),/own PraiseCharts account/);
});
test('expired requests and unapproved membership cannot use the integration',async()=>{
 const {pc,pool}=fixture();await pc.start('alice',{binding});pool.pending.get('alice').expires=0;await assert.rejects(()=>pc.complete('alice',{binding,token:'request-token',verifier:'v'}),/expired/);pool.approved.delete('alice');await assert.rejects(()=>pc.search('alice',{q:'Test'}),/approval/);await assert.rejects(()=>pc.start('alice',{binding}),/approval/);await pc.disconnect('alice');
});
test('search responses expose only song metadata and public PraiseCharts links',()=>{
 const result=normaliseSearch({in_library:{items:[{id:'123',details:{title:'Song',artists:{names:['Artist']}},oauth_token:'secret',download:'https://evil.example/token'}]},other_results:{items:[{id:'123',title:'duplicate'},{id:'evil/path',title:'bad'}]}});
 assert.equal(result.items.length,1);assert.equal(result.items[0].resourceUrl,'https://www.praisecharts.com/songs/details/123');assert.doesNotMatch(JSON.stringify(result),/secret|evil|download/);
});
test('callback is fixed, returns only transient codes in a fragment, and protected APIs need auth',async()=>{
 const {pc}=fixture();const app=createApp({authenticate:async()=>({id:'alice',verified:true}),repository:{admit:async()=>true},origins:[],praisecharts:pc});
 let response=await app.request('/integrations/praisecharts/status');assert.equal(response.status,401);
 response=await app.request('/integrations/praisecharts/callback?oauth_token=request-token&oauth_verifier=verifier&returnUrl=https://evil.example');assert.equal(response.status,303);const target=new URL(response.headers.get('Location'));assert.equal(target.origin,'https://ninojacobs.github.io');assert.equal(target.search,'');assert.match(target.hash,/oauth_verifier=verifier/);assert.equal(response.headers.get('Referrer-Policy'),'no-referrer');
 response=await app.request('/integrations/praisecharts/status',{headers:{Authorization:'Bearer token'}});assert.equal(response.status,200);assert.deepEqual(await response.json(),{enabled:true,connected:false,connectedAt:null});
});
test('provider errors are sanitized and invalid searches cannot alter provider paths',async()=>{
 const pool=fakePool();const pc=createPraiseCharts(pool,{...settings,fetcher:async()=>new Response('consumer-secret detailed error',{status:401})});await assert.rejects(()=>pc.start('alice',{binding}),e=>e.status===424&&!e.message.includes('consumer-secret'));
 await assert.rejects(()=>pc.search('alice',{q:'Test',scope:'../../admin'}),/Search with/);await assert.rejects(()=>pc.start('alice',{binding,userId:'bob'}),/from this browser/);
});
test('OAuth signatures treat form-encoded spaces correctly without changing literal plus signs',()=>{
 const value='Goodness of God & Grace + café',base='https://www.praisecharts.com/api/v1.0/catalog/search';
 const options={...settings,nonce:'fixed-nonce',timestamp:'1191242096',token:{key:'user-token',secret:'user-secret'}};
 const form=oauthHeaders({...options,url:base+'?'+new URLSearchParams({q:value})});
 const escaped=oauthHeaders({...options,url:base+'?q='+encodeURIComponent(value)});
 assert.deepEqual(form,escaped);
 assert.notDeepEqual(form,oauthHeaders({...options,url:base+'?q='+encodeURIComponent(value.replace('+',' '))}));
 const pathPlus=oauthHeaders({...options,url:base+'+extra?q=Goodness+of+God'});
 const escapedPath=oauthHeaders({...options,url:base+'%20extra?q=Goodness%20of%20God'});assert.notDeepEqual(pathPlus,escapedPath);
});
test('search requests a small metadata projection instead of oversized full arrangements',async()=>{
 const pool=fakePool(),vault=tokenVault(encryptionKey);pool.accounts.set('alice',{encrypted_token:vault.seal({key:'user-token',secret:'user-secret'},'alice:account')});
 const pc=createPraiseCharts(pool,{...settings,fetcher:async url=>{
  const query=new URL(url).searchParams;assert.equal(query.get('q'),'Goodness of God');assert.equal(query.has('product_types[]'),false);
  if(!query.getAll('arr_includes[]').includes('details.title'))return Response.json({padding:'x'.repeat(2_000_001)});
  assert.deepEqual(query.getAll('arr_includes[]'),['details.artists.names','details.title','id']);
  return Response.json({arrangements:{items:[{id:123,details:{title:'Goodness of God',artists:{names:['Artist']}}}]}});
 }});
 const result=await pc.search('alice',{q:'Goodness of God',scope:'catalog'});assert.equal(result.items[0].title,'Goodness of God');assert.equal(result.items[0].artist,'Artist');
});
