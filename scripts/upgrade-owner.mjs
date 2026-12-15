// Upgrade only the configured, verified owner's existing Acity profile.
// Never changes a password, email verification state or another member's access.
import pg from 'pg';
import {readFile} from 'node:fs/promises';
import {ensureUser} from '../server/domain.js';
const context=JSON.parse(await readFile(new URL('../.neon',import.meta.url),'utf8'));
if(context.branch!==process.env.NEON_BRANCH)throw Error('Run neon env pull for the current branch first.');
const ownerEmail='ninojacobs1@gmail.com';
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL_UNPOOLED,max:1});
try{
 await pool.query('BEGIN');
 const {rows}=await pool.query('SELECT id, name, email FROM neon_auth."user" WHERE lower(email)=lower($1) AND "emailVerified"=true AND NOT coalesce(banned,false)',[ownerEmail]);
 if(!rows.length){await pool.query('COMMIT');console.log('No verified owner account yet. Super-admin access will be assigned automatically after owner signup and verification.');}
 else{
  const {rows:workspaces}=await pool.query("SELECT data FROM public.acity_workspace WHERE id='acity' FOR UPDATE");
  const data=workspaces[0].data;const {changed,user}=ensureUser(data,rows[0],ownerEmail);
  if(changed)await pool.query("UPDATE public.acity_workspace SET data=$1,revision=revision+1,updated_at=now() WHERE id='acity'",[JSON.stringify(data)]);
  await pool.query('COMMIT');console.log(`Verified owner has ${user.permission} access on ${process.env.NEON_BRANCH}.`);
 }
}catch(e){await pool.query('ROLLBACK');throw e;}finally{await pool.end();}
