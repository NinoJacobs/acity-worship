import pg from 'pg';
import {createPraiseCharts} from '../server/praisecharts.js';
import {createServiceCharts} from '../server/service-charts.js';
import {praiseChartsCredentials} from './praisecharts-keychain.mjs';
if(process.env.NEON_BRANCH!=='main')throw Error('Existing church imports are prepared only on main.');
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL_UNPOOLED,max:3});
try{const c=praiseChartsCredentials(),pc=createPraiseCharts(pool,{consumerKey:c.PRAISECHARTS_CONSUMER_KEY,consumerSecret:c.PRAISECHARTS_CONSUMER_SECRET,encryptionKey:process.env.PRAISECHARTS_ENCRYPTION_KEY,callbackUrl:process.env.PRAISECHARTS_CALLBACK_URL,frontendUrl:process.env.PRAISECHARTS_FRONTEND_URL});const charts=createServiceCharts(pool,pc,'ninojacobs1@gmail.com');await charts.queue(true);await charts.drain();const result=await pool.query('SELECT status,count(*) FROM public.acity_service_chart_imports GROUP BY status');console.log(JSON.stringify({serviceChartImports:result.rows}));}finally{await pool.end();}
