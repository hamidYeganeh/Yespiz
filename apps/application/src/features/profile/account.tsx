"use client";
import { Form as UiForm, Input as UiInput } from "@heroui/react";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { PhotoCrop } from "../../components/ui/photo-crop";
import { AccountPickers } from "./account-pickers";
import { Button, Input } from "@heroui/react";
import Image from "next/image";
import { Icon } from "@/shared/icons/icon";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { sileo } from "sileo";
import { useRef, useState } from "react";
import { previousAppPath } from "../shared-ui/back-link";
import { initialAccount, useProfileValue } from "./profile-data";
import { shoppingStorage } from "@/lib/app-entry";

import {api, type Challenge, type Account as AccountData, storeProfile} from "../auth/actions";
function useAccount() {
  return useProfileValue("account", initialAccount);
}

function AccountPhoto({ photo, name, small = false }: { photo?: string; name: string; small?: boolean }) {
  const className = small ? "account-photo small" : "account-photo";
  return photo
    ? <Image className={className} width={120} height={120} src={photo} alt="" />
    : <span aria-hidden className={`${className} account-initial`}>{Array.from(name.trim())[0]}</span>;
}

export function AccountSummary() {
  const [account, , ready] = useAccount();
  if (!ready) return <span aria-hidden className="account-photo small" />;
  return <>
    <AccountPhoto photo={account.photo} name={account.name} small />
    <div className="min-w-0 flex-1">
      <strong dir="auto">{account.name}</strong>
      <p className="break-all text-sm">{account.email}</p>
    </div>
  </>;
}

export function Account() {
  const t = useTranslations("Application.settings");
  const router = useRouter();
  const [saved, save, ready] = useAccount();
  const [draft, setDraft] = useState<typeof saved | null>(null);
  const [status, setStatus] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const [source, setSource] = useState<File | null>(null);
  if (!ready) return <LoadingSkeleton layout="account" />;
  const account = draft ?? saved;
  function update(key: keyof typeof saved, value: string) {
    setDraft({ ...account, [key]: value });
    setStatus("");
  }
  const unchanged = !account.name.trim() || JSON.stringify(saved) === JSON.stringify(account);
  return <UiForm data-yp-control="" className="settings-form" onSubmit={async event => {
    event.preventDefault();
    if (unchanged) return;
    try {
      const {name, gender, birth, photo} = account;
      save(await api<typeof saved>("account/profile", {name,gender,birth,photo}, "PUT"));
    } catch {
      setStatus(t("saveError"));
      return;
    }
    try { shoppingStorage().removeItem("yespiz.profile.profile-prompt-at"); } catch { /* Optional reminder. */ }
    setDraft(null);
    if (previousAppPath() === "/") router.back();
    else router.replace("/", { transitionTypes: ["nav-back"] });
    sileo.success({ title: t("accountUpdated"), duration: 3400 });
  }}>
    <div className="photo-editor"><AccountPhoto photo={account.photo} name={account.name} />
      <Button className="photo-button" isIconOnly size="lg" aria-label={t("photo")} onPress={() => file.current?.click()}><Icon name="camera-1" /></Button>
      <UiInput data-yp-control="" hidden ref={file} type="file" accept="image/*" onChange={async event => {
        const selected = event.target.files?.[0];
        if (!selected) return;
        setSource(selected); event.target.value = "";
      }} />
    </div>
    {source && <PhotoCrop source={source} close={()=>setSource(null)} apply={photo=>update("photo",photo)}/>}
    <label>{t("name")}<Input required maxLength={100} value={account.name} onChange={e => update("name", e.target.value)} /></label>
    <AccountPickers birth={account.birth} gender={account.gender} update={update} />
    <label>{t("email")}<Input type="email" readOnly value={account.email} onChange={e => update("email", e.target.value)} /></label>
    <PhoneLink initial={(saved as AccountData).phone || ""}/>
    <p role="status">{status}</p>
    <footer className="settings-action"><Button type="submit" isDisabled={unchanged}>{t("update")}</Button></footer>
  </UiForm>;
}

function PhoneLink({initial}:{initial:string}){
 const de=useLocale().startsWith("de");
 const [phone,setPhone]=useState(initial);
 const [challenge,setChallenge]=useState("");
 const [code,setCode]=useState("");
 const [busy,setBusy]=useState(false);
 const [status,setStatus]=useState("");
 async function send(confirm:boolean){
   setBusy(true);setStatus("");
   const path="account/phone/otp";
   try{
     if(!confirm){
       const data=await api<Challenge>(path,{phone});
       setChallenge(data.challengeId);setCode("");
     }else{
       await api(path+"/confirm",{phone,otp:code,challengeId:challenge});
       storeProfile(await api<AccountData>("account/profile"));
       setChallenge("");setStatus(de?"Nummer bestätigt":"Number verified");
     }
   }catch(e){
     setStatus(e instanceof Error&&e.message==="409"?(de?"Nummer bereits verknüpft":"Number already linked"):(de?"Bitte erneut versuchen":"Please try again"));
   }finally{setBusy(false)}
 }
 return <div>
 <label>{de?"Mobilnummer für YesRide":"Mobile number for YesRide"}<Input type="tel" value={phone} placeholder="+43…" onChange={e=>{setPhone(e.target.value.replace(/[\s()-]/g,""));setChallenge("");setStatus("")}}/></label>
 {challenge&&<label>SMS<Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={e=>setCode(e.target.value.replace(/\D/g,""))}/></label>}
 <Button type="button" variant="secondary" isDisabled={busy||!/^\+[1-9]\d{6,14}$/.test(phone)} onPress={()=>void send(false)}>{de?"SMS senden":"Send SMS"}</Button>
 {challenge&&<Button type="button" isDisabled={busy||code.length!==6} onPress={()=>void send(true)}>{de?"Bestätigen":"Verify number"}</Button>}
 <p role="status">{status}</p>
 </div>
}
