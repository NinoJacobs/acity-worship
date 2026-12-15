// Real staging Postgres, simulated provider. Never uses live PraiseCharts credentials.
import pg from 'pg';import assert from 'node:assert/strict';import {createPraiseCharts} from '../server/praisecharts.js';
if(process.env.NEON_BRANCH!=='backend-setup')throw Error('This test is restricted to backend-setup.');
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL_UNPOOLED,max:2});let userId,pc;
try{
 const {rows}=await pool.query('SELECT id FROM neon_auth."user" WHERE email=$1',['ninojacobs1@gmail.com']);userId=rows[0]?.id;assert.ok(userId);
 assert.equal((await pool.query('SELECT count(*) FROM public.acity_praisecharts_connections WHERE user_id=$1',[userId])).rows[0].count,'0','Do not overwrite an existing connection.');
 pc=createPraiseCharts(pool,{consumerKey:'simulated-consumer',consumerSecret:'simulated-secret',encryptionKey:process.env.PRAISECHARTS_ENCRYPTION_KEY,callbackUrl:'https://example.com/callback',frontendUrl:'http://127.0.0.1:5180/',fetcher:async url=>Response.json(url.endsWith('/oauth/request_token')?{oauth_token:'simulated-request',oauth_token_secret:'simulated-request-secret',oauth_callback_confirmed:true}:url.endsWith('/oauth/access_token')?{oauth_token:'simulated-access',oauth_token_secret:'simulated-access-secret'}:{in_library:{items:[{id:123,title:'Simulated song'}]},other_results:{items:[]}})});
 const binding='a'.repeat(43);await pc.start(userId,{binding});await assert.rejects(()=>pc.complete(userId,{binding:'b'.repeat(43),token:'simulated-request',verifier:'simulated-verifier'}),/another browser or account/);
 await pc.complete(userId,{binding,token:'simulated-request',verifier:'simulated-verifier'});assert.equal((await pc.status(userId)).connected,true);
 const stored=await pool.query('SELECT encrypted_token FROM public.acity_praisecharts_connections WHERE user_id=$1',[userId]);assert.doesNotMatch(stored.rows[0].encrypted_token,/simulated/);
 assert.equal((await pc.search(userId,{q:'Simulated'})).items[0].title,'Simulated song');await assert.rejects(()=>pc.complete(userId,{binding,token:'simulated-request',verifier:'simulated-verifier'}),/expired/);
 await pc.disconnect(userId);assert.equal((await pc.status(userId)).connected,false);
 console.log('Real staging Postgres: encrypted token storage, browser binding, one-time completion, search decryption and disconnect passed with a simulated provider.');
}finally{if(pc&&userId)await pc.disconnect(userId);await pool.end();}
