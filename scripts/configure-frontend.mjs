import {writeFile} from 'node:fs/promises';
for(const key of ['NEON_BRANCH_ID','NEON_FUNCTION_HOST_SUFFIX','NEON_AUTH_BASE_URL'])if(!process.env[key])throw Error(`Missing ${key}; run neon deploy and neon env pull first.`);
const config={apiUrl:`https://${process.env.NEON_BRANCH_ID}-acityapi${process.env.NEON_FUNCTION_HOST_SUFFIX}`,authUrl:process.env.NEON_AUTH_BASE_URL,googleEnabled:process.env.ACITY_GOOGLE_ENABLED==='true'};
await writeFile('dist/config.js','// Public service addresses only. Never add credentials here.\nexport default '+JSON.stringify(config,null,2)+';\n');
console.log(`Frontend configured for Neon branch ${process.env.NEON_BRANCH}. Google sign-in: ${config.googleEnabled?'enabled':'disabled'}.`);
