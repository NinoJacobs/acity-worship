import pg from 'pg';
import {randomBytes} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
if(process.env.NEON_BRANCH!=='backend-setup')throw Error('Test accounts may only be created on backend-setup.');
const base=process.env.NEON_AUTH_BASE_URL,api=`https://${process.env.NEON_BRANCH_ID}-acityapi${process.env.NEON_FUNCTION_HOST_SUFFIX}`;
const accounts=[{key:'admin',email:'ninojacobs1@gmail.com',name:'Acity Test Admin'},{key:'member',email:'acity-member@example.test',name:'Acity Test Member'},{key:'outsider',email:'acity-new@example.test',name:'Acity Test New Member'}];
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL_UNPOOLED,max:1});
try{
 const saved={api,auth:base};
 for(const a of accounts){const password=randomBytes(24).toString('base64url');const r=await fetch(base+'/sign-up/email',{method:'POST',headers:{'Content-Type':'application/json',Origin:'https://ninojacobs.github.io'},body:JSON.stringify({email:a.email,name:a.name,password})});const data=await r.json();if(!r.ok)throw Error(`Staging signup failed: ${data.message||r.status}`);
 await pool.query('UPDATE neon_auth."user" SET "emailVerified"=true WHERE email=$1',[a.email]);saved[a.key]={email:a.email,password};}
 await writeFile('.env.staging-test',JSON.stringify(saved),{mode:0o600});console.log('Three staging-only test accounts are ready. Credentials kept in an ignored local file.');
}finally{await pool.end();}
