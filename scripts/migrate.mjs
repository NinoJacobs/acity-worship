import pg from 'pg';
import {readFile} from 'node:fs/promises';
const context=JSON.parse(await readFile(new URL('../.neon',import.meta.url),'utf8'));
if(context.branch!==process.env.NEON_BRANCH)throw Error('The database environment does not match the checked-out Neon branch. Run neon env pull before migrating.');
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL_UNPOOLED,max:1});
try{await pool.query(await readFile(new URL('../server/schema.sql',import.meta.url),'utf8'));console.log('Acity database schema is ready.');}finally{await pool.end();}
