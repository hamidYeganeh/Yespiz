const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'../..');
const app=process.argv[2];
if(!['application','yesride'].includes(app)) throw Error();
const src=path.join(root,'apps',app),tmp=path.join(root,'tmp/release1229/signedTest',app),ride=app==='yesride';
fs.mkdirSync(tmp,{recursive:true});
fs.cpSync(path.dirname(require.resolve('typescript/package.json',{paths:[src]})),path.join(tmp,'node_modules/typescript'),{recursive:true});
for(const file of ['android','capacitor.config.ts','package.json','node_modules/@capacitor/android','node_modules/@capacitor/core',...(ride?['node_modules/@capacitor/push-notifications','.next-native']:['scripts/exclude-website-download.mjs','out'])]){
  fs.cpSync(path.join(src,file),path.join(tmp,file),{recursive:true,filter:s=>!['.gradle','build','local.properties','public','google-services.json'].includes(path.basename(s))});
}
if(!fs.existsSync(path.join(tmp,ride?'.next-native':'out','index.html')))throw Error('Missing assets');
execFileSync(process.execPath,[path.join(src,'node_modules/@capacitor/cli/bin/capacitor'),'sync','android'],{cwd:tmp,stdio:'inherit',env:{...process.env,CAPACITOR_TELEMETRY_DISABLED:'1'}});
