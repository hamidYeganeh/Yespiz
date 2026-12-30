"use client";
import {useEffect,useRef,useState} from "react";
import Link from "next/link";
import {Button} from "@heroui/react";
import {loadStripe} from "@stripe/stripe-js";
import {useLocale} from "next-intl";
import {api} from "../../../features/auth/actions";
import {orderHref} from "../../../features/orders/order-href";
import {finishCheckout} from "../../../features/payment/cart";
import {openIntent} from "../../../features/payment/stripe/intent";

export default function StripeCheckout(){
 const de=useLocale().startsWith("de");
 const mount=useRef<HTMLDivElement>(null);
 const [message,set]=useState("");
 const [ready,enable]=useState(false);
 const [title,label]=useState("");
 const submit=useRef<()=>Promise<void>>(undefined);
 useEffect(()=>{
   const params=new URLSearchParams(location.search);
   const ref=params.get("ref");
   const key=process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
   if(!ref||!key){const id=setTimeout(()=>set(de?"Zahlung nicht verfügbar":"Payment unavailable"),0);return ()=>clearTimeout(id);}
   const path="orders/"+encodeURIComponent(ref);
   const returning=params.has("return");
   const target=location.origin+"/payment/stripe/?ref="+encodeURIComponent(ref)+"&return=1";
   if(returning)history.replaceState(history.state,"",target);
   let active=true,timer:number,dispose:(()=>void)|undefined;
   const fail=()=>{if(active)set(de?"Zahlungsstatus unklar. Bitte prüfe deine Bestellungen.":"Could not verify payment. Check your orders before retrying.")};
   function complete(){
     finishCheckout(ref!);
     location.replace(orderHref(ref!));
   }
   async function poll(n=0){
     if(!active)return;
     enable(false);
     set(de?"Zahlung wird geprüft…":"Checking payment…");
     try{
       const result=await api<{status:string}>(path+"/payments");
       if(!active)return;
       if(result.status==="paid"){
         return complete();
       }
       if(result.status==="failed"||n>=20){fail();return;}
     }catch{if(n>=20){fail();return;}}
     if(active)timer=window.setTimeout(()=>void poll(n+1),2000);
   }
   async function open(){
    if(returning)return poll();
    const data=await openIntent(path,api);
    if(!active)return;
    if(!data)return complete();
    const stripe=await loadStripe(key!);
    if(!stripe||!mount.current||!active)return fail();
    label(data.method);
    const elements=stripe.elements({clientSecret:data.clientSecret,customerSessionClientSecret:data.customerSessionClientSecret,locale:de?"de":"en"});
    const apple=data.method==="Apple Pay",google=data.method==="Google Pay";
    let paying=false;
    async function confirm(){
      if(paying||!stripe)return;
      paying=true;enable(false);set("");
      try{
       const preflight=await elements.submit();
       if(preflight.error)throw preflight.error;
       const result=await stripe.confirmPayment({elements,confirmParams:{return_url:target},redirect:"if_required"});
       if(result.error)throw result.error;
       if(!active)return;
       history.replaceState(history.state,"",target);
       await poll();
      }catch(e){
       if(!active)return;
       paying=false;enable(!apple&&!google);
       set((e as Error).message||(de?"Zahlung fehlgeschlagen":"Payment failed"));
      }
    }
    submit.current=confirm;
    if(apple||google){
      const el=elements.create("expressCheckout",{paymentMethods:{applePay:apple?"auto":"never",googlePay:google?"auto":"never",link:"never",paypal:"never",amazonPay:"never",klarna:"never"}});
      el.on("confirm",()=>void confirm());
      el.on("ready",e=>{if(!e.availablePaymentMethods?.[apple?"applePay":"googlePay"])set(de?"Wallet auf diesem Gerät nicht verfügbar.":"Wallet unavailable on this device.")});
      el.mount(mount.current);dispose=()=>el.destroy();
    }else{
      const el=elements.create("payment",{wallets:{applePay:"never",googlePay:"never"}});
      el.on("ready",()=>enable(true));
      el.mount(mount.current);dispose=()=>el.destroy();
    }
   }
   void open().catch(fail);
   return ()=>{active=false;clearTimeout(timer);dispose?.();};
 },[de]);
 return <main className="mx-auto max-w-md space-y-5 p-6">
  <h1 className="text-xl font-semibold">Yespiz · {title||"Stripe"}</h1>
  <div ref={mount}/>
  <p role="status">{message}</p>
  {ready&&<Button className="w-full" onPress={()=>void submit.current?.()}>{de?"Jetzt bezahlen":"Pay now"}</Button>}
  <Link className="underline" href="/orders/">{de?"Meine Bestellungen":"My orders"}</Link>
 </main>;
}
