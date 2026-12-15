import {praiseChartsCredentials} from './praisecharts-keychain.mjs';
import {oauthHeaders} from '../server/praisecharts.js';
const values=praiseChartsCredentials('main'),url='https://www.praisecharts.com/api/oauth/request_token';
const callback=process.env.PRAISECHARTS_CALLBACK_URL;
if(!callback)throw Error('Load the production public callback configuration first.');
const response=await fetch(url,{method:'POST',headers:{...oauthHeaders({consumerKey:values.PRAISECHARTS_CONSUMER_KEY,consumerSecret:values.PRAISECHARTS_CONSUMER_SECRET,url,method:'POST',extra:{oauth_callback:callback}}),Accept:'application/json'},redirect:'manual',signal:AbortSignal.timeout(15000)});
let body;const raw=await response.text();try{body=JSON.parse(raw);}catch{body=Object.fromEntries(new URLSearchParams(raw));}
const confirmed=response.ok&&[true,'true'].includes(body.oauth_callback_confirmed)&&Boolean(body.oauth_token&&body.oauth_token_secret);
console.log(JSON.stringify({provider:'PraiseCharts',httpStatus:response.status,callbackConfirmed:confirmed}));
if(!confirmed)process.exitCode=1;
