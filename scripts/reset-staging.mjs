import pg from 'pg';
if(process.env.NEON_BRANCH!=='backend-setup')throw Error('Reset is restricted to the backend-setup test branch.');
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL_UNPOOLED,max:1});
try{await pool.query(`UPDATE public.acity_workspace SET revision=revision+1,data='{"version":2,"users":[],"services":[],"activity":[]}' WHERE id='acity'`);console.log('Staging workspace reset; auth test accounts retained.');}finally{await pool.end();}
