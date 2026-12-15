// Public signed-out smoke check. Does not create production accounts or send email.
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');
const base=process.env.BASE_URL||'http://127.0.0.1:5180';
(async()=>{const browser=await chromium.launch();try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base);await page.getByRole('button',{name:'Sign in with email',exact:true}).waitFor();
 assert.equal(await page.getByRole('button',{name:/Switch.*user/i}).count(),0);
 assert.equal(await page.locator('#google-signin').isDisabled(),true);
 await page.getByRole('button',{name:'Create an account',exact:true}).click();await page.getByLabel('Full name',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Already have an account? Sign in',exact:true}).click();
 await page.getByRole('button',{name:'Forgot password?',exact:true}).click();await page.getByRole('button',{name:'Send reset code'}).waitFor();
 await page.getByRole('button',{name:'Back to sign in',exact:true}).click();
 for(const width of [1440,768,390,360]){await page.setViewportSize({width,height:900});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`layout overflow at ${width}`);}
 assert.deepEqual(errors,[]);console.log('Public email sign-in, account creation/reset screens, disabled Google gate, no demo switch and responsive layouts passed.');
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exit(1)});
