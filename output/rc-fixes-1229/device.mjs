// Serve only local disposable fixtures. No external provider requests.
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
const req=createRequire(resolve(import.meta.dirname,'../../apps/frontend/package.json'));
const {chromium}=createRequire(resolve(import.meta.dirname,'../../apps/backend/browser-test/package.json'))('playwright-core');
const qr='yesride:pickup:'+randomBytes(24).toString('base64url');
const svg=req('react-dom/server').renderToStaticMarkup(req('react').createElement(req('qrcode.react').QRCodeSVG,{value:qr,level:'M',marginSize:5,size:720}));
const browser=await chromium.launch({channel:'chrome'});
try {
  const page=await browser.newPage({viewport:{width:800,height:800}});
  await page.setContent(svg);
  await page.locator('svg').screenshot({path:resolve(import.meta.dirname,'qr.png')});
} finally {await browser.close()}
process.chdir(resolve(import.meta.dirname,'../../apps/backend'));
const src=readFileSync('test/catalog.e2e-spec.ts','utf8');
const frames=readFileSync('browser-test/yesride-frames.mjs','utf8');
const name='test/usb-'+process.pid+'.e2e-spec.ts';
const stub=frames.slice(frames.indexOf("let status = 'OFFERED'"),frames.indexOf("const phone = page.locator"))
.replace("let status = 'OFFERED'","let status = 'ACCEPTED'");
const spec=src.slice(0,src.indexOf("      const runner = resolve("))+`
      await app.listen(0,'127.0.0.1');
      const port = app.getHttpServer().address().port;
      const proxy=express();
      const pause=ms=>new Promise(r=>setTimeout(r,ms));
      const page={route:async (_,fn)=>proxy.use('/api/v1/courier',express.json(),async(req,res)=>{
        const record=(event)=>fs.appendFileSync('../../output/rc-fixes-1229/actions.log',new Date().toISOString()+' '+event+'\\n');
        if(req.path.endsWith('/position')){
          if(req.method==='PUT'){
            const {lat,lng,accuracy,observedAt}=req.body;
            const age=Date.now()-Date.parse(observedAt);
            if(!Number.isFinite(lat)||!Number.isFinite(lng)||!Number.isFinite(accuracy)||accuracy<0||accuracy>200||!(age>=-3000&&age<=30000)){
              record('invalid sample, discarded');return res.sendStatus(409);
            }
          }
          record('position '+req.method);
        }
        if(req.path.endsWith('/pickup')){
          if(req.body?.qr && req.body.qr!==${JSON.stringify(qr)}){record('QR rejected');return res.sendStatus(403)}
          record(req.body?.qr?'matched QR':'PIN');
        }
        await fn({request:()=>({url:()=>req.originalUrl,method:()=>req.method,postDataJSON:()=>req.body}),fulfill:({json,status})=>res.status(status||200).json(json),abort:()=>res.status(503).end()});
      })};
      ${stub}
      proxy.use('/api/v1',express.json(),async(req,res)=>{
        if(!['GET','OPTIONS'].includes(req.method)) return res.sendStatus(405);
        const result=await fetch('http://127.0.0.1:'+port+req.originalUrl,{method:req.method,headers:{origin:'https://localhost'}});
        res.set('Access-Control-Allow-Origin','https://localhost').set('Access-Control-Allow-Headers','Content-Type,X-Yespiz-Session').set('Access-Control-Allow-Credentials','true');
        res.status(result.status).set('Content-Type','application/json').send(await result.text());
      });
      const server=proxy.listen(37031,'127.0.0.1');
      const fs=await import('node:fs');
      try{
        await new Promise((ok,fail)=>server.once('listening',ok).once('error',fail));
        const results=[];
        for(const path of ['health/ready','courier/profile','courier/trips','resources/locations/cities?summary=true','menu/items?cityId='+first]){
          const response=await fetch('http://127.0.0.1:37031/api/v1/'+path);
          expect(response.status).toBe(200);
          results.push([path.split('?')[0],response.status]);
        }
        fs.writeFileSync('../../output/rc-fixes-1229/usb-ready.json',JSON.stringify(results));
        for(let n=0;n<1500 && !fs.existsSync('../../output/rc-fixes-1229/usb-finish');n++)await pause(1000);
      }finally{server.close()}
    }
  }finally{vi.unstubAllEnvs();await app.close();await db.close()}
},1600000);`;
writeFileSync(name,spec,{flag:'wx'});
try {
  const result=spawnSync(process.execPath,[resolve('node_modules/vitest/vitest.mjs'),'run','--config','vitest.config.e2e.ts',name],{stdio:'inherit',env:{...process.env,YESPIZ_BROWSER_TEST:'1',WEB_ORIGINS:'https://localhost'}});
  process.exitCode=result.status??1;
} finally { unlinkSync(name) }

