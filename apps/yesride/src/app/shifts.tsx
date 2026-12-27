"use client";
import { useEffect, useRef, useState } from "react";
type Shift = {
  id: string;
  branchName: string;
  restaurantName: string;
  status: string;
  canCheckIn: boolean;
  startsAt: string;
  endsAt: string;
  timezone: string;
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
type Detector = new (options: { formats: string[] }) => {
  detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]>;
};
function Scanner({
  onCode,
  onError,
}: {
  onCode: (value: string) => void;
  onError: () => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const callbacks = useRef({ onCode, onError });
  useEffect(() => {
    callbacks.current = { onCode, onError };
  }, [onCode, onError]);
  useEffect(() => {
    let stream: MediaStream | undefined,
      done = false,
      timer: number;
    function stop() {
      stream?.getTracks().forEach((t) => t.stop());
      window.clearTimeout(timer);
    }
    async function open() {
      try {
        const Reader = (window as Window & { BarcodeDetector?: Detector })
          .BarcodeDetector;
        if (!Reader) throw Error();
        const reader = new Reader({ formats: ["qr_code"] });
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        const video = ref.current;
        if (done || !video) return stop();
        video.srcObject = stream;
        await video.play();
        async function scan() {
          if (done) return;
          try {
            const [hit] = await reader.detect(video!);
            if (done) return;
            if (hit) {
              stop();
              callbacks.current.onCode(hit.rawValue);
              return;
            }
            timer = window.setTimeout(scan, 250);
          } catch {
            stop();
            if (!done) callbacks.current.onError();
          }
        }
        await scan();
      } catch {
        stop();
        if (!done) callbacks.current.onError();
      }
    }
    void open();
    return () => {
      done = true;
      stop();
    };
  }, []);
  return (
    <video
      muted
      playsInline
      ref={ref}
      style={{ width: "100%", borderRadius: 16 }}
    />
  );
}
export default function Shifts({
  api,
  token,
}: {
  api: Requester;
  token: string;
}) {
  const [rows, setRows] = useState<Shift[]>();
  const [scan, setScan] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, reload] = useState(0);
  useEffect(() => {
    let alive = true,
      timer: number;
    async function refresh() {
      try {
        const items = await api<Shift[]>("shifts", undefined, token);
        if (alive) setRows(items);
      } catch {
        if (alive) setError("Unable to load your shifts.");
      } finally {
        if (alive) timer = window.setTimeout(refresh, 20000);
      }
    }
    void refresh();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [api, token, revision]);
  async function send(s: Shift, proof: object) {
    setScan("");
    setBusy(true);
    setError("");
    try {
      await api(
        "shifts/" +
          s.id +
          "/" +
          (s.status === "ACTIVE" ? "check-out" : "check-in"),
        proof,
        token,
        crypto.randomUUID(),
      );
    } catch {
      setError("Check the shift and request a fresh code from the kitchen.");
    } finally {
      setBusy(false);
      reload((n) => n + 1);
    }
  }
  return (
    <fieldset disabled={busy}>
      {rows?.some((s) => s.status === "ACTIVE") && (
        <Trips api={api} token={token} />
      )}
      <h2>My shifts</h2>
      <button
        className="text"
        onClick={() => {
          setError("");
          reload((n) => n + 1);
        }}
      >
        Refresh schedule
      </button>
      {error && <p role="alert">{error}</p>}
      {rows?.length === 0 && <p>No scheduled shifts.</p>}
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
            {s.checkedIn && <p>Checked in · {format(s.checkedIn)}</p>}
            {s.checkedOut && <p>Checked out · {format(s.checkedOut)}</p>}
            {eligible && (
              <form
                key={s.status}
                onSubmit={(e) => {
                  e.preventDefault();
                  void send(s, {
                    pin: String(new FormData(e.currentTarget).get("pin")),
                  });
                }}
              >
                <button
                  type="button"
                  className="text"
                  onClick={() => setScan(scan === s.id ? "" : s.id)}
                >
                  {scan === s.id ? "Close camera" : "Scan kitchen QR"}
                </button>
                {scan === s.id && (
                  <Scanner
                    onCode={(qr) => void send(s, { qr })}
                    onError={() => {
                      setScan("");
                      setError(
                        "Camera scanning unavailable. Enter the kitchen PIN instead.",
                      );
                    }}
                  />
                )}
                <label>
                  {label} PIN
                  <input
                    name="pin"
                    inputMode="numeric"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    required
                    autoComplete="off"
                  />
                </label>
                <button>{label}</button>
              </form>
            )}
          </article>
        );
      })}
    </fieldset>
  );
}
type Trip = {
  branchName: string;
  delayMinutes: number;
  promisedAt: string;
  supportWaiting: boolean;
  offerId?: string;
  offerUntil?: string;
  id: string;
  status: string;
  simulated: boolean;
  ready: boolean;
  stops: [
    {
      id: string;
      reference: string;
      packageIds: string[];
      address?: string;
      point?: { lat: number; lng: number };
      notes?: string;
    },
  ];
};
type Destination = Pick<Trip["stops"][0], "address" | "notes" | "point">;
function Directions({ stop }: { stop: Destination }) {
  return (
    <div className="directions">
      <strong>{stop.address}</strong>
      {stop.notes && <p>{stop.notes}</p>}
      {stop.point && (
        <>
          <code>
            {stop.point.lat}, {stop.point.lng}
          </code>
          <a
            href={`geo:${stop.point.lat},${stop.point.lng}?q=${stop.point.lat},${stop.point.lng}`}
            rel="noreferrer"
          >
            Open destination in maps
          </a>
        </>
      )}
    </div>
  );
}

const manualWindowMs = 5 * 60 * 1000;
function Trips({ api, token }: { api: Requester; token: string }) {
  const [trips, set] = useState<Trip[]>();
  const [now, setNow] = useState(Date.now);
  const [offline, setOffline] = useState(false);
  const [lastStop, remember] = useState<{ stop: Destination; at: number }>();
  const generation = useRef(0);
  const changing = useRef(false);
  useEffect(() => {
    if (!lastStop) return;
    const timer = window.setTimeout(
      () => remember(undefined),
      Math.max(0, lastStop.at + manualWindowMs - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [lastStop]);
  useEffect(() => {
    const clock = window.setInterval(() => setNow(Date.now()), 1000);
    const refresh = () => reload((n) => n + 1);
    const disconnect = () => {
      generation.current++;
      setOffline(true);
      set(undefined);
      show("");
    };
    window.addEventListener("online", refresh);
    window.addEventListener("focus", refresh);
    window.addEventListener("offline", disconnect);
    return () => {
      window.clearInterval(clock);
      window.removeEventListener("online", refresh);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("offline", disconnect);
    };
  }, []);
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const [revision, reload] = useState(0);
  const [scan, show] = useState("");
  useEffect(() => {
    let alive = true,
      timer: number;
    async function refresh() {
      const request = generation.current;
      try {
        if (changing.current || !navigator.onLine) return;
        const rows = await api<Trip[]>("trips", undefined, token);
        if (alive && request === generation.current) {
          const current = rows.find((t) => t.status === "PICKED_UP")?.stops[0];
          remember(
            current?.address
              ? {
                  at: Date.now(),
                  stop: {
                    address: current.address,
                    notes: current.notes,
                    point: current.point,
                  },
                }
              : undefined,
          );
          set(rows);
          setNow(Date.now());
          setOffline(false);
        }
      } catch (e) {
        if (alive && request === generation.current) {
          if (e instanceof Error && /^4\d\d$/.test(e.message))
            remember(undefined);
          set(undefined);
          show("");
          setOffline(true);
        }
      } finally {
        if (alive) timer = window.setTimeout(refresh, 10000);
      }
    }
    void refresh();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [api, token, revision]);
  async function send(path: string, data: object = {}) {
    if (changing.current || offline || !navigator.onLine) return;
    changing.current = true;
    generation.current++;
    remember(undefined);
    wait(true);
    show("");
    fail("");
    try {
      await api(path, data, token, crypto.randomUUID());
      set(undefined);
    } catch (e) {
      set(undefined);
      fail(
        e instanceof Error && e.message === "403"
          ? "Code or permission denied. Check the trip before retrying."
          : "Step not confirmed. Check the refreshed trip before retrying.",
      );
    } finally {
      changing.current = false;
      wait(false);
      reload((n) => n + 1);
    }
  }
  return (
    <fieldset disabled={busy}>
      <h2>Delivery trips</h2>
      {offline && (
        <p role="alert">
          Unable to refresh trips. Reconnect before confirming pickup or
          delivery.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {offline && lastStop && now < lastStop.at + manualWindowMs && (
        <article>
          <h3>Last verified destination</h3>
          <p>
            Checked at {new Date(lastStop.at).toLocaleTimeString()}. Available
            here for up to five minutes. Confirm the current trip when
            reconnected.
          </p>
          <Directions stop={lastStop.stop} />
        </article>
      )}
      {trips?.length === 0 && <p>No open trips.</p>}
      {trips?.map((t) => {
        const stop = t.stops[0],
          deliver = t.status === "PICKED_UP";
        const seconds = t.offerUntil
          ? Math.max(0, Math.ceil((Date.parse(t.offerUntil) - now) / 1000))
          : 0;
        const path = deliver
          ? "stops/" + stop.id + "/deliver"
          : "packages/" + stop.packageIds[0] + "/pickup";
        return (
          <article key={t.id}>
            <small>
              {t.simulated ? "Demo · " : ""}#
              {stop.reference.slice(2, 10).toUpperCase()}
            </small>
            <p>
              {t.branchName} · Delivery by{" "}
              {new Date(t.promisedAt).toLocaleString(undefined, {
                dateStyle: "short",
                timeStyle: "short",
              })}
            </p>
            {t.delayMinutes > 0 && <p>Kitchen delay · {t.delayMinutes} min</p>}
            {t.offerUntil && (
              <p>
                {seconds
                  ? "Offer expires in " + seconds + "s"
                  : "Offer expired"}
              </p>
            )}
            {t.status === "ACCEPTED" && t.ready && (
              <p>
                Match the label before pickup ·{" "}
                <code>{stop.packageIds[0]}</code>
              </p>
            )}
            {t.status !== "OFFERED" && (
              <OrderContact
                api={api}
                token={token}
                path={"orders/" + stop.reference + "/support"}
                waiting={t.supportWaiting}
              />
            )}
            {t.status === "OFFERED" ? (
              <>
                <h3>{t.ready ? "Ready for pickup" : "Preparing"}</h3>
                <button
                  disabled={!seconds}
                  onClick={() =>
                    void send("trips/" + t.id + "/accept", {
                      offerId: t.offerId,
                    })
                  }
                >
                  Accept trip
                </button>
                <button
                  className="text"
                  disabled={!seconds}
                  onClick={() =>
                    void send("trips/" + t.id + "/decline", {
                      offerId: t.offerId,
                    })
                  }
                >
                  Decline
                </button>
              </>
            ) : t.status === "EXCEPTION" ? (
              <p>
                Issue reported. Contact operations before leaving the shift.
              </p>
            ) : !t.ready && !deliver ? (
              <p>Assigned. Waiting for the kitchen.</p>
            ) : (
              <>
                <h3>
                  {deliver ? "Deliver to customer" : "Collect the whole order"}
                </h3>
                {deliver && (
                  <>
                    <Directions stop={stop} />
                    <SharePosition api={api} token={token} id={t.id} />
                  </>
                )}
                <form
                  key={path}
                  onSubmit={(e) => {
                    e.preventDefault();
                    void send(path, {
                      pin: String(new FormData(e.currentTarget).get("pin")),
                    });
                  }}
                >
                  {!deliver && (
                    <button
                      type="button"
                      className="text"
                      onClick={() => show(scan ? "" : t.id)}
                    >
                      {scan ? "Close camera" : "Scan pickup QR"}
                    </button>
                  )}
                  {scan === t.id && !deliver && (
                    <Scanner
                      onCode={(qr) => void send(path, { qr })}
                      onError={() => {
                        show("");
                        fail("Use the pickup PIN instead.");
                      }}
                    />
                  )}
                  <label>
                    {deliver ? "Customer PIN" : "Pickup PIN"}
                    <input
                      name="pin"
                      inputMode="numeric"
                      pattern="[0-9]{6}"
                      maxLength={6}
                      required
                      autoComplete="off"
                    />
                  </label>
                  <button>
                    {deliver ? "Confirm delivery" : "Confirm pickup"}
                  </button>
                </form>
                {deliver && (
                  <details>
                    <summary>Report delivery issue</summary>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void send(
                          "stops/" + stop.id + "/fail",
                          Object.fromEntries(new FormData(e.currentTarget)),
                        );
                      }}
                    >
                      <select name="reason" required>
                        <option value="">Select reason</option>
                        <option value="no_answer">No answer</option>
                        <option value="wrong_address">Incorrect address</option>
                        <option value="damaged">Damaged package</option>
                        <option value="return">Return required</option>
                      </select>
                      <textarea
                        name="note"
                        maxLength={500}
                        placeholder="Details for operations"
                      />
                      <button>Report issue</button>
                    </form>
                  </details>
                )}
              </>
            )}
          </article>
        );
      })}
      <button className="text" onClick={() => reload((v) => v + 1)}>
        Refresh trips
      </button>
    </fieldset>
  );
}
function SharePosition({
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
    let alive = true,
      timer: number,
      pending: Promise<unknown> | undefined;
    function stop() {
      if (!alive) return;
      alive = false;
      clearTimeout(timer);
      const clear = () =>
        api(path, undefined, token, undefined, "DELETE").catch(() => undefined);
      if (pending) void pending.then(clear, clear);
      else void clear();
    }
    function fail() {
      stop();
      toggle(false);
      update("Sharing stopped. Use the address above to navigate manually.");
    }
    function locate() {
      if (!alive) return;
      if (!navigator.geolocation) return fail();
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          if (!alive) return;
          if (pos.coords.accuracy > 200) return fail();
          try {
            pending = api(
              path,
              {
                lat: pos.coords.latitude,
                lng: pos.coords.longitude,
                accuracy: pos.coords.accuracy,
                observedAt: new Date(pos.timestamp).toISOString(),
              },
              token,
              undefined,
              "PUT",
            );
            await pending;
            if (alive) {
              update(
                "Last shared at " +
                  new Date(pos.timestamp).toLocaleTimeString(),
              );
              timer = window.setTimeout(locate, 15000);
            }
          } catch {
            if (alive) fail();
          }
        },
        () => {
          if (alive) fail();
        },
        { timeout: 12000, maximumAge: 5000, enableHighAccuracy: true },
      );
    }
    function hide() {
      if (document.hidden) {
        stop();
        toggle(false);
        update("Sharing paused while the app is hidden.");
      }
    }
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", stop);
    timer = window.setTimeout(locate, 0);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", stop);
    };
  }, [enabled, api, token, path]);
  return (
    <div>
      <p>
        Share your approximate position with this customer only while
        delivering. Updates expire after 45 seconds.
      </p>
      <button
        type="button"
        className="text"
        onClick={() => {
          update(enabled ? "Sharing stopped." : "Locating…");
          toggle(!enabled);
        }}
      >
        {enabled ? "Stop sharing" : "Share position"}
      </button>
      <small role="status">{status}</small>
    </div>
  );
}
type ContactMessage = {
  id: string;
  sender: "support" | "kitchen" | "courier";
  text: string;
  time: string;
};
type Conversation = { context: string; messages: ContactMessage[] };
function OrderContact({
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
        if (alive) timer = window.setTimeout(read, 10000);
      }
    }
    void read();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [open, path, token, revision, api]);
  return (
    <details
      onToggle={(event) => {
        toggle(event.currentTarget.open);
        if (!event.currentTarget.open) set(undefined);
      }}
    >
      <summary style={{ cursor: "pointer", paddingBlock: 10 }}>
        Yespiz support{waiting ? " · Reply needed" : ""}
      </summary>
      {error && <p role="alert">{error}</p>}
      {thread && (
        <>
          <div
            role="log"
            style={{
              maxHeight: 280,
              overflowY: "auto",
              overflowWrap: "anywhere",
            }}
          >
            {thread.messages.length === 0 && <p>No messages yet.</p>}
            {thread.messages.map((m) => (
              <div key={m.id}>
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
    </details>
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
    <form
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
        Message
        <textarea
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
      <button type="submit" disabled={!text.trim() || busy}>
        {busy ? "Sending…" : failed ? "Retry" : "Send message"}
      </button>
    </form>
  );
}
