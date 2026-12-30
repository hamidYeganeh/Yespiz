"use client";
import { Input as UiInput, Button as UiButton, Link as UiLink } from "@heroui/react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { VoiceNote } from "../../../../features/shared-ui/voice-note";
import { Button, Card, Input } from "@heroui/react";
import { Icon } from "@/shared/icons/icon";
import { useLocale, useTranslations } from "next-intl";
import { ButtonLink } from "../../../../features/shared-ui/button-link";
import { ProfileHeader } from "../../../../features/profile/back-button";
import Image from "next/image";
import { useGuest } from "../../../../features/shared-ui/guest-session";
import { signInHref } from "@/lib/sign-in-return";
import { api, apiBase } from "../../../../features/auth/actions";
import { ChevronDown } from "lucide-react";
import { useSearchParams } from "next/navigation";
import {orderNumber, supportHref,orderHref} from "../../../../features/orders/order-href";
import Link from "next/link";
import { Suspense, useEffect, useRef, useState } from "react";

type Message = {
  id: string;
  sender: "customer" | "support";
  text: string;
  url?: string;
  kind: "text" | "audio" | "image" | "video" | "file";
  time: string;
};
export default function Chat() {
  return <Suspense><ConversationRoute /></Suspense>;
}
function ConversationRoute(){
  const reference=useSearchParams().get("reference")??"";
  return <Conversation key={reference} reference={reference}/>;
}
function Conversation({reference}:{reference:string}){
  const path="support/chat/messages"+(reference?"?reference="+encodeURIComponent(reference):"");
  const t = useTranslations("Application.settings");
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [voiceMode, setVoiceMode] = useState(false);
  const [requestingMic, setRequestingMic] = useState(false);
  const [micError, setMicError] = useState(false);

  async function openVoiceComposer() {
    setRequestingMic(true);
    setMicError(false);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());
      setVoiceMode(true);
    } catch {
      setMicError(true);
    } finally {
      setRequestingMic(false);
    }
  }
  const reduced = useReducedMotion();
  const travel = reduced ? 0 : 18;
  const guest = useGuest();
  const de = useLocale().startsWith("de");
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const [pending, retry] = useState<{ key: string; data: FormData }>();
  const sequence = useRef(0);
  const attachment = useRef<HTMLInputElement>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (guest) return;
    let active = true,
      timer: number;
    async function refresh() {
      const seq = ++sequence.current;
      try {
        const rows = await api<Message[]>(path);
        if (active && seq === sequence.current) setMessages(rows);
      } catch {
        if (active)
          fail(
            de
              ? "Nachrichten konnten nicht geladen werden."
              : "Could not load messages.",
          );
      } finally {
        if (active) timer = window.setTimeout(refresh, 10000);
      }
    }
    void refresh();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [guest, de, path]);
  useEffect(() => {
    if (messages.length) end.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);
  async function send(data: FormData, key: string) {
    wait(true);
    fail("");
    try {
      const m = await api<Message>(path, data, "POST", key);
      sequence.current++;
      setMessages((rows) =>
        rows.some((r) => r.id === m.id) ? rows : [...rows, m],
      );
      if (m.kind === "text") setInput("");
      retry(undefined);
    } catch (err) {
      const invalid =
        err instanceof Error && ["413", "422", "400"].includes(err.message);
      retry(invalid ? undefined : { data, key });
      fail(
        invalid
          ? de
            ? "Dateiformat oder Größe ungültig."
            : "Unsupported file type or size."
          : de
            ? "Nachricht nicht gesendet."
            : "Message not sent.",
      );
    } finally {
      wait(false);
    }
  }
  function add(text: string, kind: Message["kind"], blob?: Blob) {
    if (busy || guest) return;
    if (blob && blob.size > 8388608) {
      fail(de ? "Maximal 8 MB pro Datei." : "Maximum file size is 8 MB.");
      return;
    }
    const data = new FormData();
    data.set("text", text);
    data.set("kind", kind);
    if (blob)
      data.set("file", blob, blob instanceof File ? blob.name : "voice.webm");
    void send(data, crypto.randomUUID());
  }
  return (
    <main className="profile chat-page">
      <ProfileHeader
        className="chat-header"
        parent="help"
        title={t("customer")}
      />
      <div
        className="chat-log"
        role="log"
        aria-label={t("customer")}
        data-lenis-prevent
      >
        <Card className="chat-bubble incoming">
          <Card.Content>
          {reference && <Link className="block underline" href={orderHref(reference)}>{de?"Bestellung":"Order"} #{orderNumber(reference)}</Link>}
          {t("chatIntro")}</Card.Content>
        </Card>
        {!messages.length && (
          <div className="chat-topics">
            {(["cancelOrder", "pay"] as const).map((key) => (
              <details key={key}>
                <summary>
                  {t(key)}
                  <ChevronDown size={16} aria-hidden />
                </summary>
                <p>{t(`${key}Answer`)}</p>
              </details>
            ))}
          </div>
        )}
        {!guest &&
          messages.map((m) => (
            <Card
              key={m.id}
              className={
                "chat-bubble" + (m.sender === "support" ? " incoming" : "")
              }
            >
              <Card.Content>
                {m.url ? <Attachment item={m} /> : m.text}
                <small>
                  {new Date(m.time).toLocaleString(de ? "de-AT" : "en-GB", {
                    dateStyle: "short",
                    timeStyle: "short",
                  })}
                </small>
              </Card.Content>
            </Card>
          ))}
        <div ref={end} />
      </div>
      <footer>
        {guest ? (
          <ButtonLink href={signInHref(supportHref(reference))}>
            {de ? "Zum Chat anmelden" : "Sign in to chat"}
          </ButtonLink>
        ) : (
          <>
            {error && <p role="alert">{error}</p>}
            {pending && (
              <Button
                isDisabled={busy}
                onPress={() => void send(pending.data, pending.key)}
              >
                {de ? "Erneut senden" : "Retry"}
              </Button>
            )}
            <fieldset disabled={busy}>
              {micError && (
                <p role="alert" className="px-3 pb-2 text-sm text-danger">
                  {t("micAccess")}
                </p>
              )}
              <AnimatePresence initial={false} mode="wait">
                {voiceMode ? (
                  <motion.div
                    key="voice"
                    initial={{ opacity: 0, x: travel }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: travel }}
                    transition={{ duration: 0.16 }}
                    className="chat-compose"
                  >
                    <Button
                      isIconOnly
                      size="lg"
                      variant="secondary"
                      aria-label={t("cancel")}
                      onPress={() => setVoiceMode(false)}
                    >
                      <Icon name="close-x" />
                    </Button>
                    <VoiceNote
                      onSend={(blob) => {
                        add(t("voice"), "audio", blob);
                        setVoiceMode(false);
                      }}
                    />
                  </motion.div>
                ) : (
                  <motion.form
                    key="message"
                    initial={{ opacity: 0, x: -travel }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -travel }}
                    transition={{ duration: 0.16 }}
                    className="chat-compose"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (input.trim()) {
                        add(input.trim(), "text");
                      }
                    }}
                  >
                    <Button
                      isIconOnly
                      size="lg"
                      variant="secondary"
                      aria-label={t("attach")}
                      onPress={() => attachment.current?.click()}
                    >
                      <Icon name="file-plus" />
                    </Button>
                    <UiInput data-yp-control=""
                      ref={attachment}
                      hidden
                      type="file"
                      accept="image/png,image/jpeg,image/webp,video/mp4,video/webm,audio/webm,audio/mp4,audio/mpeg,audio/ogg,application/pdf"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f)
                          add(
                            f.name,
                            f.type.startsWith("image/")
                              ? "image"
                              : f.type.startsWith("video/")
                                ? "video"
                                : f.type.startsWith("audio/")
                                  ? "audio"
                                  : "file",
                            f,
                          );
                        e.target.value = "";
                      }}
                    />
                    <Input
                      maxLength={4000}
                      aria-label={t("message")}
                      placeholder={t("message")}
                      value={input}
                      onChange={(e) => setInput(e.target.value)}
                    />
                    {input.trim() ? (
                      <Button
                        key="send"
                        isIconOnly
                        size="lg"
                        type="submit"
                        aria-label={t("send")}
                      >
                        <Icon name="paper-plane-horizontal" />
                      </Button>
                    ) : (
                      <Button
                        key="record"
                        isIconOnly
                        size="lg"
                        isDisabled={requestingMic}
                        onPress={openVoiceComposer}
                        aria-label={t("voice")}
                      >
                        <Icon name="microphone" />
                      </Button>
                    )}
                  </motion.form>
                )}
              </AnimatePresence>
            </fieldset>
          </>
        )}
      </footer>
    </main>
  );
}
function Attachment({ item }: { item: Message }) {
  const [url, set] = useState("");
  const [error, fail] = useState(false);
  const [busy, wait] = useState(false);
  const de = useLocale().startsWith("de");
  const object = useRef("");
  useEffect(() => {
    object.current = "";
    return () => {
      URL.revokeObjectURL(object.current);
      object.current = "disposed";
    };
  }, []);
  async function load() {
    wait(true);
    fail(false);
    try {
      const res = await fetch(
        apiBase.replace(/\/$/, "") +
          "/support/chat/messages/" +
          encodeURIComponent(item.id) +
          "/attachment",
        {
          credentials: "include",
          cache: "no-store",
          headers: { "X-Yespiz-Session": "cookie" },
        },
      );
      if (!res.ok) throw Error();
      const blob = await res.blob();
      if (object.current !== "disposed") {
        object.current = URL.createObjectURL(blob);
        set(object.current);
      }
    } catch {
      fail(true);
    } finally {
      wait(false);
    }
  }
  if (!url)
    return (
      <UiButton data-yp-control=""
        isDisabled={busy}
        type="button"
        className="underline"
        onPress={() => void load()}
      >
        {error ? (de ? "Erneut versuchen" : "Retry") : item.text}
      </UiButton>
    );
  return item.kind === "audio" ? (
    <audio controls src={url} />
  ) : item.kind === "image" ? (
    <Image unoptimized width={480} height={480} src={url} alt={item.text} />
  ) : item.kind === "video" ? (
    <video controls src={url} />
  ) : (
    <UiLink data-yp-control="" download="attachment.pdf" href={url}>
      {item.text}
    </UiLink>
  );
}
