"use client";
import { Card } from "@heroui/react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { api } from "../auth/actions";
import { shoppingStorage } from "@/lib/app-entry";
import { playUiSound, stopUiSound } from "../ui-sounds";
const keys = [
  "general",
  "sound",
  "vibrate",
  "special",
  "discount",
  "payments",
  "cashback",
  "updates",
  "service",
  "tips",
] as const;
type Settings = Record<(typeof keys)[number], boolean>;
const path = "account/preferences/sounds";
function cacheSound(values: Settings) {
  try {
    shoppingStorage().setItem(
      "yespiz.profile.sounds",
      JSON.stringify({ sound: values.sound }),
    );
  } catch {
    // The account remains authoritative when local storage is unavailable.
  }
}
export function Sounds() {
  const t = useTranslations("Application.settings");
  const de = useLocale().startsWith("de");
  const [values, set] = useState<Settings>();
  const [busy, wait] = useState(true);
  const [failed, fail] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    api<Settings>(path)
      .then((data) => {
        if (active) {
          set(data);
          cacheSound(data);
          fail(false);
        }
      })
      .catch(() => {
        if (active) fail(true);
      })
      .finally(() => {
        if (active) wait(false);
      });
    return () => {
      active = false;
    };
  }, [attempt]);
  async function toggle(key: keyof Settings) {
    if (!values || busy || failed) return;
    wait(true);
    try {
      const saved = await api<Settings>(
        path,
        { ...values, [key]: !values[key] },
        "PUT",
      );
      set(saved);
      cacheSound(saved);
      if (key === "sound") {
        if (saved.sound) playUiSound("select");
        else stopUiSound();
      }
    } catch {
      fail(true);
    } finally {
      wait(false);
    }
  }
  return (
    <Card className="preference-panel" aria-busy={busy}>
      <p className="text-sm">
        {de
          ? "Wichtige Bestellnachrichten bleiben im Postfach sichtbar."
          : "Essential order updates always appear in your inbox."}
      </p>
      {failed && (
        <p role="alert">
          {de
            ? "Einstellungen konnten nicht synchronisiert werden."
            : "Could not sync settings."}{" "}
          <button
            type="button"
            className="underline"
            disabled={busy}
            onClick={() => {
              wait(true);
              retry((n) => n + 1);
            }}
          >
            {de ? "Neu laden" : "Reload settings"}
          </button>
        </p>
      )}
      {!values && busy && (
        <p role="status">
          {de ? "Einstellungen werden geladen…" : "Loading settings…"}
        </p>
      )}
      {values &&
        keys.map((key) => (
          <button
            type="button"
            data-own-sound=""
            className="sound-row justify-between"
            key={key}
            role="switch"
            aria-checked={values[key]}
            disabled={busy || failed}
            onClick={() => void toggle(key)}
          >
            {t(key)}
            <span aria-hidden="true" className="preference-track">
              <i />
            </span>
          </button>
        ))}
    </Card>
  );
}
