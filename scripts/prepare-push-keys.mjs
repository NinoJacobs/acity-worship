import * as webpush from 'web-push';
import {readFile,writeFile} from 'node:fs/promises';
let keys;try{keys=await readFile('.env.push-keys','utf8');}catch(e){if(e.code!=='ENOENT')throw e;const pair=webpush.generateVAPIDKeys();keys=`VAPID_PUBLIC_KEY=${pair.publicKey}\nVAPID_PRIVATE_KEY=${pair.privateKey}\n`;await writeFile('.env.push-keys',keys,{mode:0o600});}
const env=await readFile('.env.local','utf8');const cleaned=env.split(/\r?\n/).filter(line=>!/^VAPID_(PUBLIC|PRIVATE)_KEY=/.test(line)).join('\n');await writeFile('.env.local',cleaned.trimEnd()+'\n'+keys,{mode:0o600});console.log('Web Push keys prepared in ignored local environment files. No key values printed.');
