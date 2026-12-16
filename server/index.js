import {createPrivacy} from './privacy.js';
import {createCalendarSubscriptions} from './calendar-subscriptions.js';
import {createGoogleCalendar} from './google-calendar.js';
import pg from 'pg';
import {createServiceCharts} from './service-charts.js';
import {createPraiseCharts} from './praisecharts.js';
import {attachDatabasePool,waitUntil} from '@neon/functions';
import {createNotifications} from './notifications.js';
import {createRemoteJWKSet,jwtVerify} from 'jose';
import {createApp} from './api.js';
import {createRepository} from './repository.js';
const required=['DATABASE_URL','NEON_AUTH_BASE_URL','NEON_AUTH_JWKS_URL','ADMIN_EMAIL','APP_ORIGINS','VAPID_PUBLIC_KEY','VAPID_PRIVATE_KEY'];
for(const key of required)if(!process.env[key])throw Error(`Missing ${key}`);
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,max:5,idleTimeoutMillis:10000,connectionTimeoutMillis:10000});
attachDatabasePool(pool);
const jwks=createRemoteJWKSet(new URL(process.env.NEON_AUTH_JWKS_URL));
const issuer=new URL(process.env.NEON_AUTH_BASE_URL).origin;
async function authenticate(token){
 let payload;try{({payload}=await jwtVerify(token,jwks,{issuer,algorithms:['EdDSA']}));}catch{return null;}
 if(typeof payload.sub!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(payload.sub))return null;
 // Check the current auth record, including email verification and ban state.
 const {rows}=await pool.query('SELECT id, name, email, "emailVerified", banned FROM neon_auth."user" WHERE id=$1',[payload.sub]);
 const u=rows[0];if(!u||u.banned)return null;
 return {id:u.id,name:u.name,email:u.email,verified:u.emailVerified};
}
const notifications=createNotifications(pool,{publicKey:process.env.VAPID_PUBLIC_KEY,privateKey:process.env.VAPID_PRIVATE_KEY,subject:'mailto:'+process.env.ADMIN_EMAIL});
const praisecharts=createPraiseCharts(pool,{consumerKey:process.env.PRAISECHARTS_CONSUMER_KEY,consumerSecret:process.env.PRAISECHARTS_CONSUMER_SECRET,encryptionKey:process.env.PRAISECHARTS_ENCRYPTION_KEY,callbackUrl:process.env.PRAISECHARTS_CALLBACK_URL,frontendUrl:process.env.PRAISECHARTS_FRONTEND_URL});
const serviceCharts=createServiceCharts(pool,praisecharts,process.env.ADMIN_EMAIL);
const callbackUrl=process.env.PRAISECHARTS_CALLBACK_URL.replace('/integrations/praisecharts/callback','/integrations/google-calendar/callback');
const calendars=createCalendarSubscriptions(pool,{apiUrl:new URL(callbackUrl).origin,frontendUrl:process.env.PRAISECHARTS_FRONTEND_URL});
const googleCalendar=createGoogleCalendar(pool,{clientId:process.env.GOOGLE_CALENDAR_CLIENT_ID,clientSecret:process.env.GOOGLE_CALENDAR_CLIENT_SECRET,callbackUrl,frontendUrl:process.env.PRAISECHARTS_FRONTEND_URL,encryptionKey:process.env.PRAISECHARTS_ENCRYPTION_KEY});
const privacy=createPrivacy(pool,{adminEmail:process.env.ADMIN_EMAIL,googleCalendar});
export default createApp({privacy,calendars,googleCalendar,serviceCharts,praisecharts,authenticate,repository:createRepository(pool,process.env.ADMIN_EMAIL,notifications),origins:process.env.APP_ORIGINS.split(','),notifications,schedule:waitUntil});
