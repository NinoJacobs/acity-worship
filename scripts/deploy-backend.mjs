import {readFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {praiseChartsCredentials} from './praisecharts-keychain.mjs';
const context=JSON.parse(await readFile(new URL('../.neon',import.meta.url),'utf8'));
if(context.branch!==process.env.NEON_BRANCH)throw Error('Run neon env pull for the checked-out branch first.');
const env={...process.env};
if(context.branch==='main')Object.assign(env,praiseChartsCredentials('main'));
else{delete env.PRAISECHARTS_CONSUMER_KEY;delete env.PRAISECHARTS_CONSUMER_SECRET;}
// Provider credentials enter only the child process environment. No secret values
// are passed in argv, written into .env, or printed by this wrapper.
const result=spawnSync('neon',['deploy','--env','.env.local'],{env,stdio:'inherit'});
if(result.error)throw Error('Could not start the backend deployment.');process.exit(result.status??1);
