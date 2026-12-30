import {spawn} from 'node:child_process';
import {once} from 'node:events';
import fs from 'node:fs';
import {chromium} from '../../backend/browser-test/node_modules/playwright-core/index.mjs';
const browser=await chromium.launch({channel:'chrome',headless:true});
try {
 const page=await browser.newPage();
 const enc=spawn(process.env.FFMPEG||'ffmpeg',['-y','-loglevel','error','-f','image2pipe','-framerate','30','-i','-','-an','-vcodec','libx264','-preset','veryfast','-crf','16','-pix_fmt','yuv420p','-movflags','+faststart','public/launch.mp4'],{stdio:['pipe','ignore','inherit'],windowsHide:true});
 const exit=once(enc,'close');
 await page.exposeFunction('save',async str=>{if(!enc.stdin.write(Buffer.from(str,'base64')))await once(enc.stdin,'drain')});
 await page.evaluate(async src=>{
 const img=new Image();img.src=src;await img.decode();
 const canvas=document.createElement('canvas');
 canvas.width=1080;canvas.height=1920;
 const c=canvas.getContext('2d',{alpha:false});
 const clamp=x=>Math.min(1,Math.max(0,x));
 function animate(time){
   const f=clamp((time-.85)/.72),t=f*f*(3-2*f);
   c.fillStyle='#101011';c.fillRect(0,0,1080,1920);
   c.save();c.scale(1,.33+.67*t);
   const grad=c.createRadialGradient(603,0,0,603,0,1130);
   for(const [x,color] of [[0,'#c7fa38'],[.22,'#76ad28'],[.48,'#346222'],[.72,'#1c341c'],[1,'#101011']])grad.addColorStop(x,color);
   c.globalAlpha=.14+.86*t;c.fillStyle=grad;c.fillRect(0,0,1080,1920);c.restore();
   const scale=1.12-.19*t;
   c.save();c.translate(540,950-92*t);c.scale(scale,scale);c.translate(-277-126*t,-82);
   const w=280+248*t;
   c.save();c.beginPath();c.rect(-5,0,w,176);c.clip();c.drawImage(img,0,0,528,176);c.restore();
   c.translate(288+255*t,0);
   c.strokeStyle='#cef22d';c.lineJoin='round';c.lineCap='round';c.lineWidth=28;
   const letters=[
    'M26 61 L8 117 Q32 54 68 60',
    'M102 57 L85 108 Q82 122 104 111 M111 24 L111.3 23',
    'M202 17 L169 116 M183 66 C145 32 102 121 141 116 Q158 115 178 87',
    'M208 95 C288 85 263 37 232 58 C192 84 198 139 267 103'
   ];
   for(let i=0;i<letters.length;i++){
    const u=clamp((time-.02-i*.091)/.22);
    c.globalAlpha=u;c.save();c.translate(0,12*(1-u));c.stroke(new Path2D(letters[i]));c.restore();
   }
   c.restore();
 }
 for(let n=0;n<66;n++){animate(n/30);await window.save(canvas.toDataURL('image/png').split(',')[1])}
 },'data:image/png;base64,'+fs.readFileSync('../application/public/brand/yespiz-wordmark.png').toString('base64'));
 enc.stdin.end();if((await exit)[0])throw Error('Video encoding failed');
} finally {await browser.close()}
