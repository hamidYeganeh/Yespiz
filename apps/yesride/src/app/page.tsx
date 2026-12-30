"use client";
import { VehicleChoice } from "../shared/choice";
import { Link as UiLink } from "@heroui/react";
import {Input as RideInput,Button as RideButton,Form as RideForm,TextArea as RideTextArea} from "@heroui/react";

import { Capacitor } from "@capacitor/core";
import { Ride } from "../features/shell/ride";
import { clearLocalOffer } from "../features/account/alerts";
import { Privacy } from "../features/account/privacy";
import { Button } from "@heroui/react";
import { ArrowLeft, Eye, EyeOff } from "lucide-react";
import { Code, Art, Fleet } from "../shared/elements";
import { PageTransition } from "../shared/page-transition";
import { api } from "../shared/api";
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
function Secret({
  label,
  invalid,
  change,
  fresh = false,
}: {
  label: string;
  invalid: boolean;
  change: (v: string) => void;
  fresh?: boolean;
}) {
  const [visible, reveal] = useState(false);
  return (
    <div className="secret">
      <RideInput
        required
        type={visible ? "text" : "password"}
        autoComplete={fresh ? "new-password" : "current-password"}
        aria-label={label}
        placeholder={label}
        aria-invalid={invalid}
        maxLength={1024}
        onChange={(e) => change(e.target.value)}
      />
      <RideButton variant="ghost"
        type="button"
        className="text"
        aria-label={visible ? "Hide password" : "Show password"}
        onPress={() => reveal(!visible)}
      >
        {visible ? <EyeOff size={17} /> : <Eye size={17} />}
      </RideButton>
    </div>
  );
}
export default function Home() {
  const [mode, choose] = useState<"phone" | "password" | "reset" | "new">(
    "phone",
  );
  const [proof, saveProof] = useState(""),
    [password, enter] = useState(""),
    [repeat, confirm] = useState(""),
    [trouble, report] = useState(false);
  const mismatch = !!repeat && repeat !== password;
  function switchMode(next: typeof mode) {
    choose(next);
    saveProof("");
    setChallenge("");
    setOtp("");
    setError("");
    enter("");
    confirm("");
  }
  const [otp, setOtp] = useState("");
  const [offline, disconnect] = useState(false);
  useEffect(() => {
    const update = () => {
      disconnect(!navigator.onLine);
      if (!navigator.onLine) setOtp("");
    };
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  const [upgrade, setUpgrade] = useState<string>();
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let alive = true;
    void api<{ minimum: number; url?: string }>("release")
      .then((info) => {
        if (
          alive &&
          info.url?.startsWith("https://") &&
          info.minimum > Number(process.env.NEXT_PUBLIC_YESRIDE_BUILD || 3)
        )
          setUpgrade(info.url);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)");
    function sync() {
      const root = document.documentElement;
      const mode = localStorage.getItem("ride-theme") || "system";
      root.dataset.theme = mode;
      root.classList.toggle(
        "dark",
        mode === "dark" || (mode === "system" && media.matches),
      );
      root.dataset.size = localStorage.getItem("ride-size") || "normal";
      root.dataset.motion = localStorage.getItem("ride-motion") || "on";
    }
    sync();
    media.addEventListener("change", sync);
    window.addEventListener("ride-settings", sync);
    return () => {
      media.removeEventListener("change", sync);
      window.removeEventListener("ride-settings", sync);
    };
  }, []);
  const [touched, touch] = useState(false);
  const [phone, setPhone] = useState("");
  const validPhone = /^\+[1-9]\d{6,14}$/.test(phone);
  const [challenge, setChallenge] = useState("");
  const [resendAt, setResendAt] = useState(0);
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!challenge) return;
    const timer = setInterval(() => {
      const left = Math.max(0, Math.ceil((resendAt - Date.now()) / 1000));
      setSeconds(left);
      if (!left) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [challenge, resendAt]);
  const [session, setSession] = useState<Session>();
  const [application, setApplication] = useState<Application>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const state = application?.status ?? session?.state;
  const formVisible = state === "APPLY" || state === "REJECTED";
  useEffect(() => {
    if (!session || state !== "PENDING") return;
    let active = true;
    async function check(token: string) {
      if (document.hidden) return;
      try {
        const result = await api<Application>(
          "account/application",
          undefined,
          token,
        );
        if (active && result.status !== "PENDING") setApplication(result);
      } catch {
        // Manual refresh remains available on a transient connection failure.
      }
    }
    const poll = () => void check(session.token);
    const timer = setInterval(poll, 15000);
    window.addEventListener("focus", poll);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("focus", poll);
    };
  }, [session, state]);
  function clear() {
    localStorage.removeItem("ride-alerts");
    clearLocalOffer();
    switchMode("phone");
    setSession(undefined);
    setApplication(undefined);
    setPhone("");
    touch(false);
    setError("");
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
      if (!session && status !== "CATALOG_ONLY" && !/^\d{3}$/.test(status) && navigator.onLine) report(true);
      setError(
        (
          {
            401:
              mode === "password"
                ? "Incorrect number or password. Try SMS instead."
                : "Your code or session is invalid. Please try again.",
            429: "Too many attempts. Please try again later.",
            503: "SMS or server unavailable. Please try again later.",
            CATALOG_ONLY: "Courier sign-in is unavailable until deliveries open.",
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
    const data = await api<{ challengeId: string; resendAt: string }>(
      "auth/otp",
      { phone },
    );
    const next = Date.parse(data.resendAt);
    setResendAt(next);
    setSeconds(Math.max(0, Math.ceil((next - Date.now()) / 1000)));
    setOtp("");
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
        let credentials: object;
        if (mode === "new")
          credentials = {
            phone,
            verificationToken: proof,
            newPassword: password,
          };
        else if (mode === "password") credentials = { phone, password };
        else {
          if (!challenge) return send();
          const { verificationToken } = await api<{
            verificationToken: string;
          }>("auth/otp/confirm", {
            phone,
            challengeId: challenge,
            otp: values.otp,
          });
          if (mode === "reset") {
            switchMode("new");
            saveProof(verificationToken);
            return;
          }
          credentials = { phone, verificationToken };
        }
        const result = await api<Session>("auth/sign-in", credentials);
        switchMode("phone");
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

  const logout = () =>
    void run(async () => {
      await api("auth/sign-out", {}, session!.token);
      clear();
    });
  if (session && state === "APPROVED")
    return (
      <Ride
        accountId={session.accountId}
        phone={phone}
        token={session.token}
        logout={logout}
        expired={clear}
        authError={error}
      />
    );
  if (offline && !session)
    return (
      <main className="shell empty-art edge">
        <Art name="offline" />
        <h2>You’re offline</h2>
        <p>Reconnect to sign in to YesRide.</p>
        <RideButton variant="ghost" className="ink" onPress={() => disconnect(!navigator.onLine)}>
          Try again
        </RideButton>
      </main>
    );
  if (trouble && !session)
    return (
      <main className="shell empty-art edge">
        <Art name="blocked" />
        <h2>Connection interrupted</h2>
        <p>
          Check your network. If you use a VPN, try reconnecting without it.
        </p>
        <RideButton variant="ghost"
          className="ink"
          onPress={() => {
            report(false);
            setError("");
          }}
        >
          Try again
        </RideButton>
      </main>
    );
  if (upgrade && !session)
    return (
      <main className="shell empty-art edge">
        <Art name="update" />
        <h1>Update YesRide</h1>
        <p>
          This build is no longer supported. Install the latest version to
          continue.
        </p>
        <UiLink data-yp-control="" className="ink" href={upgrade} rel="noreferrer" target="_blank">
          Get the update ↗
        </UiLink>
      </main>
    );
  return (
    <main className="shell auth courier-shell">
      <div aria-hidden className="skyline" />
      <video className="splash launch-film" preload="auto" muted autoPlay playsInline aria-hidden="true" src="/launch.mp4" />
      <PageTransition
        pageKey={state || challenge || mode}
        effect="slide"
        className="auth-page"
      >
        <section
          className="login-card"
          data-mode={session ? "account" : challenge ? "otp" : "phone"}
        >
          {!session && !challenge && mode === "phone" && (
            <div className="ride-welcome" aria-hidden><Fleet /></div>
          )}
          {session && (
            <RideButton variant="ghost" className="leave" type="button" onPress={logout}>
              <ArrowLeft size={16} />
              Sign out
            </RideButton>
          )}
          {!session && (challenge || mode !== "phone") && (
            <RideButton variant="ghost"
              className="leave"
              type="button"
              onPress={() => {
                switchMode("phone");
              }}
            >
              <ArrowLeft size={15} /> Back
            </RideButton>
          )}
          <div className="brand">
            yes<span>ride</span>
          </div>
          <h1>
            {!session
              ? mode === "new"
                ? "Create a password"
                : mode === "reset"
                  ? "Reset password"
                  : mode === "password"
                    ? "Sign in to YesRide"
                    : challenge
                      ? "Check your SMS"
                      : "Sign in to YesRide"
              : formVisible
                ? "Your application"
                : state === "PENDING"
                  ? "Under review"
                  : state === "SUSPENDED"
                    ? "Access paused"
                    : "You’re approved"}
          </h1>
          {state === "PENDING" && <Art name="phone" />}
          {state === "SUSPENDED" && <Art name="blocked" />}
          {error && session && <p role="alert">{error}</p>}
          <fieldset disabled={busy}>
            <RideForm
              onSubmit={submit}
              key={application ? application.id + state : state || challenge}
            >
              {!session ? (
                mode === "new" || mode === "password" ? (
                  <>
                    <span>
                      {mode === "new"
                        ? "8+ characters with a capital, lowercase letter and number."
                        : "Enter your password"}
                    </span>
                    <Secret
                      label={mode === "new" ? "New password" : "Password"}
                      fresh={mode === "new"}
                      invalid={mismatch || !!error}
                      change={(v) => {
                        enter(v);
                        setError("");
                      }}
                    />
                    {mode === "new" ? (
                      <Secret
                        fresh
                        label="Repeat password"
                        invalid={mismatch}
                        change={(v) => {
                          confirm(v);
                          setError("");
                        }}
                      />
                    ) : (
                      <RideButton variant="ghost"
                        className="text secondary-login"
                        type="button"
                        onPress={() =>
                          void run(async () => {
                            switchMode("reset");
                            await send();
                          })
                        }
                      >
                        Set or reset password
                      </RideButton>
                    )}
                    {(error || mismatch) && (
                      <p role="alert">{error || "Passwords don’t match."}</p>
                    )}
                    <div className="actions">
                      {mode === "password" && (
                        <RideButton variant="ghost"
                          className="text"
                          type="button"
                          onPress={() =>
                            void run(async () => {
                              switchMode("phone");
                              await send();
                            })
                          }
                        >
                          Use SMS
                        </RideButton>
                      )}
                      <Button
                        className="primary"
                        type="submit"
                        isDisabled={
                          busy ||
                          !!error ||
                          !password ||
                          (mode === "new" &&
                            (!/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/.test(
                              password,
                            ) ||
                              repeat !== password))
                        }
                      >
                        {mode === "new" ? "Save and sign in" : "Sign in"}
                      </Button>
                    </div>
                  </>
                ) : !challenge ? (
                  <>
                    <label>
                      Enter your mobile number
                      <RideInput
                        required
                        type="tel"
                        inputMode="tel"
                        aria-describedby={error || (touched && !validPhone) ? "phone-error" : undefined}
                        pattern="[+][1-9][0-9]{6,14}"
                        autoComplete="tel"
                        placeholder="+43 664 1234567"
                        value={phone}
                        aria-invalid={!!error || (touched && !validPhone)}
                        onBlur={() => touch(!!phone)}
                        onChange={(e) => {
                          setPhone(e.target.value.replace(/[\s()-]/g, ""));
                          setError("");
                        }}
                      />
                    </label>
                    {(error || (touched && !validPhone)) && (
                      <p id="phone-error" role="alert">
                        {error || (!phone.startsWith("+")
                          ? "Include the country code, e.g. +43."
                          : !/^\+[1-9]\d*$/.test(phone)
                            ? "Use + followed by a country code and digits only."
                            : phone.length < 8
                              ? "This number is too short. Enter the full mobile number."
                              : "This number is too long. Use at most 15 digits.")}
                      </p>
                    )}
                    <Button
                      className="primary"
                      type="submit"
                      isDisabled={busy || !validPhone}
                    >
                      {busy ? "Sending…" : "Send SMS code"}
                    </Button>
                    <RideButton variant="ghost"
                      className="text secondary-login"
                      type="button"
                      isDisabled={!validPhone}
                      onPress={() => switchMode("password")}
                    >
                      Use a password
                    </RideButton>
                  </>
                ) : (
                  <>
                    <Code
                      name="otp"
                      label={"Enter the code sent to " + phone}
                      invalid={!!error}
                      change={(v) => {
                        setOtp(v);
                        setError("");
                      }}
                    />
                    {error && <p role="alert">{error}</p>}
                    <RideButton variant="ghost"
                      className="text resend"
                      type="button"
                      isDisabled={seconds > 0}
                      onPress={() => void run(send)}
                    >
                      {seconds ? "Resend in " + seconds + "s" : "Resend code"}
                    </RideButton>
                    <div className="actions">
                      <RideButton variant="ghost"
                        type="button"
                        className="text"
                        onPress={() => {
                          switchMode("phone");
                        }}
                      >
                        Change number
                      </RideButton>
                      <Button
                        className="primary"
                        type="submit"
                        isDisabled={busy || !!error || otp.length !== 6}
                      >
                        {mode === "reset" ? "Verify code" : "Verify number"}
                      </Button>
                    </div>
                  </>
                )
              ) : formVisible ? (
                <>
                  {application?.reason && (
                    <p>Changes requested · {application.reason}</p>
                  )}
                  <label>
                    Full name
                    <RideInput
                      name="name"
                      required
                      maxLength={100}
                      pattern=".*\S.*"
                      defaultValue={application?.name}
                    />
                  </label>
                  <VehicleChoice initial={application?.vehicleType} />
                  <label>
                    Model (optional)
                    <RideInput
                      name="model"
                      maxLength={500}
                      defaultValue={application?.model}
                    />
                  </label>
                  <label>
                    License plate (optional)
                    <RideInput
                      name="plate"
                      maxLength={500}
                      defaultValue={application?.plate}
                    />
                  </label>
                  <label>
                    Note (optional)
                    <RideTextArea
                      name="note"
                      maxLength={500}
                      defaultValue={application?.note}
                    />
                  </label>
                  <RideButton type="submit" variant="ghost">Submit for review</RideButton>
                </>
              ) : state === "PENDING" ? (
                <>
                  <p>
                    Yespiz is reviewing your application. Restaurants can invite
                    you once you’re approved.
                  </p>
                  <RideButton variant="ghost"
                    type="button"
                    onPress={() => void run(() => refresh(session.token))}
                  >
                    Check status
                  </RideButton>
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
            </RideForm>
          </fieldset>
          <Privacy token={session?.token} />
        </section>
      </PageTransition>
    </main>
  );
}
