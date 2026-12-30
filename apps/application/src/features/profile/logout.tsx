"use client";

import { Button } from "@heroui/react";
import { useTranslations } from "next-intl";
import { rememberAppEntry } from "@/lib/app-entry";

import {api} from "../auth/actions";
import {useState} from "react";

export function Logout({ close }: { close: () => void }) {
  const t = useTranslations("Application.settings");
  const [failed,setFailed] = useState(false);
  async function logout(){
    try { await api("account/auth/sign-out",{}); }
    catch (e) {
      if (!(e instanceof Error && e.message==="401")) { setFailed(true); return; }
    }
    rememberAppEntry("guest");
    localStorage.removeItem("yespiz.profile.account");
    window.dispatchEvent(new Event("storage"));
  }
  return <>
    {failed && <p role="alert">{t("saveError")}</p>}
    <p className="text-sm">{t("logoutPrompt")}</p>
    <footer className="settings-action">
      <Button variant="secondary" onPress={close}>{t("cancel")}</Button>
      <Button variant="danger" onPress={() => void logout()}>{t("logoutYes")}</Button>
    </footer>
  </>;
}
