import {readFileSync,writeFileSync,mkdirSync,unlinkSync} from 'node:fs';
import {resolve} from 'node:path';
const root=resolve(import.meta.dirname,'../../apps/backend/browser-test');
const src=readFileSync(root+'/yesride-frames.mjs','utf8');
const name=root+'/test-sensors-'+process.pid+'.mjs';
const code=src.slice(0,src.indexOf("status = 'DELIVERED';\ntry {")).replace("const group = process.argv[2] || 'auth';","const group='sensors';").replace("resolve(process.env.QA_OUT", "resolve(process.env.QA_OUT")
 .replace("'../../yesride/.next-native'","'../../../tmp/release1229/yesride/android/app/src/main/assets/public'");
process.env.QA_OUT=import.meta.dirname+'/sensors';
writeFileSync(name,code+`
try{
 const observed=[];
 page.on('request',r=>{if(r.url().endsWith('/position'))observed.push([r.method(),r.postDataJSON()?.lat])});
 status='ACCEPTED';
 await login();
 await click('Ready to collect');
 const detected=await page.evaluate(()=>typeof BarcodeDetector==='function');
 await page.addInitScript(()=>{});
 if(!detected){
   await nav('Scan kitchen QR');
   await page.getByText('Camera unavailable. Enter the PIN instead.').first().waitFor();
   await snap('fallback');
   console.log('PASS browser without BarcodeDetector displays manual entry');
 }
 await page.getByLabel('Pickup PIN').fill('123456');
 await click('Confirm pickup');
 await wait('Praterstraße 12');
 await click('Share position');
 await page.getByText(/Sharing stopped/).first().waitFor();
 console.log('PASS denied permission, no sample',observed.length);
 assert.equal(observed.length,0);
 await page.context().grantPermissions(['geolocation']);
 const set=(latitude,accuracy)=>page.context().setGeolocation({latitude,longitude:16.36,accuracy});
 await set(48.202,400);
 await click('Share position');await pause(800);
 await page.getByText(/Sharing stopped/).first().waitFor();
 assert.equal(observed.length,0);
 console.log('PASS low accuracy rejected');
 await set(48.203,15);await click('Share position');
 await page.getByText(/Last shared/).first().waitFor();
 await snap('sharing');
 await set(48.205,10);
 await pause(16200);
 assert.deepEqual(observed.slice(0,2),[['PUT',48.203],['PUT',48.205]]);
 await click('Stop sharing');
 await pause(650);assert.equal(observed.at(-1)[0],'DELETE');
 console.log('PASS 2 synthetic positions at interval, DELETE on stop');
 await snap('stopped');
 assert.deepEqual(errors,[]);
}finally{await browser.close();http.close()}
`,{flag:'wx'});
try{await import(new URL('file:///'+name.replaceAll('\\','/')).href)}finally{unlinkSync(name)}
