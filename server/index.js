import pg from 'pg';
import {attachDatabasePool} from '@neon/functions';
import {createRemoteJWKSet,jwtVerify} from 'jose';
import {createApp} from './api.js';
import {createRepository} from './repository.js';
const required=['DATABASE_URL','NEON_AUTH_BASE_URL','NEON_AUTH_JWKS_URL','ADMIN_EMAIL','APP_ORIGINS'];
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
export default createApp({authenticate,repository:createRepository(pool,process.env.ADMIN_EMAIL),origins:process.env.APP_ORIGINS.split(',')});
