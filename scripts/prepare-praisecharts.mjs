import {readFile,writeFile,chmod} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
const path='.env.praisecharts';let privateEnv;
try{privateEnv=await readFile(path,'utf8');}catch(e){if(e.code!=='ENOENT')throw e;privateEnv=`# Add PraiseCharts-issued developer credentials here, never a login password.\nPRAISECHARTS_CONSUMER_KEY=\nPRAISECHARTS_CONSUMER_SECRET=\nPRAISECHARTS_ENCRYPTION_KEY=${randomBytes(32).toString('base64')}\n`;await writeFile(path,privateEnv,{mode:0o600});}
await chmod(path,0o600);
const env=await readFile('.env.local','utf8'),values=Object.fromEntries(env.split(/\r?\n/).filter(x=>x.includes('=')).map(x=>{const i=x.indexOf('=');return [x.slice(0,i),x.slice(i+1).replace(/^['"]|['"]$/g,'')];}));
if(!values.NEON_BRANCH_ID||!values.NEON_FUNCTION_HOST_SUFFIX)throw Error('Run neon env pull before preparing PraiseCharts.');
const callback=`https://${values.NEON_BRANCH_ID}-acityapi${values.NEON_FUNCTION_HOST_SUFFIX}/integrations/praisecharts/callback`;
const frontend=values.NEON_BRANCH==='main'?'https://ninojacobs.github.io/acity-worship/':'http://127.0.0.1:5180/';
const cleaned=env.split(/\r?\n/).filter(x=>!/^PRAISECHARTS_/.test(x)).join('\n');await writeFile('.env.local',cleaned.trimEnd()+'\n'+privateEnv.trimEnd()+`\nPRAISECHARTS_CALLBACK_URL=${callback}\nPRAISECHARTS_FRONTEND_URL=${frontend}\n`,{mode:0o600});
console.log('PraiseCharts environment prepared. Credentials and token-encryption key remain in ignored private files.');
