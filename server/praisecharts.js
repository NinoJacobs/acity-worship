import OAuth from 'oauth-1.0a';
import {resourceInput,downloadInput,chartChoices,publicChartChoices,readChart,chartFilename} from './praisecharts-downloads.js';
import {createHmac,createHash,randomBytes,createCipheriv,createDecipheriv} from 'node:crypto';
import {z} from 'zod';
import {ApiError} from './domain.js';
const API='https://www.praisecharts.com/api';
export const pcBinding=z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const pcToken=z.string().min(1).max(2048).refine(x=>!/[\x00-\x20\x7f]/.test(x));
export const pcComplete=z.object({binding:pcBinding,token:pcToken,verifier:pcToken}).strict();
const digest=value=>createHash('sha256').update(value).digest('hex');
export function tokenVault(encoded){
 const key=Buffer.from(encoded||'','base64');if(key.length!==32)throw Error('PraiseCharts encryption key must contain 32 random bytes.');
 return {
  seal(value,context){const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);cipher.setAAD(Buffer.from(context));const body=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()]);return [iv,cipher.getAuthTag(),body].map(x=>x.toString('base64url')).join('.');},
  open(value,context){const parts=value.split('.').map(x=>Buffer.from(x,'base64url'));if(parts.length!==3)throw Error('Invalid token envelope');const decipher=createDecipheriv('aes-256-gcm',key,parts[0]);decipher.setAAD(Buffer.from(context));decipher.setAuthTag(parts[1]);return JSON.parse(Buffer.concat([decipher.update(parts[2]),decipher.final()]).toString('utf8'));},
 };
}
export function oauthHeaders({consumerKey,consumerSecret,url,method='GET',token,extra={},nonce,timestamp}){
 const oauth=new OAuth({consumer:{key:consumerKey,secret:consumerSecret},signature_method:'HMAC-SHA1',hash_function:(text,key)=>createHmac('sha1',key).update(text).digest('base64')});
 // URLSearchParams uses '+' for spaces; oauth-1.0a does not decode that form.
 // Normalize only the query before signing, preserving literal path plus signs.
 const queryAt=url.indexOf('?'),signingUrl=queryAt<0?url:url.slice(0,queryAt+1)+url.slice(queryAt+1).replace(/\+/g,'%20');
 const auth=oauth.authorize({url:signingUrl,method},token);Object.assign(auth,extra);if(nonce)auth.oauth_nonce=nonce;if(timestamp)auth.oauth_timestamp=timestamp;
 delete auth.oauth_signature;auth.oauth_signature=oauth.getSignature({url:signingUrl,method,data:{}},token?.secret||'',auth);return oauth.toHeader(auth);
}
function providerTokens(raw){const obj=typeof raw==='string'?Object.fromEntries(new URLSearchParams(raw)):raw;if(!pcToken.safeParse(obj?.oauth_token).success||!pcToken.safeParse(obj?.oauth_token_secret).success)throw new ApiError(502,'PraiseCharts returned an unexpected authorization response. Please reconnect.');return {key:obj.oauth_token,secret:obj.oauth_token_secret,confirmed:obj.oauth_callback_confirmed};}
export function normaliseSearch(raw){
 const groups=raw?.in_library?[{data:raw.in_library,owned:true},{data:raw.other_results,owned:false}]:[{data:raw?.arrangements,owned:false}];const seen=new Set(),items=[];
 for(const {data,owned} of groups)for(const row of (Array.isArray(data?.items)?data.items:[]).slice(0,20)){
  const id=String(row.id??row.catalog_item_id??''),d=row.details||{},title=d.title||row.title;
  if(!/^\d{1,20}$/.test(id)||typeof title!=='string'||!title.trim()||seen.has(id))continue;seen.add(id);
  let artists=d.artists?.names??d.artists??row.artists??[];if(!Array.isArray(artists))artists=typeof artists==='string'?[artists]:[];
  const originalKey=typeof d.original_key==='string'?d.original_key.trim():'';
  const key=/^[A-G](?:[#b♯♭])?(?:m| major| minor)?$/i.test(originalKey)?originalKey:'';
  const artist=artists.map(a=>typeof a==='string'?a:a?.name||'').filter(Boolean).join(' / ').slice(0,120);
  // Save a public arrangement page, never an account token or signed download URL.
  items.push({id,title:title.slice(0,120),artist,key,resourceUrl:`https://www.praisecharts.com/songs/details/${id}`,owned});
 }
 return {items};
}
export function createPraiseCharts(pool,{consumerKey,consumerSecret,encryptionKey,callbackUrl,frontendUrl,fetcher=fetch}={}){
 const enabled=Boolean(consumerKey&&consumerSecret&&encryptionKey&&callbackUrl&&frontendUrl),vault=encryptionKey?tokenVault(encryptionKey):null;
 const configured=()=>{if(!enabled)throw new ApiError(503,'PraiseCharts account linking is awaiting Acity developer credentials. You can still add PraiseCharts links to songs.');};
 const approved=async(userId)=>{const r=await pool.query("SELECT 1 FROM public.acity_workspace w,jsonb_array_elements(w.data->'users') u WHERE w.id='acity' AND u->>'id'=$1::text AND u->>'membership'='approved'",[userId]);if(!r.rows.length)throw new ApiError(403,'Acity membership approval is required to connect PraiseCharts.');};
 const request=async(path,{method='GET',token,extra={}}={})=>{
  const url=API+path;let response;try{response=await fetcher(url,{method,headers:{...oauthHeaders({consumerKey,consumerSecret,url,method,token,extra}),Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(15000)});}catch{throw new ApiError(502,'PraiseCharts could not be reached. Please try again later.');}
  if(!response.ok){if(response.status===404&&path.startsWith('/v1.0/library/import-arrangement/'))return {};if([401,403].includes(response.status))throw new ApiError(424,'PraiseCharts did not authorize this request. Check your access or reconnect your account.');throw new ApiError(502,'PraiseCharts could not complete this request. Please try again later.');}
  const text=await response.text();if(text.length>2_000_000)throw new ApiError(502,'PraiseCharts returned too much data. Narrow your search.');try{return JSON.parse(text);}catch{if(path.startsWith('/oauth/'))return text;throw new ApiError(502,'PraiseCharts returned an unexpected response.');}
 };
 const accountToken=async userId=>{const r=await pool.query('SELECT encrypted_token FROM public.acity_praisecharts_connections WHERE user_id=$1',[userId]);if(!r.rows.length)throw new ApiError(409,'Authorize PraiseCharts imports before downloading charts from your purchased library.');return vault.open(r.rows[0].encrypted_token,userId+':account');};
 const locked=async(userId,fn)=>{const client=await pool.connect();try{await client.query('BEGIN');await client.query("SET LOCAL statement_timeout='20s'");await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',['praisecharts:'+userId]);const value=await fn(client);await client.query('COMMIT');return value;}catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}};
 return {
  enabled,
  callback(query){const u=new URL(frontendUrl||'https://ninojacobs.github.io/acity-worship/');const token=query.get('oauth_token'),verifier=query.get('oauth_verifier');const params=new URLSearchParams({praisecharts:'callback'});if(enabled&&pcToken.safeParse(token).success&&pcToken.safeParse(verifier).success){params.set('oauth_token',token);params.set('oauth_verifier',verifier);}else params.set('error','authorization_incomplete');u.hash=params.toString();return u.href;},
  async status(userId){await approved(userId);const r=await pool.query('SELECT connected_at FROM public.acity_praisecharts_connections WHERE user_id=$1',[userId]);return {enabled,connected:enabled&&Boolean(r.rows.length),connectedAt:r.rows[0]?.connected_at||null};},
  async start(userId,body){configured();await approved(userId);const p=z.object({binding:pcBinding}).strict().safeParse(body);if(!p.success)throw new ApiError(400,'Start PraiseCharts authorization from this browser.');
   return locked(userId,async client=>{const raw=await request('/oauth/request_token',{method:'POST',extra:{oauth_callback:callbackUrl}}),token=providerTokens(raw);if(![true,'true'].includes(token.confirmed))throw new ApiError(502,'PraiseCharts did not confirm the callback URL. Check the registered app settings.');
    await client.query("DELETE FROM public.acity_praisecharts_pending WHERE expires_at<now()");
    await client.query("INSERT INTO public.acity_praisecharts_pending(user_id,token_hash,binding_hash,encrypted_token,expires_at) VALUES($1,$2,$3,$4,now()+interval '10 minutes') ON CONFLICT(user_id) DO UPDATE SET token_hash=excluded.token_hash,binding_hash=excluded.binding_hash,encrypted_token=excluded.encrypted_token,expires_at=excluded.expires_at",[userId,digest(token.key),digest(p.data.binding),vault.seal(token,userId+':pending')]);
    return {authorizeUrl:API+'/oauth/authorize?'+new URLSearchParams({oauth_token:token.key})};});
  },
  async complete(userId,body){configured();await approved(userId);const parsed=pcComplete.safeParse(body);if(!parsed.success)throw new ApiError(400,'PraiseCharts authorization is incomplete. Start again from this browser.');const p=parsed.data;
   return locked(userId,async client=>{const r=await client.query('SELECT encrypted_token FROM public.acity_praisecharts_pending WHERE user_id=$1 AND token_hash=$2 AND binding_hash=$3 AND expires_at>now() FOR UPDATE',[userId,digest(p.token),digest(p.binding)]);if(!r.rows.length)throw new ApiError(400,'This authorization has expired or belongs to another browser or account. Start again.');
    const requestToken=vault.open(r.rows[0].encrypted_token,userId+':pending'),access=providerTokens(await request('/oauth/access_token',{method:'POST',token:requestToken,extra:{oauth_verifier:p.verifier}}));
    await client.query('INSERT INTO public.acity_praisecharts_connections(user_id,encrypted_token) VALUES($1,$2) ON CONFLICT(user_id) DO UPDATE SET encrypted_token=excluded.encrypted_token,connected_at=now()',[userId,vault.seal({key:access.key,secret:access.secret},userId+':account')]);await client.query('DELETE FROM public.acity_praisecharts_pending WHERE user_id=$1',[userId]);return {connected:true};});
  },
  async disconnect(userId){return locked(userId,async client=>{await client.query('DELETE FROM public.acity_praisecharts_pending WHERE user_id=$1',[userId]);await client.query('DELETE FROM public.acity_praisecharts_connections WHERE user_id=$1',[userId]);return {connected:false};});},
  async resources(userId,raw){configured();await approved(userId);const p=resourceInput.safeParse(raw);if(!p.success)throw new ApiError(400,'Choose a valid PraiseCharts arrangement.');const token=await accountToken(userId),files=chartChoices(await request('/v1.0/library/import-arrangement/'+p.data.arrangementId,{token}),p.data.arrangementId);return {arrangementId:p.data.arrangementId,...publicChartChoices(files)};},
  async download(userId,raw){configured();await approved(userId);const p=downloadInput.safeParse(raw);if(!p.success)throw new ApiError(400,'Choose a chart and an available key.');const {arrangementId:id,key,fileId}=p.data,token=await accountToken(userId);
   // Recheck the caller's current entitlements and derive the download URL only
   // from provider-owned metadata. Client URLs and SKUs are never accepted.
   const files=chartChoices(await request('/v1.0/library/import-arrangement/'+id,{token}),id),file=files.find(x=>x.key===key&&x.id===fileId);if(!file)throw new ApiError(403,'This chart or key is not available in your PraiseCharts library. Open PraiseCharts to check access.');
   let response;try{response=await fetcher(file.url,{headers:{...oauthHeaders({consumerKey,consumerSecret,url:file.url,token}),Accept:'application/pdf,application/zip'},redirect:'error',signal:AbortSignal.timeout(30000)});}catch{throw new ApiError(502,'PraiseCharts could not deliver the chart. Please try again or open it on PraiseCharts.');}
   if(!response.ok){await response.body?.cancel();if([401,403,404].includes(response.status))throw new ApiError(403,'PraiseCharts has not granted access to this chart in the selected key. Check your purchases on PraiseCharts.');throw new ApiError(502,'PraiseCharts could not complete the chart download. Please try again later.');}
   const result=await readChart(response);return {...result,filename:chartFilename(id,file,result.extension)};
  },
  async search(userId,raw){configured();await approved(userId);const p=z.object({q:z.string().trim().min(2).max(120),scope:z.enum(['library','catalog']).default('library'),from:z.coerce.number().int().min(0).max(1000).default(0)}).strict().safeParse(raw);if(!p.success)throw new ApiError(400,'Search with 2–120 characters.');
   const r=await pool.query('SELECT encrypted_token FROM public.acity_praisecharts_connections WHERE user_id=$1',[userId]);if(!r.rows.length)throw new ApiError(409,'Connect your own PraiseCharts account first.');const token=vault.open(r.rows[0].encrypted_token,userId+':account');const q=new URLSearchParams({q:p.data.q,limit:'20',from:String(p.data.from)});
   // Ask for metadata only: full arrangement products can exceed megabytes.
   for(const field of ['details.artists.names','details.original_key','details.title','id'])q.append('arr_includes[]',field);
   return {...normaliseSearch(await request('/v1.0/'+p.data.scope+'/search?'+q,{token})),from:p.data.from};
  },
 };
}
