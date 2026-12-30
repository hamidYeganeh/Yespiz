"use client";
import { Button as UiButton } from "@heroui/react";
import { useEffect, useRef, useState } from "react";
import { api } from "./actions";
import { AppleIcon } from "./provider-icons";

type Options = {nonce?:string;providers:{google?:string;apple?:string}};
type Result = {provider:"google"|"apple";idToken:string};
type IdentityWindow = Window & {
  google?:{accounts:{id:{initialize(options:object):void;renderButton(el:HTMLElement,options:object):void}}};
  AppleID?:{auth:{init(options:object):void;signIn():Promise<{authorization:{id_token:string;state:string}}>}};
};
const scripts=new Map<string,Promise<void>>();
function load(src:string){
 if(!scripts.has(src))scripts.set(src,new Promise<void>((ok,fail)=>{
  const script=document.createElement("script");script.async=true;script.src=src;
  script.onload=()=>ok();script.onerror=()=>{scripts.delete(src);fail()};document.head.appendChild(script);
 }));
 return scripts.get(src)!;
}
export function Social({onToken,de}:{onToken:(value:Result)=>void;de:boolean}){
 const google=useRef<HTMLDivElement>(null);
 const callback=useRef(onToken);
 const [apple,setApple]=useState(false),[error,setError]=useState(false);
 const state=useRef("");
 useEffect(()=>{callback.current=onToken},[onToken]);
 useEffect(()=>{
  let live=true;
  const win=window as IdentityWindow;
  const fail=()=>{if(live)setError(true)};
  void api<Options>("account/auth/providers").then(({providers,nonce})=>{
   if(!live||!nonce)return;
   if(providers.google)void load("https://accounts.google.com/gsi/client").then(()=>{
    if(!live||!google.current)return;
    const sdk=win.google!.accounts.id;
    sdk.initialize({client_id:providers.google,nonce,callback:({credential}:{credential:string})=>{if(live)callback.current({provider:"google",idToken:credential})}});
    sdk.renderButton(google.current,{theme:"outline",size:"large",shape:"pill",text:"continue_with"});
   }).catch(fail);
   if(providers.apple)void load("https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js").then(()=>{
    if(!live)return;
    state.current=crypto.randomUUID();
    win.AppleID!.auth.init({clientId:providers.apple,scope:"name email",redirectURI:location.origin+"/auth/",nonce,state:state.current,usePopup:true});
    setApple(true);
   }).catch(fail);
  }).catch(()=>{});
  return ()=>{live=false};
 },[]);
 return <>
  <div ref={google} className="flex justify-center empty:hidden"/>
  {apple&&<UiButton data-yp-control="" type="button" className="flex w-full items-center justify-center gap-2 rounded-full bg-black p-3 text-white" onPress={async()=>{
   try{
    const {authorization}=await (window as IdentityWindow).AppleID!.auth.signIn();
    if(authorization.state!==state.current)throw Error();
    onToken({provider:"apple",idToken:authorization.id_token});
   }catch{setError(true)}
  }}><AppleIcon/>{de?"Mit Apple fortfahren":"Continue with Apple"}</UiButton>}
  {error&&<p role="alert">{de?"Bitte mit E-Mail fortfahren.":"Please continue with email."}</p>}
 </>;
}
