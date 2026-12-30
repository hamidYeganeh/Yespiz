"use client";
import { Form as UiForm, TextArea as UiTextArea } from "@heroui/react";
import {useEffect,useState} from "react";
import {Button} from "@heroui/react/button";
import {api} from "../../auth/actions";

type Thread={context:string;messages:{id:string;sender:string;text:string}[]};

export function CourierChat({reference,de}:{reference:string;de:boolean}){
 const path="account/orders/"+encodeURIComponent(reference)+"/chat";
 const [open,toggle]=useState(false),[thread,set]=useState<Thread>(),[text,edit]=useState("");
 const [pending,wait]=useState(false),[failed,fail]=useState(false),[revision,refresh]=useState(0);
 const [retry,key]=useState("");
 useEffect(()=>{
  if(!open)return;
  let alive=true,timer:number;
  async function load(){
   try{
    const next=await api<Thread>(path);
    if(alive)set(next);
   }catch{if(alive){set(undefined);fail(true)}}
   finally{if(alive)timer=window.setTimeout(load,4000)}
  }
  void load();
  return()=>{alive=false;clearTimeout(timer)};
 },[open,path,revision]);
 return <details onToggle={event=>{toggle(event.currentTarget.open);if(!event.currentTarget.open){set(undefined);fail(false)}}}>
 <summary style={{cursor:"pointer",paddingBlock:12}}>{de?"Nachricht an den Kurier":"Message courier"}</summary>
 {thread&&<><div role="log" style={{maxHeight:225,overflow:"auto",overflowWrap:"anywhere"}}>
 {thread.messages.map(m=><p key={m.id}><b>{m.sender==="customer"?(de?"Du":"You"):(de?"Kurier":"Courier")}</b> · {m.text}</p>)}
 </div>
 <UiForm data-yp-control="" onSubmit={async e=>{
  e.preventDefault();
  if(!text.trim()||pending)return;
  const id=retry||crypto.randomUUID();
  wait(true);fail(false);
  try{
   await api(path,{context:thread.context,text:text.trim()},"POST",id);
   edit("");key("");refresh(v=>v+1);
  }catch{fail(true);key(id)}
  finally{wait(false)}
 }}>
 <UiTextArea data-yp-control="" style={{width:"100%",padding:12,border:"1px solid var(--border)",borderRadius:16}} required disabled={pending} placeholder={de?"Nachricht":"Message"} value={text} maxLength={1000} onChange={e=>{edit(e.target.value);key("");fail(false)}}/>
 <Button type="submit" fullWidth isDisabled={pending||!text.trim()}>{de?"Senden":"Send message"}</Button>
 </UiForm></>}
 {failed&&<p role="alert">{de?"Bitte die Lieferung und Nachrichten prüfen.":"Check the current delivery and conversation before retrying."}</p>}
 </details>
}
