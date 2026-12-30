"use client";
import { Form as UiForm, TextArea as UiTextArea } from "@heroui/react";
import { useEffect, useState } from "react";
import { Button } from "@heroui/react/button";
import { api } from "../../auth/actions";
import { BottomSheet } from "@/components/ui/xevrion-stacked-drawer";
import { MessageCircle } from "lucide-react";

type Thread = {
  context: string;
  messages: { id: string; sender: string; text: string }[];
};

export function CourierChat({
  reference,
  de,
}: {
  reference: string;
  de: boolean;
}) {
  const path = "account/orders/" + encodeURIComponent(reference) + "/chat";
  const [open, toggle] = useState(false),
    [thread, set] = useState<Thread>(),
    [text, edit] = useState("");
  const [pending, wait] = useState(false),
    [failed, fail] = useState(false),
    [revision, refresh] = useState(0);
  const [loadError, setLoadError] = useState(false);
  const [retry, key] = useState("");
  useEffect(() => {
    if (!open) return;
    let alive = true,
      timer: number;
    async function load() {
      try {
        const next = await api<Thread>(path);
        if (alive) {
          set(next);
          setLoadError(false);
        }
      } catch {
        if (alive) setLoadError(true);
      } finally {
        if (alive) timer = window.setTimeout(load, 4000);
      }
    }
    void load();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [open, path, revision]);
  const title = de ? "Nachricht an den Kurier" : "Message courier";
  return (
    <>
      <Button
        fullWidth
        type="button"
        variant="secondary"
        aria-haspopup="dialog"
        onPress={() => toggle(true)}
      >
        <MessageCircle size={20} aria-hidden />
        {title}
      </Button>
      {open && (
        <BottomSheet
          title={title}
          closeLabel={de ? "Schließen" : "Close"}
          fitContent
          onClose={() => {
            toggle(false);
            set(undefined);
            setLoadError(false);
          }}
        >
          <div className="grid gap-4">
            {loadError ? (
              <p role="alert">
                {de
                  ? "Nachrichten konnten nicht aktualisiert werden."
                  : "Couldn’t refresh messages. Retrying…"}
              </p>
            ) : (
              !thread && (
                <p role="status">
                  {de ? "Nachrichten werden geladen…" : "Loading messages…"}
                </p>
              )
            )}
            {thread && (
              <>
                <div
                  role="log"
                  aria-label={title}
                  className="grid gap-2 max-h-[35dvh] overflow-y-auto"
                >
                  {!thread.messages.length && (
                    <p className="text-sm text-muted">
                      {de ? "Noch keine Nachrichten." : "No messages yet."}
                    </p>
                  )}
                  {thread.messages.map((m) => (
                    <p
                      key={m.id}
                      className={`max-w-[90%] rounded-2xl px-4 py-2 [overflow-wrap:anywhere] ${m.sender === "customer" ? "justify-self-end bg-accent text-accent-foreground" : "justify-self-start bg-surface-secondary"}`}
                    >
                      <b className="block text-xs">
                        {m.sender === "customer"
                          ? de
                            ? "Du"
                            : "You"
                          : de
                            ? "Kurier"
                            : "Courier"}
                      </b>
                      {m.text}
                    </p>
                  ))}
                </div>
                <UiForm
                  data-yp-control=""
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!text.trim() || pending) return;
                    const id = retry || crypto.randomUUID();
                    wait(true);
                    fail(false);
                    try {
                      await api(
                        path,
                        { context: thread.context, text: text.trim() },
                        "POST",
                        id,
                      );
                      edit("");
                      key("");
                      refresh((v) => v + 1);
                    } catch {
                      fail(true);
                      key(id);
                    } finally {
                      wait(false);
                    }
                  }}
                >
                  <UiTextArea
                    data-yp-control=""
                    className="w-full p-3"
                    required
                    disabled={pending}
                    aria-label={de ? "Nachricht" : "Message"}
                    placeholder={de ? "Nachricht" : "Message"}
                    value={text}
                    maxLength={1000}
                    onChange={(e) => {
                      edit(e.target.value);
                      key("");
                      fail(false);
                    }}
                  />
                  <Button
                    type="submit"
                    fullWidth
                    isDisabled={pending || !text.trim()}
                  >
                    {de ? "Senden" : "Send message"}
                  </Button>
                </UiForm>
              </>
            )}
            {failed && (
              <p role="alert">
                {de
                  ? "Bitte die Lieferung und Nachrichten prüfen."
                  : "Check the current delivery and conversation before retrying."}
              </p>
            )}
          </div>
        </BottomSheet>
      )}
    </>
  );
}
