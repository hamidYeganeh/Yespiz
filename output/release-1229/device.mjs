// Serve only local disposable fixtures. No external provider requests.
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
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
        if(req.path.endsWith('/position')) console.log('Location request',req.method);
        await fn({request:()=>({url:()=>req.originalUrl,method:()=>req.method,postDataJSON:()=>req.body}),fulfill:({json,status})=>res.status(status||200).json(json),abort:()=>res.status(503).end()});
      })};
      ${stub}
      proxy.use('/api/v1',express.json(),async(req,res)=>{
        if(!['GET','OPTIONS'].includes(req.method)) return res.sendStatus(405);
        const result=await fetch('http://127.0.0.1:'+port+req.originalUrl,{method:req.method,headers:{origin:'https://localhost'}});
        res.set('Access-Control-Allow-Origin','https://localhost').set('Access-Control-Allow-Headers','Content-Type,X-Yespiz-Session').set('Access-Control-Allow-Credentials','true');
        res.status(result.status).set('Content-Type','application/json').send(await result.text());
      });
      const server=proxy.listen(7030,'127.0.0.1');
      const fs=await import('node:fs');
      try{
        await new Promise((ok,fail)=>server.once('listening',ok).once('error',fail));
        const results=[];
        for(const path of ['health/ready','courier/profile','courier/trips','resources/locations/cities?summary=true','menu/items?cityId='+first]){
          const response=await fetch('http://127.0.0.1:7030/api/v1/'+path);
          expect(response.status).toBe(200);
          results.push([path.split('?')[0],response.status]);
        }
        fs.writeFileSync('../../output/release-1229/usb-ready.json',JSON.stringify(results));
        for(let n=0;n<900 && !fs.existsSync('../../output/release-1229/usb-finish');n++)await pause(1000);
      }finally{server.close()}
    }
  }finally{vi.unstubAllEnvs();await app.close();await db.close()}
},980000);`;
writeFileSync(name,spec,{flag:'wx'});
try {
  const result=spawnSync(process.execPath,[resolve('node_modules/vitest/vitest.mjs'),'run','--config','vitest.config.e2e.ts',name],{stdio:'inherit',env:{...process.env,YESPIZ_BROWSER_TEST:'1',WEB_ORIGINS:'https://localhost'}});
  process.exitCode=result.status??1;
} finally { unlinkSync(name) }
