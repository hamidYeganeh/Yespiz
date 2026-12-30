"use client";
import { Link as UiLink } from "@heroui/react";
import {Form as RideForm,Button as RideButton,TextArea as RideTextArea} from "@heroui/react";

import { useEffect, useRef, useState } from "react";

import { MessageCircle, Headphones, Send, ArrowLeft } from "lucide-react";
import { Panel, Code, Art } from "../../shared/elements";
import { hasDevice, watchGps } from "../../shared/device";
export type Point = { lat: number; lng: number };
export type Shift = {
  safetyPaused?: boolean;
  id: string;
  branchName: string;
  restaurantName: string;
  status: string;
  canCheckIn: boolean;
  startsAt: string;
  endsAt: string;
  timezone: string;
  branchPoint?: Point;
  declinedCount: number;
  declineLimit?: number | null;
  capacity: number;
  transferMinutes: number;
  checkedIn?: string;
  checkedOut?: string;
};
type Requester = <T>(
  path: string,
  body?: unknown,
  token?: string,
  key?: string,
  method?: string,
) => Promise<T>;
type ScanAction = "pickup" | "return" | "check-in" | "check-out";

export function Scanner({
  action, onCode, onError,
}: {
  action: ScanAction;
  onCode: (value: string) => void;
  onError: (reason: string) => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const [hint, setHint] = useState("Center the whole kitchen QR in the frame.");
  const callbacks = useRef({ onCode, onError });
  useEffect(() => {
    callbacks.current = { onCode, onError };
  }, [onCode, onError]);
  useEffect(() => {
    let stream: MediaStream | undefined;
    let closed = false, timer = 0, deadline = 0;
    function stop() {
      closed = true;
      window.clearTimeout(timer);
      window.clearTimeout(deadline);
      stream?.getTracks().forEach(track => track.stop());
      if (ref.current) ref.current.srcObject = null;
    }
    function fail(message: string) {
      if (closed) return;
      stop();
      callbacks.current.onError(message);
    }
    function hide() {
      if (document.hidden) fail("Camera paused. Reopen it or enter the PIN.");
    }
    async function open() {
      try {
        // Decode locally even on WebViews which expose BarcodeDetector but never return a hit.
        const { default: decode } = await import("jsqr");
        if (closed) return;
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        const video = ref.current;
        if (closed || !video) return stop();
        video.srcObject = stream;
        deadline = window.setTimeout(() => fail("QR not read. Try again with more light or enter the PIN."), 45000);
        await video.play();
        const canvas = document.createElement("canvas");
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) throw Error();
        function scan() {
          if (closed || !video || !context) return;
          try {
            if (video.readyState >= 2 && video.videoWidth && video.videoHeight) {
              const scale = Math.min(1, 960 / Math.max(video.videoWidth, video.videoHeight));
              const w = Math.round(video.videoWidth * scale), h = Math.round(video.videoHeight * scale);
              if (canvas.width !== w || canvas.height !== h) {
                canvas.width = w;
                canvas.height = h;
              }
              context.drawImage(video, 0, 0, w, h);
              const value = decode(context.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: "attemptBoth" })?.data;
              if (value) {
                const [prefix, operation, code, ...extra] = value.split(":");
                if (prefix === "yesride" && operation === action && /^[A-Za-z0-9_-]{32}$/.test(code) && !extra.length) {
                  stop();
                  callbacks.current.onCode(value);
                  return;
                }
                setHint("Wrong QR. Ask the kitchen for the code for this step.");
              }
            }
            timer = window.setTimeout(scan, 230);
          } catch {
            fail("Cannot read the camera. Enter the PIN instead.");
          }
        }
        scan();
      } catch {
        fail("Camera unavailable. Enter the PIN instead.");
      }
    }
    document.addEventListener("visibilitychange", hide);
    void open();
    return () => {
      document.removeEventListener("visibilitychange", hide);
      stop();
    };
  }, [action]);
  return <>
    <video muted playsInline ref={ref} style={{ width: "100%", maxHeight: "45dvh", objectFit: "contain", borderRadius: 16 }} />
    <p role="status">{hint}</p>
  </>;
}
export type Trip = {
  branchName: string;
  branchPoint?: Point;
  branchAddress?: string;
  routeMinutes?: number;
  distanceKm?: number;
  feeCents?: number;
  delayMinutes: number;
  promisedAt: string;
  pickupCodeUntil?: string;
  supportWaiting: boolean;
  offerId?: string;
  pairWith?: string[];
  cashDue?:number|null;
  priorityUntil?: string;
  safetyPaused?: boolean;
  slot?: number;
  offerUntil?: string;
  id: string;
  status: string;
  simulated: boolean;
  ready: boolean;
  stops: Array<{
    id: string;
    reference: string;
    packageIds: string[];
    packageCount: number;
    address?: string;
    point?: { lat: number; lng: number };
    notes?: string;
  }>;
};
type Destination = Pick<Trip["stops"][0], "address" | "notes" | "point">;
export function Directions({ stop }: { stop: Destination }) {
  return (
    <div className="directions">
      <strong>{stop.address}</strong>
      {stop.notes && <p>{stop.notes}</p>}
      {stop.point && (
        <>
          <code>
            {stop.point.lat}, {stop.point.lng}
          </code>
          <UiLink data-yp-control=""
            onClick={(event) => {
              if (!navigator.onLine || !stop.point) return;
              const destination = stop.point.lat + "," + stop.point.lng;
              const url = /iPad|iPhone|iPod/.test(navigator.userAgent)
                ? "https://maps.apple.com/?daddr=" + destination
                : "https://www.google.com/maps/dir/?api=1&destination=" +
                  destination;
              event.preventDefault();
              window.open(url, "_blank", "noopener,noreferrer");
            }}
            href={`geo:${stop.point.lat},${stop.point.lng}?q=${stop.point.lat},${stop.point.lng}`}
            rel="noreferrer"
          >
            Directions
          </UiLink>
        </>
      )}
    </div>
  );
}

export function Schedule({
  rows,
  submit,
}: {
  rows: Shift[];
  submit: (path: string, data: object) => void;
}) {
  const [scan, setScan] = useState(""),
    [error, setError] = useState("");
  function send(s: Shift, proof: object) {
    setScan("");
    submit(
      "shifts/" +
        s.id +
        "/" +
        (s.status === "ACTIVE" ? "check-out" : "check-in"),
      proof,
    );
  }
  return (
    <fieldset>
      <Art name="scan" size={88} />
      {error && <p role="alert">{error}</p>}
      {!rows.length && <p>No scheduled shifts.</p>}
      {rows?.map((s) => {
        const format = (iso: string) =>
          new Date(iso).toLocaleString(undefined, {
            timeZone: s.timezone,
            dateStyle: "medium",
            timeStyle: "short",
          });
        const active = s.status === "ACTIVE";
        const eligible = active || s.canCheckIn;
        const label = active ? "Check out" : "Check in";
        return (
          <article key={s.id}>
            <small>
              {s.status} · {s.timezone}
            </small>
            <h3>
              {s.restaurantName} · {s.branchName}
            </h3>
            <p>
              {format(s.startsAt)} – {format(s.endsAt)}
            </p>
            <p>
              {s.capacity} pizzas · {s.transferMinutes} min transfer
            </p>
            {s.declinedCount > 0 && (
              <small>Declined offers · {s.declinedCount}</small>
            )}
            {s.checkedIn && <p>Checked in · {format(s.checkedIn)}</p>}
            {s.checkedOut && <p>Checked out · {format(s.checkedOut)}</p>}
            {eligible && (
              <RideForm
                key={s.status}
                onSubmit={(e) => {
                  e.preventDefault();
                  void send(s, {
                    pin: String(new FormData(e.currentTarget).get("pin")),
                  });
                }}
              >
                <RideButton variant="ghost"
                  type="button"
                  className="text"
                  onPress={() => setScan(scan === s.id ? "" : s.id)}
                >
                  {scan === s.id ? "Close camera" : "Scan kitchen QR"}
                </RideButton>
                {scan === s.id && (
                  <Panel title="Scan kitchen QR" close={() => setScan("")}>
                    <Scanner
                        action={active ? "check-out" : "check-in"}
                      onCode={(qr) => send(s, { qr })}
                        onError={(message) => {
                        setScan("");
                          setError(message);
                      }}
                    />
                    <RideButton variant="ghost" type="button" onPress={() => setScan("")}>
                      Close camera
                    </RideButton>
                  </Panel>
                )}
                <Code label={label + " PIN"} />
                <RideButton type="submit" variant="ghost">{label}</RideButton>
              </RideForm>
            )}
          </article>
        );
      })}
    </fieldset>
  );
}
export function SharePosition({
  api,
  token,
  id,
}: {
  api: Requester;
  token: string;
  id: string;
}) {
  const [enabled, toggle] = useState(false);
  const [status, update] = useState("");
  const path = "trips/" + id + "/position";
  useEffect(() => {
    if (!enabled) return;
    let alive = true, sending = false;
    let watch: number | undefined;
    let gps: ReturnType<typeof watchGps> | undefined;
    let deadline = 0, retry = 0, nextSend = 0, lastObservation = 0;
    let pending: Promise<unknown> | undefined;
    type Fix = { coords: Pick<GeolocationCoordinates, "latitude" | "longitude" | "accuracy">; timestamp: number };
    let latest: Fix | undefined;
    function stop() {
      if (!alive) return;
      alive = false;
      latest = undefined;
      clearTimeout(retry);
      clearTimeout(deadline);
      if (watch !== undefined) navigator.geolocation.clearWatch(watch);
      gps?.stop();
      const clear = () => api(path, undefined, token, undefined, "DELETE").catch(() => undefined);
      if (pending) void pending.then(clear, clear);
    }
    function fail(reason: string) {
      if (!alive) return;
      stop();
      toggle(false);
      update("Sharing stopped. " + reason);
    }
    function offline() {
      fail("Check your connection and retry.");
    }
    function limit(reason: string, ms = 40000) {
      clearTimeout(deadline);
      deadline = window.setTimeout(() => fail(reason), ms);
    }
    async function publish(pos: Fix) {
      const now = Date.now();
      if (!alive) return;
      if (document.hidden) return hide();
      if (!navigator.onLine) return offline();
      const { accuracy, latitude, longitude } = pos.coords;
      gps?.start();
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
          Math.abs(latitude) > 90 || Math.abs(longitude) > 180 ||
          !Number.isFinite(accuracy) || accuracy > 200 || accuracy < 0) {
        if (sending || now < nextSend) return;
        update("Waiting for a more precise location. Try moving outside.");
        return;
      }
      if (!Number.isFinite(pos.timestamp) || pos.timestamp <= lastObservation ||
          now - pos.timestamp > 30000 || pos.timestamp - now > 3000) {
        if (sending || now < nextSend) return;
        update("Waiting for a fresh location. Check automatic time.");
        return;
      }
      // Some providers emit a fix only when the device moves. Keep the newest
      // valid observation during the cooldown without changing its timestamp.
      if (sending || now < nextSend) {
        if (!latest || latest.timestamp < pos.timestamp) latest = pos;
        return;
      }
      latest = undefined;
      clearTimeout(retry);
      sending = true;
      clearTimeout(deadline);
      try {
        pending = api(path, {
          lat: latitude, lng: longitude, accuracy,
          observedAt: new Date(pos.timestamp).toISOString(),
        }, token, undefined, "PUT");
        await pending;
        if (!alive) return;
        lastObservation = pos.timestamp;
        nextSend = Date.now() + 15000;
        update("Last shared at " + new Date(pos.timestamp).toLocaleTimeString());
        // Stationary devices may not produce another watch event. Ask for a fresh sample too.
        retry = window.setTimeout(requestSample, 15000);
        limit("No fresh location. Check GPS and retry.");
      } catch (err) {
        const code = err instanceof Error ? err.message : "";
        if (code === "409") fail("Location expired. Check automatic time.");
        else if (["401", "403", "404"].includes(code)) fail("Refresh this trip before sharing.");
        else fail("Could not send location. Check your connection.");
      } finally {
        sending = false;
      }
    }
    function problem(error: GeolocationPositionError) {
      if (!alive) return;
      // Revocation must stop native GPS and clear the last point even during
      // the 15-second sending cooldown or an outstanding upload.
      if (error.code === 1) return fail("Allow precise location in Settings.");
      if (sending || Date.now() < nextSend) return;
      gps?.start();
      update(error.code === 3 ? "Still locating. Try moving outside." : "Waiting for GPS. Check location services.");
    }
    const options = { timeout: 12000, maximumAge: 0, enableHighAccuracy: true };
    function requestSample() {
      if (!alive || sending || document.hidden) return;
      if (!navigator.onLine) return offline();
      const now = Date.now();
      if (now < nextSend) {
        retry = window.setTimeout(requestSample, nextSend - now);
        return;
      }
      if (latest && latest.timestamp > lastObservation && now - latest.timestamp < 25000) {
        void publish(latest);
        return;
      }
      latest = undefined;
      try {
        navigator.geolocation.getCurrentPosition(publish, problem, options);
      } catch {
        fail("Check location permissions.");
      }
    }
    function locate() {
      if (!alive) return;
      if (!navigator.geolocation) return fail("Location unavailable on this device.");
      if (!navigator.onLine) return offline();
      if (document.hidden) return hide();
      // A cold satellite fix can take longer than a subsequent refresh.
      limit("No precise fix. Enable precise location and try outside.", 90000);
      try {
        watch = navigator.geolocation.watchPosition(publish, problem, options);
        if (hasDevice()) gps = watchGps(publish);
      } catch {
        fail("Check location permissions.");
      }
    }
    function hide(event?: Event) {
      if (alive && (document.hidden || event?.type === "pagehide")) {
        stop();
        toggle(false);
        update("Sharing paused while the app is hidden.");
      }
    }
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", hide);
    window.addEventListener("offline", offline);
    retry = window.setTimeout(locate, 0);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("offline", offline);
    };
  }, [enabled, api, token, path]);
  return (
    <div className="share-position">
      <p className="sr-only" id="sharing-detail">
        Share your approximate position with this customer only while
        delivering. Updates expire after 45 seconds.
      </p>
      <RideButton variant="ghost"
        type="button"
        className="text"
        aria-describedby="sharing-detail"
        onPress={() => {
          update(enabled ? "Sharing stopped." : "Locating…");
          toggle(!enabled);
        }}
      >
        {enabled ? "Stop sharing" : "Share position"}
      </RideButton>
      <small role="status">{status}</small>
    </div>
  );
}
type ContactMessage = {
  id: string;
  sender: "support" | "kitchen" | "courier" | "customer";
  text: string;
  time: string;
};
type Conversation = { context: string; messages: ContactMessage[] };
export function OrderContact({
  path,
  token,
  api,
  waiting,
}: {
  path: string;
  token: string;
  api: Requester;
  waiting: boolean;
}) {
  const [open, toggle] = useState(false);
  const [thread, set] = useState<Conversation>();
  const [error, fail] = useState("");
  const [revision, refresh] = useState(0);
  useEffect(() => {
    if (!open) return;
    let alive = true,
      timer: number;
    async function read() {
      try {
        const next = await api<Conversation>(path, undefined, token);
        if (alive) {
          set(next);
          fail("");
        }
      } catch {
        if (alive) {
          set(undefined);
          fail("Conversation unavailable. Check the current assignment.");
        }
      } finally {
        if (alive) timer = window.setTimeout(read, 4000);
      }
    }
    void read();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [open, path, token, revision, api]);
  const customer = path.endsWith("/chat");
  const title = customer ? "Message customer" : "Yespiz support";
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [thread?.messages.length, open]);
  return (
    <>
      <RideButton variant="ghost" className="tiny" aria-label={title} onPress={() => toggle(true)}>
        {customer ? <MessageCircle size={17} /> : <Headphones size={17} />}
        {waiting && <i />}
      </RideButton>
      {open && (
        <Panel
          title={title}
          full
          close={() => {
            toggle(false);
            set(undefined);
          }}
        >
          <RideButton variant="ghost"
            className="round chat-back"
            aria-label="Close conversation"
            onPress={() => {
              toggle(false);
              set(undefined);
            }}
          >
            <ArrowLeft />
          </RideButton>
          {error && <p role="alert">{error}</p>}
          {thread && (
            <>
              <div role="log" ref={log}>
                {thread.messages.length === 0 && <p>No messages yet.</p>}
                {thread.messages.map((m) => (
                  <div
                    className={
                      m.sender === "courier" ? "bubble mine" : "bubble"
                    }
                    key={m.id}
                  >
                    <small>
                      {m.sender} · {new Date(m.time).toLocaleString()}
                    </small>
                    <p style={{ whiteSpace: "pre-wrap" }}>{m.text}</p>
                  </div>
                ))}
              </div>
              <ContactComposer
                api={api}
                key={thread.context}
                context={thread.context}
                path={path}
                token={token}
                sent={() => refresh((n) => n + 1)}
              />
            </>
          )}
        </Panel>
      )}
    </>
  );
}
function ContactComposer({
  context,
  path,
  token,
  sent,
  api,
}: {
  api: Requester;
  context: string;
  path: string;
  token: string;
  sent: () => void;
}) {
  const [text, change] = useState("");
  const [busy, wait] = useState(false);
  const [failed, fail] = useState(false);
  const [key, retry] = useState("");
  return (
    <RideForm
      onSubmit={async (e) => {
        e.preventDefault();
        if (!text.trim() || busy) return;
        const id = key || crypto.randomUUID();
        wait(true);
        try {
          await api(path, { text: text.trim(), context }, token, id);
          change("");
          retry("");
          fail(false);
          sent();
        } catch {
          retry(id);
          fail(true);
        } finally {
          wait(false);
        }
      }}
    >
      <label>
        <span className="sr-only">Message</span>
        <RideTextArea
          rows={1}
          placeholder="Message…"
          disabled={busy}
          required
          maxLength={1000}
          value={text}
          onChange={(e) => {
            change(e.target.value);
            retry("");
            fail(false);
          }}
        />
      </label>
      {failed && (
        <p role="alert">
          Could not confirm delivery. Check the conversation before retrying.
        </p>
      )}
      <RideButton variant="ghost" type="submit" isDisabled={!text.trim() || busy}>
        <Send size={18} />
        <span className="sr-only">
          {busy ? "Sending…" : failed ? "Retry" : "Send message"}
        </span>
      </RideButton>
    </RideForm>
  );
}
