import {Hono} from 'hono';
import {cors} from 'hono/cors';
import {bodyLimit} from 'hono/body-limit';
import {ApiError,commandSchema} from './domain.js';
export function createApp({authenticate,repository,origins,notifications,praisecharts,serviceCharts,calendars,googleCalendar,privacy,schedule=promise=>promise.catch(()=>{})}){
 const app=new Hono();
 app.use('*',cors({origin:origin=>origins.includes(origin)?origin:undefined,allowMethods:['GET','POST','OPTIONS'],allowHeaders:['Authorization','Content-Type'],exposeHeaders:['Retry-After','Content-Disposition'],maxAge:600}));
 app.use('*',async(c,next)=>{c.header('Cache-Control','no-store');c.header('X-Content-Type-Options','nosniff');const origin=c.req.header('Origin');if(origin&&!origins.includes(origin))return c.json({error:'This origin is not allowed.'},403);await next();});
 if(praisecharts)app.get('/integrations/praisecharts/callback',c=>{c.header('Referrer-Policy','no-referrer');return c.redirect(praisecharts.callback(new URL(c.req.url).searchParams),303);});
 if(calendars)app.get('/calendar/feed/:token',async c=>{c.header('Referrer-Policy','no-referrer');c.header('Content-Type','text/calendar; charset=utf-8');return c.body(await calendars.feed(c.req.param('token').replace(/\.ics$/,'')));});
 if(googleCalendar)app.get('/integrations/google-calendar/callback',c=>{c.header('Referrer-Policy','no-referrer');return c.redirect(googleCalendar.callback(new URL(c.req.url).searchParams),303);});
 if(privacy)app.get('/privacy/notice',c=>c.json(privacy.notice()));
 app.get('/health',c=>c.json({ok:true,service:'acity-worship-api'}));
 app.use('*',async(c,next)=>{const header=c.req.header('Authorization')||'';if(!header.startsWith('Bearer '))return c.json({error:'Sign in to continue.'},401);
 const user=await authenticate(header.slice(7));if(!user)return c.json({error:'Your session has expired. Please sign in again.'},401);if(!user.verified)return c.json({error:'Verify your email address to continue.',code:'EMAIL_UNVERIFIED'},403);
 c.set('identity',user);if(!await repository.admit(user.id)){c.header('Retry-After','60');return c.json({error:'Too many requests. Please wait a minute.'},429);}await next();});
 app.use('*',bodyLimit({maxSize:256*1024,onError:c=>c.json({error:'Request is too large.'},413)}));
 app.get('/state',async c=>c.json(await repository.execute(c.get('identity'))));
 app.post('/commands',async c=>{let body;try{body=await c.req.json();}catch{return c.json({error:'Send a JSON command.'},400);}const parsed=commandSchema.safeParse(body);if(!parsed.success)return c.json({error:'Choose a valid command and workspace revision.'},400);const result=await repository.execute(c.get('identity'),parsed.data);if(serviceCharts&&['setlist','service','publish','song','bulkSongs','deleteSong','deleteService'].includes(parsed.data.type))schedule(serviceCharts.queue().then(()=>serviceCharts.drain()).catch(()=>console.error('Service chart preparation deferred.')));if(googleCalendar&&['service','assign','autoplan','publish','reopen','respond','availability','applyReplacement','attendance','deleteService','approve','reject'].includes(parsed.data.type))schedule(googleCalendar.syncAll().catch(()=>console.error('Calendar sync deferred.')));if(notifications)schedule(notifications.flush().catch(()=>console.error('Push delivery deferred; notification remains in the inbox.')));return c.json(result);});
 if(privacy){
  app.get('/privacy',async c=>c.json(await privacy.status(c.get('identity').id)));
  app.get('/privacy/export',async c=>{c.header('Content-Disposition','attachment; filename="acity-personal-data.json"');return c.json(await privacy.export(c.get('identity').id));});
  app.get('/privacy/admin',async c=>c.json(await privacy.dashboard(c.get('identity').id,c.req.query('page'))));
  app.get('/privacy/retention-preview',async c=>c.json(await privacy.preview(c.get('identity').id)));
  for(const [route,method] of [['acknowledge','acknowledge'],['requests','request'],['review','review'],['retention','retention'],['cleanup','cleanup'],['erase','erase']])app.post('/privacy/'+route,async c=>c.json(await privacy[method](c.get('identity').id,await parseBody(c))));
 }
 if(notifications){
  app.get('/notifications',async c=>{schedule(notifications.flush().catch(()=>{}));return c.json(await notifications.inbox(c.get('identity').id));});
  app.post('/notifications/read',async c=>{const body=await parseBody(c);return c.json(await notifications.read(c.get('identity').id,body));});
  app.get('/push/config',c=>c.json({enabled:notifications.enabled,publicKey:notifications.publicKey}));
  for(const [path,method] of [['subscribe','subscribe'],['unsubscribe','unsubscribe'],['status','status']])app.post('/push/'+path,async c=>c.json(await notifications[method](c.get('identity').id,await parseBody(c))));
 }
 if(calendars){
  app.get('/calendar/subscription',async c=>c.json(await calendars.status(c.get('identity').id)));
  app.post('/calendar/subscription',async c=>c.json(await calendars.enable(c.get('identity').id,await parseBody(c))));
  app.post('/calendar/subscription/revoke',async c=>c.json(await calendars.disable(c.get('identity').id)));
 }
 if(googleCalendar){
  const root='/integrations/google-calendar';
  app.get(root+'/status',async c=>c.json(await googleCalendar.status(c.get('identity').id)));
  for(const method of ['start','complete','disconnect'])app.post(root+'/'+method,async c=>c.json(await googleCalendar[method](c.get('identity').id,method==='disconnect'?undefined:await parseBody(c))));
  app.post(root+'/sync',async c=>{await googleCalendar.status(c.get('identity').id);await googleCalendar.sync(c.get('identity').id);return c.json(await googleCalendar.status(c.get('identity').id));});
 }
 if(serviceCharts){
  const root='/services/:serviceId/songs/:songId';
  app.get(root+'/resources',async c=>{const result=await serviceCharts.resources(c.get('identity').id,{serviceId:c.req.param('serviceId'),songId:c.req.param('songId')});if(result.preparing)schedule(serviceCharts.drain().catch(()=>{}));return c.json(result);});
  app.post(root+'/download',async c=>{const file=await serviceCharts.download(c.get('identity').id,{serviceId:c.req.param('serviceId'),songId:c.req.param('songId')},await parseBody(c));c.header('Content-Type',file.type);c.header('Content-Disposition',`attachment; filename="${file.filename}"`);c.header('Content-Length',String(file.bytes.length));return c.body(file.bytes);});
 }
 if(praisecharts){
  const root='/integrations/praisecharts';
  app.get(root+'/status',async c=>c.json(await praisecharts.status(c.get('identity').id)));
  app.get(root+'/resources',async c=>c.json(await praisecharts.resources(c.get('identity').id,c.req.query())));
  app.post(root+'/download',async c=>{const file=await praisecharts.download(c.get('identity').id,await parseBody(c));c.header('Content-Type',file.type);c.header('Content-Disposition',`attachment; filename="${file.filename}"`);c.header('Content-Length',String(file.bytes.length));return c.body(file.bytes);});
  app.get(root+'/search',async c=>c.json(await praisecharts.search(c.get('identity').id,c.req.query())));
  for(const method of ['start','complete','disconnect'])app.post(root+'/'+method,async c=>{const result=await praisecharts[method](c.get('identity').id,method==='disconnect'?undefined:await parseBody(c));if(method==='complete'&&serviceCharts)schedule(serviceCharts.queue(true).then(()=>serviceCharts.drain()).catch(()=>{}));return c.json(result);});
 }
 app.notFound(c=>c.json({error:'Endpoint not found.'},404));
 app.onError((e,c)=>{if(e instanceof ApiError)return c.json({error:e.message},e.status);const ref=crypto.randomUUID();console.error('Acity API error',ref,e.name,e.code||'');return c.json({error:'The server could not complete this request. Please try again.',reference:ref},500);});
 return app;
}

async function parseBody(c){try{return await c.req.json();}catch{throw new ApiError(400,'Send a JSON request.');}}
