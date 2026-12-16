import {randomBytes,createCipheriv,createDecipheriv} from 'node:crypto';
import {ApiError} from './domain.js';
import {digest,personalEvents} from './calendar-subscriptions.js';
const scope='https://www.googleapis.com/auth/calendar.app.created';
export function googleEvent(e){return {id:e.id,summary:e.title,location:e.location,description:e.description,start:{dateTime:e.start,timeZone:'Africa/Johannesburg'},end:{dateTime:e.end,timeZone:'Africa/Johannesburg'},reminders:{useDefault:false,overrides:[{method:'popup',minutes:2880}]}};}
export function createGoogleCalendar(pool,{clientId,clientSecret,callbackUrl,frontendUrl,encryptionKey},fetcher=fetch){
 const enabled=Boolean(clientId&&clientSecret&&callbackUrl&&encryptionKey);
 const key=encryptionKey?Buffer.from(encryptionKey,'base64'):null;
 const crypt=(value,userId)=>{const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);c.setAAD(Buffer.from('acity-google-calendar:'+userId));const bytes=Buffer.concat([c.update(JSON.stringify(value)),c.final()]);return Buffer.concat([iv,c.getAuthTag(),bytes]).toString('base64');};
 const decrypt=(value,userId)=>{const bytes=Buffer.from(value,'base64'),d=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));d.setAAD(Buffer.from('acity-google-calendar:'+userId));d.setAuthTag(bytes.subarray(12,28));return JSON.parse(Buffer.concat([d.update(bytes.subarray(28)),d.final()]).toString());};
 const workspace=async(id,client=pool)=>{const {rows}=await client.query(`SELECT data FROM public.acity_workspace WHERE id='acity'`);const data=rows[0]?.data;if(!data?.users.some(u=>u.id===id&&u.membership==='approved'))throw new ApiError(403,'Church membership approval is required.');return data;};
 async function tokenRequest(body){const r=await fetcher('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({...body,client_id:clientId,client_secret:clientSecret}),signal:AbortSignal.timeout(15000)});if(!r.ok)throw new ApiError(409,'Google Calendar authorization expired. Disconnect and connect again.');return r.json();}
 async function request(token,path,method='GET',body){const r=await fetcher('https://www.googleapis.com/calendar/v3/'+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(15000)});if(!r.ok){const e=new ApiError(502,'Google Calendar could not be updated. Please try syncing again.');e.providerStatus=r.status;throw e;}return r.status===204?null:r.json();}
 async function sync(userId){
  if(!enabled)return;
  // Serialize consent changes, syncs and disconnects across function instances.
  const client=await pool.connect();try{await client.query('BEGIN');await client.query("SET LOCAL lock_timeout='1s'");await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',['google-calendar:'+userId]);
   const {rows}=await client.query('SELECT * FROM public.acity_google_calendars WHERE user_id=$1 FOR UPDATE',[userId]);const row=rows[0];if(!row){await client.query('COMMIT');return;}
   const refreshed=await tokenRequest({grant_type:'refresh_token',refresh_token:decrypt(row.encrypted_token,userId).refresh_token}),access=refreshed.access_token;
   let calendarId=row.calendar_id;
   if(!calendarId){const calendar=await request(access,'calendars','POST',{summary:'Acity · My services & events',timeZone:'Africa/Johannesburg',description:'Your published Acity assignments and events. Two-day reminders.'});calendarId=calendar.id;await client.query('UPDATE public.acity_google_calendars SET calendar_id=$2 WHERE user_id=$1',[userId,calendarId]);}
   // Re-read the current plan rather than trusting the command's old snapshot.
   const {rows:work}=await client.query("SELECT data FROM public.acity_workspace WHERE id='acity'");const events=personalEvents(work[0].data,userId),desired=new Map(events.map(e=>[e.id,googleEvent(e)]));
   const stored=row.events||{},root='calendars/'+encodeURIComponent(calendarId)+'/events';
   let operations=0;
   for(const id of Object.keys(stored))if(!desired.has(id)){try{await request(access,root+'/'+id,'DELETE');}catch(e){if(![404,410].includes(e.providerStatus))throw e;}delete stored[id];if(++operations>=40)break;}
   for(const [id,event] of desired){if(operations>=40)break;const hash=digest(JSON.stringify(event));if(stored[id]===hash)continue;
    try{await request(access,root+'/'+id,'PUT',event);}catch(e){if(e.providerStatus!==404)throw e;try{await request(access,root,'POST',event);}catch(insert){if(insert.providerStatus!==409)throw insert;await request(access,root+'/'+id,'PUT',event);}}
    stored[id]=hash;operations++;
   }
   await client.query('UPDATE public.acity_google_calendars SET events=$2,last_synced_at=now(),last_error=NULL WHERE user_id=$1',[userId,JSON.stringify(stored)]);await client.query('COMMIT');
  }catch(e){await client.query('ROLLBACK');await pool.query("UPDATE public.acity_google_calendars SET last_error='Calendar sync needs attention. Try syncing again or reconnect Google.' WHERE user_id=$1",[userId]);throw e;}finally{client.release();}
 }
 return {
  enabled,
  callback(params){const target=new URL(frontendUrl);const hash=new URLSearchParams({googleCalendar:'callback'});for(const name of ['code','state','error'])if(params.get(name))hash.set(name,params.get(name).slice(0,4096));target.hash=hash.toString();return target.href;},
  async status(id){await workspace(id);const {rows}=await pool.query('SELECT calendar_id,last_synced_at,last_error FROM public.acity_google_calendars WHERE user_id=$1',[id]);return {enabled,connected:Boolean(rows.length),lastSyncedAt:rows[0]?.last_synced_at||null,error:rows[0]?.last_error||null};},
  async start(id,body){if(!enabled)throw new ApiError(503,'Google Calendar needs Acity’s Google OAuth setup. Calendar subscriptions are available now.');if(body?.consent!==true)throw new ApiError(400,'Allow Google Calendar syncing to continue.');await workspace(id);
   const state=randomBytes(32).toString('base64url'),verifier=randomBytes(32).toString('base64url');await pool.query("DELETE FROM public.acity_google_calendar_pending WHERE expires_at<now()");await pool.query("INSERT INTO public.acity_google_calendar_pending(user_id,state_hash,verifier,expires_at) VALUES($1,$2,$3,now()+interval '10 minutes') ON CONFLICT(user_id) DO UPDATE SET state_hash=$2,verifier=$3,expires_at=excluded.expires_at",[id,digest(state),verifier]);
   const url=new URL('https://accounts.google.com/o/oauth2/v2/auth');url.search=new URLSearchParams({client_id:clientId,redirect_uri:callbackUrl,response_type:'code',scope,state,code_challenge:Buffer.from(digest(verifier),'hex').toString('base64url'),code_challenge_method:'S256',access_type:'offline',prompt:'consent'});return {url:url.href};
  },
  async complete(id,body){if(!enabled)throw new ApiError(503,'Google Calendar is not configured.');await workspace(id);if(typeof body?.state!=='string'||typeof body?.code!=='string'||body.code.length>4096)throw new ApiError(400,'Restart the Google Calendar connection.');
   const {rows}=await pool.query('DELETE FROM public.acity_google_calendar_pending WHERE user_id=$1 AND state_hash=$2 AND expires_at>now() RETURNING verifier',[id,digest(body.state)]);if(!rows.length)throw new ApiError(400,'Calendar authorization expired or belongs to another account. Restart the connection.');
   const token=await tokenRequest({grant_type:'authorization_code',code:body.code,redirect_uri:callbackUrl,code_verifier:rows[0].verifier});if(!token.refresh_token||!token.scope?.split(' ').includes(scope))throw new ApiError(400,'Allow the requested Acity calendar permission, then reconnect.');
   await pool.query('INSERT INTO public.acity_google_calendars(user_id,encrypted_token) VALUES($1,$2) ON CONFLICT(user_id) DO UPDATE SET encrypted_token=$2,last_error=NULL',[id,crypt({refresh_token:token.refresh_token},id)]);await sync(id);return {connected:true};
  },
  sync,
  async syncAll(){if(!enabled)return;const {rows}=await pool.query('SELECT c.user_id FROM public.acity_google_calendars c JOIN neon_auth."user" u ON u.id=c.user_id WHERE u."emailVerified"=true AND coalesce(u.banned,false)=false ORDER BY c.last_synced_at NULLS FIRST LIMIT 30');for(const {user_id} of rows)try{await sync(user_id);}catch{ /* status retains a generic retry message */ }},
  async disconnect(id){
   const client=await pool.connect();try{await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',['google-calendar:'+id]);const {rows}=await client.query('SELECT * FROM public.acity_google_calendars WHERE user_id=$1 FOR UPDATE',[id]);const row=rows[0];
    if(row&&enabled){const token=decrypt(row.encrypted_token,id);const refreshed=await tokenRequest({grant_type:'refresh_token',refresh_token:token.refresh_token});if(row.calendar_id)try{await request(refreshed.access_token,'calendars/'+encodeURIComponent(row.calendar_id),'DELETE');}catch(e){if(![404,410].includes(e.providerStatus))throw e;}await fetcher('https://oauth2.googleapis.com/revoke',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({token:token.refresh_token}),signal:AbortSignal.timeout(15000)});}
    await client.query('DELETE FROM public.acity_google_calendars WHERE user_id=$1',[id]);await client.query('DELETE FROM public.acity_google_calendar_pending WHERE user_id=$1',[id]);await client.query('COMMIT');return {connected:false};
   }catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}
  },
 };
}
