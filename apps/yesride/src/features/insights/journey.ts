import {useCallback,useEffect,useRef} from "react";
import {api} from "../../shared/api";
import type {Page} from "../../shared/data";

const actions:Record<string,string>={routes:"batch",payouts:"payout",deposits:"deposit",tickets:"ticket",reviews:"review",chat:"message",support:"message"};
const stages:Record<string,string>={OFFERED:"Offer",ACCEPTED:"Pickup",PICKED_UP:"Delivery",EXCEPTION:"Paused",RETURNING:"Return"};
export function useJourney(token:string,accountId:string,page:Page,status?:string){
 const route=page==="Home"&&status?stages[status]??page:page;
 const session=useRef(""),seq=useRef(0);
 const log=useCallback((path:string,elapsedMs?:number)=>{
  try {
  if(localStorage.getItem("ride-usage:"+accountId)!=="yes")return;
  const key=path.split("/").pop()??"";
  const action=actions[key]??key;
  if(!/^(view|load|error|request-error|accept|batch|decline|pickup|deliver|return|fail|release|safety|profile|ticket|review|payout|deposit|handover|check-in|check-out|alert|message)$/.test(action))return;
  session.current ||= crypto.randomUUID();
  void api("journey",{session:session.current,seq:++seq.current,page:route,action,elapsedMs},token).catch(()=>undefined);
  } catch { /* Optional reporting must not change the result of a trip command. */ }
 },[token,route,accountId]);
 const loaded=useRef(false);
 useEffect(()=>{
   const fault=()=>log("error")
   function measure(){
    const nav=performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming|undefined;
    if(nav?.loadEventStart && !loaded.current && localStorage.getItem("ride-usage:"+accountId)==="yes"){
      loaded.current=true;
      log("load", Math.round(nav.loadEventStart))
    }
   }
   measure()
   window.addEventListener("load",measure);
   window.addEventListener("error",fault);
   window.addEventListener("unhandledrejection",fault);
   return ()=>{window.removeEventListener("load",measure);window.removeEventListener("error",fault);window.removeEventListener("unhandledrejection",fault)}
 },[accountId,log]);
 useEffect(()=>{const timer=setTimeout(()=>log("view"),180);return ()=>clearTimeout(timer)},[log]);
 return log;
}
