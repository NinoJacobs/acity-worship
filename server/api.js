import {Hono} from 'hono';
import {cors} from 'hono/cors';
import {bodyLimit} from 'hono/body-limit';
import {ApiError,commandSchema} from './domain.js';
export function createApp({authenticate,repository,origins}){
 const app=new Hono();
 app.use('*',cors({origin:origin=>origins.includes(origin)?origin:undefined,allowMethods:['GET','POST','OPTIONS'],allowHeaders:['Authorization','Content-Type'],exposeHeaders:['Retry-After'],maxAge:600}));
 app.use('*',async(c,next)=>{c.header('Cache-Control','no-store');c.header('X-Content-Type-Options','nosniff');const origin=c.req.header('Origin');if(origin&&!origins.includes(origin))return c.json({error:'This origin is not allowed.'},403);await next();});
 app.get('/health',c=>c.json({ok:true,service:'acity-worship-api'}));
 app.use('*',async(c,next)=>{const header=c.req.header('Authorization')||'';if(!header.startsWith('Bearer '))return c.json({error:'Sign in to continue.'},401);
 const user=await authenticate(header.slice(7));if(!user)return c.json({error:'Your session has expired. Please sign in again.'},401);if(!user.verified)return c.json({error:'Verify your email address to continue.',code:'EMAIL_UNVERIFIED'},403);
 c.set('identity',user);if(!await repository.admit(user.id)){c.header('Retry-After','60');return c.json({error:'Too many requests. Please wait a minute.'},429);}await next();});
 app.use('*',bodyLimit({maxSize:32*1024,onError:c=>c.json({error:'Request is too large.'},413)}));
 app.get('/state',async c=>c.json(await repository.execute(c.get('identity'))));
 app.post('/commands',async c=>{let body;try{body=await c.req.json();}catch{return c.json({error:'Send a JSON command.'},400);}const parsed=commandSchema.safeParse(body);if(!parsed.success)return c.json({error:'Choose a valid command and workspace revision.'},400);return c.json(await repository.execute(c.get('identity'),parsed.data));});
 app.notFound(c=>c.json({error:'Endpoint not found.'},404));
 app.onError((e,c)=>{if(e instanceof ApiError)return c.json({error:e.message},e.status);const ref=crypto.randomUUID();console.error('Acity API error',ref,e.name,e.code||'');return c.json({error:'The server could not complete this request. Please try again.',reference:ref},500);});
 return app;
}
