const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'../..');
for(const app of ['application']){
 const src=path.join(root,'apps',app),tmp=path.join(root,'tmp/release1229',app),isRide=app==='yesride';
 fs.mkdirSync(tmp,{recursive:true});
 fs.cpSync(path.dirname(require.resolve('typescript/package.json',{paths:[src]})),path.join(tmp,'node_modules/typescript'),{recursive:true});
 const cp=(from,to=from)=>fs.cpSync(path.join(src,from),path.join(tmp,to),{recursive:true,filter:s=>!['.gradle','build','node_modules/.cache','local.properties','public','google-services.json'].includes(path.basename(s))});
 for(const file of ['android','capacitor.config.ts','package.json','node_modules/@capacitor/android','node_modules/@capacitor/core',...(isRide?['node_modules/@capacitor/push-notifications','.next-native']:[])])cp(file);
 const modify=(file,update)=>{const dest=path.join(tmp,file);fs.writeFileSync(dest,update(fs.readFileSync(dest,'utf8')))};
 const id=isRide?'com.yespiz.yesride':'com.yespiz.application.demo';
 modify('android/app/build.gradle',s=>s.replace('applicationId "'+id+'"','applicationId "'+id+'.qa1229"'));
 modify('android/app/src/main/res/values/strings.xml',s=>s.replaceAll(id,id+'.qa1229').replaceAll(isRide?'YesRide':'Yespiz Demo',isRide?'YesRide QA':'Yespiz QA'));
 if(!isRide) modify('android/app/src/main/AndroidManifest.xml',s=>s.replace('<application','<application android:networkSecurityConfig="@xml/qa_network"'));
 if(!isRide)cp('scripts/exclude-website-download.mjs');
 if(!isRide)fs.writeFileSync(path.join(tmp,'android/app/src/main/res/xml/qa_network.xml'),'<network-security-config><domain-config cleartextTrafficPermitted="true"><domain>localhost</domain></domain-config></network-security-config>');
 modify('capacitor.config.ts',s=>s.replace(id,id+'.qa1229').replace('loggingBehavior:', 'android:{allowMixedContent:true},loggingBehavior:'));
 if(!fs.existsSync(path.join(tmp,isRide?'.next-native':'out','index.html')))throw Error('Waiting for '+app);
 execFileSync(process.execPath,[path.join(src,'node_modules/@capacitor/cli/bin/capacitor'),'sync','android'],{cwd:tmp,stdio:'inherit',env:{...process.env,CAPACITOR_TELEMETRY_DISABLED:'1'}});
 console.log('READY '+app);
}

