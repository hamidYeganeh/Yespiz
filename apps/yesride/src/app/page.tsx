"use client";
import Shifts from "./shifts";
import { useEffect, useState, type FormEvent } from "react";

type Application = {
  id: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  reason?: string;
  name: string;
  vehicleType: string;
  model?: string;
  plate?: string;
  note?: string;
};
type Session = {
  token: string;
  state: Application["status"] | "APPLY" | "SUSPENDED";
  accountId: string;
};
const base =
  process.env.NEXT_PUBLIC_YESPIZ_API_URL ||
  (process.env.NODE_ENV === "development"
    ? "http://localhost:7030/api/v1"
    : "/api/v1");
async function api<T>(
  path: string,
  body?: unknown,
  token?: string,
  key?: string,
  method = body ? "POST" : "GET",
): Promise<T> {
  const res = await fetch(base + "/courier/" + path, {
    method,
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
    headers: {
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(key ? { "Idempotency-Key": key } : {}),
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw Error(String(res.status));
  return res.json();
}
export default function Home() {
  const [phone, setPhone] = useState("");
  const [challenge, setChallenge] = useState("");
  const [resendAt,setResendAt]=useState(0);
  const [seconds,setSeconds]=useState(0);
  useEffect(()=>{
    if(!challenge)return;
    const timer=setInterval(()=>{
      const left=Math.max(0,Math.ceil((resendAt-Date.now())/1000));
      setSeconds(left);
      if(!left)clearInterval(timer);
    },1000);
    return ()=>clearInterval(timer);
  },[challenge,resendAt]);
  const [session, setSession] = useState<Session>();
  const [application, setApplication] = useState<Application>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const state = application?.status ?? session?.state;
  const formVisible = state === "APPLY" || state === "REJECTED";
  useEffect(()=>{
    if(!session || state!=="PENDING")return;
    let active=true;
    async function check(token:string){
      if(document.hidden)return;
      try{
        const result=await api<Application>("account/application",undefined,token);
        if(active&&result.status!=="PENDING")setApplication(result);
      }catch{
        // Manual refresh remains available on a transient connection failure.
      }
    }
    const poll=()=>void check(session.token);
    const timer=setInterval(poll,15000);
    window.addEventListener("focus",poll);
    return ()=>{active=false;clearInterval(timer);window.removeEventListener("focus",poll)};
  },[session,state]);
  function clear() {
    setSession(undefined);
    setApplication(undefined);
    setPhone("");
    setChallenge("");
  }
  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (e) {
      const status = e instanceof Error ? e.message : "";
      if (session && status === "401") clear();
      setError(
        (
          {
            401: "Your code or session is invalid. Please try again.",
            429: "Please wait before requesting another code.",
            503: "SMS or server unavailable. Please try again later.",
            409: "Application already submitted. Check your status.",
            422: "Please check your details.",
          } as Record<string, string>
        )[status] || "Unable to connect. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function send() {
    const data = await api<{ challengeId: string; resendAt:string }>("auth/otp", { phone });
    const next=Date.parse(data.resendAt);
    setResendAt(next);
    setSeconds(Math.max(0,Math.ceil((next-Date.now())/1000)));
    setChallenge(data.challengeId);
  }
  async function refresh(token: string) {
    setApplication(
      await api<Application>("account/application", undefined, token),
    );
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    void run(async () => {
      if (!session) {
        if (!challenge) return send();
        const { verificationToken } = await api<{ verificationToken: string }>(
          "auth/otp/confirm",
          { phone, challengeId: challenge, otp: values.otp },
        );
        setChallenge("");
        const result = await api<Session>("auth/sign-in", {
          phone,
          verificationToken,
        });
        setSession(result);
        if (result.state === "PENDING" || result.state === "REJECTED")
          await refresh(result.token);
      } else if (formVisible) {
        setApplication(
          await api<Application>(
            "auth/sign-up",
            values,
            session.token,
            crypto.randomUUID(),
          ),
        );
      }
    });
  }
  return (
    <main>
      <header>
        <strong>
          yes<span>ride</span>
        </strong>
        {session && (
          <button
            className="text"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await api("auth/sign-out", {}, session.token);
                clear();
              })
            }
          >
            Sign out
          </button>
        )}
      </header>
      <section>
        <div className="road" aria-hidden="true">
          <svg viewBox="0 0 320 100" fill="none">
            <path
              d="M-20 76H72Q90 76 90 58V42Q90 24 108 24H200Q218 24 218 42V58Q218 76 236 76H350"
              stroke="currentColor"
              strokeWidth="18"
            />
            <circle
              cx="150"
              cy="24"
              r="15"
              fill="#fd663d"
              stroke="#fff"
              strokeWidth="5"
            />
          </svg>
        </div>
        <small>COURIER · {session ? phone : "YESPIZ"}</small>
        <h1>
          {!session
            ? challenge
              ? "Check your SMS"
              : "Ride with us"
            : formVisible
              ? "Your application"
              : state === "PENDING"
                ? "Under review"
                : state === "SUSPENDED"
                  ? "Access paused"
                  : "You’re approved"}
        </h1>
        {error && <p role="alert">{error}</p>}
        <fieldset disabled={busy}>
          <form onSubmit={submit} key={application ? application.id+state : (state || challenge)}>
            {!session ? (
              !challenge ? (
                <>
                  <p>Sign in or apply using your mobile number.</p>
                  <label>
                    Mobile number
                    <input
                      required
                      type="tel" pattern="[+][1-9][0-9]{6,14}"
                      autoComplete="tel"
                      placeholder="+43 664 1234567"
                      value={phone}
                      onChange={(e) =>
                        setPhone(e.target.value.replace(/[\s()-]/g, ""))
                      }
                    />
                  </label>
                  <button>Send SMS code</button>
                </>
              ) : (
                <>
                  <p>Enter the six-digit code sent to {phone}.</p>
                  <label>
                    SMS code
                    <input
                      required
                      name="otp"
                      inputMode="numeric"
                      pattern="[0-9]{6}"
                      maxLength={6}
                      autoComplete="one-time-code"
                    />
                  </label>
                  <button>Verify number</button>
                  <button
                    className="text"
                    type="button"
                    disabled={seconds>0}
                    onClick={() => void run(send)}
                  >
                    {seconds ? "Resend in "+seconds+"s" : "Resend code"}
                  </button>
                  <button
                    className="text"
                    type="button"
                    onClick={() => setChallenge("")}
                  >
                    Change number
                  </button>
                </>
              )
            ) : formVisible ? (
              <>
                {application?.reason && (
                  <p>Changes requested · {application.reason}</p>
                )}
                <label>
                  Full name
                  <input
                    name="name"
                    required
                    maxLength={100}
                    pattern=".*\S.*"
                    defaultValue={application?.name}
                  />
                </label>
                <label>
                  Vehicle
                  <select
                    name="vehicleType"
                    defaultValue={application?.vehicleType}
                  >
                    <option value="bicycle">Bicycle</option>
                    <option value="ebike">E-bike</option>
                    <option value="scooter">Scooter</option>
                    <option value="car">Car</option>
                  </select>
                </label>
                <label>
                  Model (optional)
                  <input name="model" maxLength={500} defaultValue={application?.model} />
                </label>
                <label>
                  License plate (optional)
                  <input name="plate" maxLength={500} defaultValue={application?.plate} />
                </label>
                <label>
                  Note (optional)
                  <textarea name="note" maxLength={500} defaultValue={application?.note} />
                </label>
                <button>Submit for review</button>
              </>
            ) : state === "PENDING" ? (
              <>
                <p>
                  Yespiz is reviewing your application. Restaurants can invite
                  you once you’re approved.
                </p>
                <button
                  type="button"
                  onClick={() => void run(() => refresh(session.token))}
                >
                  Check status
                </button>
              </>
            ) : state === "SUSPENDED" ? (
              <p>Contact Yespiz support to review your account.</p>
            ) : (
              <>
                <p>
                  Share your courier ID with a restaurant to receive a fleet
                  invitation.
                </p>
                <code>{session.accountId}</code>
              </>
            )}
          </form>
          {session && state === "APPROVED" && <Fleet token={session.token} />}
        </fieldset>
      </section>
    </main>
  );
}
type Link = {
  id: string;
  restaurantName: string;
  status: string;
  version: number;
};
type Profile = {
  name: string;
  model?: string;
  vehicleType?: string;
  plate?: string;
  complete: boolean;
};
function Fleet({ token }: { token: string }) {
  const [links, setLinks] = useState<Link[]>([]);
  const [profile, setProfile] = useState<Profile>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [revision, reload] = useState(0);
  useEffect(() => {
    let current = true;
    Promise.all([
      api<Profile>("profile", undefined, token),
      api<Link[]>("restaurants/memberships", undefined, token),
    ])
      .then(([p, list]) => {
        if (current) {
          setProfile(p);
          setLinks(list);
          setError("");
        }
      })
      .catch(() => {
        if (current) setError("Unable to load your profile and invitations.");
      });
    return () => {
      current = false;
    };
  }, [token, revision]);
  async function send(path: string, body: object, put = false) {
    setLoading(true);
    try {
      await api(path, body, token, crypto.randomUUID(), put ? "PUT" : "POST");
      reload((v) => v + 1);
    } catch {
      setError("Could not save your changes. Refresh and try again.");
    } finally {
      setLoading(false);
    }
  }
  return (
    <fieldset disabled={loading}>
      <Shifts token={token} api={api}/>
      <h2>Restaurant invitations</h2>
      {error && <p role="alert">{error}</p>}
      {profile && !links.length && <p>No invitations yet.</p>}
      {links.map((link) => (
        <article key={link.id}>
          <b>{link.restaurantName}</b>
          <p>{link.status}</p>
          {["ACTIVE","SUSPENDED","INCOMPLETE"].includes(link.status) && (
            <button className="text" onClick={()=>{
              if(window.confirm("Leave the fleet of "+link.restaurantName+"? You will need a new invitation to rejoin."))
                void send("restaurants/memberships/"+link.id+"/leave",{expectedVersion:link.version});
            }}>Leave fleet</button>
          )}
          {link.status === "INVITED" && (
            <>
              <button
                onClick={() =>
                  void send("invitations/" + link.id + "/accept", {
                    expectedVersion: link.version,
                  })
                }
              >
                Accept invitation
              </button>
              <button
                className="text"
                onClick={() =>
                  void send("invitations/" + link.id + "/decline", {
                    expectedVersion: link.version,
                  })
                }
              >
                Decline
              </button>
            </>
          )}
        </article>
      ))}
      <button className="text" onClick={() => reload((v) => v + 1)}>
        Refresh
      </button>
      {profile && (
        <details open={!profile.complete}>
          <summary>Courier profile</summary>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send(
                "profile",
                Object.fromEntries(new FormData(e.currentTarget)),
                true,
              );
            }}
          >
            <label>
              Name
              <input name="name" required defaultValue={profile.name} />
            </label>
            <label>
              Vehicle
              <input
                name="vehicleType"
                required
                defaultValue={profile.vehicleType}
              />
            </label>
            <label>
              Model
              <input name="model" maxLength={500} defaultValue={profile.model} />
            </label>
            <label>
              License plate
              <input name="plate" maxLength={500} defaultValue={profile.plate} />
            </label>
            <button>Save profile</button>
          </form>
        </details>
      )}
    </fieldset>
  );
}
