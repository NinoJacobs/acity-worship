import {build} from 'esbuild';
await build({stdin:{contents:"export {createAuthClient} from '@neon/auth';",resolveDir:process.cwd(),sourcefile:'auth-entry.js'},outfile:'dist/auth-sdk.js',bundle:true,minify:true,format:'esm',platform:'browser',target:['es2022'],legalComments:'none'});
console.log('Browser authentication SDK built.');
