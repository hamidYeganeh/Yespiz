"use client";
import { Button as UiButton, Form as UiForm } from "@heroui/react";
import { Social } from "./social";
import { AnimatedTitle } from "@/components/ui/animated-title";

import { signInReturn, withSignInReturn } from "@/lib/sign-in-return";
import { importGuestCheckout } from "../payment/cart";
import { rememberAppEntry, storageBlocked } from "@/lib/app-entry";
import { Button, Input, Label, TextField } from "@heroui/react";
import { BackIcon } from "@/shared/icons/back-icon";
import { ArrowRight, Mail } from "lucide-react";
import { PizzaSteam } from "../shared-ui/pizza-steam";
import { BottomSheet } from "@/components/ui/xevrion-stacked-drawer";
import { PasswordInput, PasswordStep } from "./password-step";
import { useRouter } from "next/navigation";
import { useLocale } from "next-intl";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { BrandLogo } from "../shared-ui/brand-logo";
import { sileo } from "sileo";
import { api, ApiFailure, acceptSession, validContactPhone, type Challenge, type Session, type Proof } from "./actions";
import { AddressPin } from "../profile/address-pin";
import { validPoint, type Point } from "../profile/delivery-area";
import { OneTimeCode } from "./OneTimeCode";
import { LaunchArtwork } from "../launch/launch-artwork";
import { useLaunchReady } from "../launch/use-launch-ready";
import "../../app/launch/launch-screen.css";
import "../../app/auth/auth.css";
import { holdCodePhase } from "@/components/ui/split-field";

const routes = {
  welcome: "/auth/",
  email: "/auth/sign-up/",
  signin: "/auth/sign-in/",
  forgot: "/auth/forgot-password/",
};
type Entry = keyof typeof routes;
type Step = Entry | "verify" | "recover" | "location" | "reset";
const emailDraftKey = "yespiz-auth-email-draft";
// Size the same drawer to each form as the user moves between steps.
function AuthSheetBody({ page, children }: { page: string; children: ReactNode }) {
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const form = body.current!;
    const wrapper = form.parentElement!;
    // Let the drawer measure its natural height before showModal makes it visible.
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.height) wrapper.style.height = entry.contentRect.height + "px";
    });
    observer.observe(form);
    return () => observer.disconnect();
  }, []);
  return <div className="auth-sheet-size">
    <div ref={body}><div key={page} className="auth-sheet-step">{children}</div></div>
  </div>;
}

export default function AuthFlow({ oauthFailed = false, initialStep = "welcome", skipIntro = false }: {
  oauthFailed?: boolean; initialStep?: Entry; skipIntro?: boolean;
}) {
  const router = useRouter();
  const german = useLocale().startsWith("de");
  const challenge = useRef("");
  const verificationToken = useRef("");
  const [step, setStep] = useState<Step>(initialStep === "signin" ? "email" : initialStep);
  const verifying = step === "verify" || step === "recover";
  const returning = skipIntro || oauthFailed || initialStep !== "welcome";
  const ready = useLaunchReady(returning);
  useEffect(() => {
    // Warm the catalog while the welcome screen is visible.
    router.prefetch("/");
  }, [router]);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [point, setPoint] = useState<Point>();
  const [street, setStreet] = useState("");
  const [phone, setPhone] = useState("");
  const [invitationCode, setInvitationCode] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [phase, setPhase] = useState<"type" | "check" | "ok" | "no">("type");
  const [code, setCode] = useState("");
  useEffect(() => {
    if (oauthFailed) sileo.error({ title: german ? "Die Anmeldung wurde abgebrochen oder ist fehlgeschlagen." :
      "Sign-in was cancelled or could not be completed." });
  }, [oauthFailed, german]);
  useEffect(() => {
    let existing = "";
    try { existing = sessionStorage.getItem(emailDraftKey) ?? ""; } catch { /* Optional draft. */ }
    // A direct password link needs a known email before it can show the password field.
    const resumeSignin = initialStep === "signin" && !!existing;
    if (initialStep === "signin" && !resumeSignin) {
      window.history.replaceState({ authDepth: history.state?.authDepth ?? 0, authStep: "email" },
        "", withSignInReturn(routes.email, signInReturn()));
    }
    if (!existing) return;
    const frame = requestAnimationFrame(() => {
      setEmail(current => current || existing);
      if (resumeSignin) setStep("signin");
    });
    return () => cancelAnimationFrame(frame);
  }, [initialStep]);
  const [busy, setBusy] = useState(false);
  const [requestError, setRequestError] = useState("");
  const [notice, setNotice] = useState("");
  const requesting = useRef(false);
  const verificationId = useRef(0);
  const sheet = useRef<{ close: () => void }>(null);
  const dismissing = useRef(false);
  const signedInDestination = useRef<string | null>(null);
  function show(next: Step) {
    verificationId.current++;
    setLoginPassword("");
    setCode("");
    setPhase("type");
    setRequestError("");
    setNotice("");
    if (next === "welcome" || next === "email") { setName(""); setPhone(""); setInvitationCode(""); setPoint(undefined); setStreet(""); }
    setStep(next);
  }
  function move(next: Step) {
    if (next === step) return;
    const url = next in routes ? withSignInReturn(routes[next as Entry], signInReturn()) : location.href;
    try { sessionStorage.setItem(emailDraftKey, email.trim()); } catch { /* Optional draft. */ }
    const depth = history.state?.authDepth ?? 0;
    if (next === "location" || next === "reset") {
      // Don't return to a consumed verification code.
      window.history.replaceState({ authDepth: depth, authStep: next }, "", url);
    } else {
      window.history.pushState({ authDepth: depth + 1, authStep: next }, "", url);
    }
    show(next);
  }
  const restore = useEffectEvent(() => {
    if (signedInDestination.current) {
      const destination = signedInDestination.current;
      signedInDestination.current = null;
      router.replace(destination);
      return;
    }
    const path = location.pathname.replace(/\/$/, "") + "/";
    const entry = (Object.keys(routes) as Entry[]).find(key => routes[key] === path) ??
      (path === "/auth/methods/" ? "welcome" : null);
    if (!entry) return;
    if (dismissing.current) {
      dismissing.current = false;
      if (entry !== "welcome") {
        window.history.replaceState(null, "", withSignInReturn(routes.welcome, signInReturn()));
      }
      return;
    }
    if (entry === "welcome" && sheet.current) {
      sheet.current.close();
      return;
    }
    const restored = window.history.state?.authStep;
    const transient = restored === "verify" || restored === "recover" || restored === "location" || restored === "reset";
    if (entry === "signin" && !email.trim()) return show("email");
    if (restored === "location" || restored === "reset") return show("email");
    show(transient && email ? restored : entry);
  });
  useEffect(() => {
    const onPop = () => restore();
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  function closeEmail() {
    const depth = history.state?.authDepth ?? 0;
    show("welcome");
    if (depth) {
      // Dismiss the whole stack, even when closing from a nested form.
      dismissing.current = true;
      window.history.go(-depth);
    } else if (!["/auth/", "/auth/methods/"].includes(location.pathname)) {
      window.history.replaceState(null, "", withSignInReturn(routes.welcome, signInReturn()));
    }
  }
  function goBack() {
    if (history.state?.authDepth) {
      window.history.back();
      return;
    }
    // A deep link has no preceding auth screen in this tab.
    const previous = step === "forgot" && email.trim() ? "signin" : "email";
    window.history.replaceState(null, "", withSignInReturn(routes[previous], signInReturn()));
    show(previous);
  }
  async function request(operation: () => Promise<void>) {
    if (storageBlocked()) {
      setRequestError(german ? "Aktiviere den Websitespeicher für die Anmeldung oder fahre als Gast fort." : "Allow site storage to sign in, or continue as a guest.");
      return;
    }
    if (requesting.current) return;
    requesting.current = true;
    setBusy(true);
    setRequestError("");
    try {
      await operation();
    } catch (error) {
      if (error instanceof ApiFailure && error.code === "CATALOG_ONLY") {
        setRequestError(german
          ? "Die Anmeldung ist noch nicht verfügbar. Du kannst die Speisekarte als Gast ansehen."
          : "Sign-in is not available yet. You can browse the menu as a guest.");
      } else if(error instanceof ApiFailure && error.code==="INVALID_INVITATION"){
        setRequestError(german?"Einladungscode ungültig. Bitte korrigieren oder entfernen.":"Invalid invitation code. Correct it or leave it blank.");
      }else setRequestError(german
        ? "Die Anfrage konnte nicht abgeschlossen werden. Versuche es erneut."
        : "Could not complete the request. Please try again.");
    } finally {
      requesting.current = false;
      setBusy(false);
    }
  }
  const pendingIdentity=useRef<{email:string;linkToken:string}|null>(null);
  async function completeMember(){
    const link=pendingIdentity.current;
    pendingIdentity.current=null;
    if(link&&link.email===email.trim().toLowerCase()){
      try{await api("account/auth/social/link",{linkToken:link.linkToken})}
      catch{window.alert(german?"Konto nicht verknüpft. Anmeldung mit E-Mail bleibt möglich.":"Could not link provider. Email sign-in is still available.")}
    }
    finish();
  }
  async function sendCode(target: "verify" | "recover",address=email.trim()) {
    const result = await api<Challenge>("account/auth/otp", {email:address, purpose:target === "recover" ? "password-reset" : "continue"});
    challenge.current = result.challengeId;
    setCode("");
    setPhase("type");
    if (target === step) setNotice(german ? "Code gesendet" : "Code sent");
    else move(target);
  }
  function issueCode(target: "verify" | "recover") {
    void request(() => sendCode(target));
  }
  function finish(mode: "member" | "guest" = "member") {
    rememberAppEntry(mode);
    const issue = mode === "member" ? importGuestCheckout() : undefined;
    if (issue === "unavailable") {
      window.alert(german ? "Übertragung fehlgeschlagen. Bitte versuche es an der Kasse erneut." : "Could not transfer your guest basket. Retry at checkout.");
    } else if (issue === "limit") {
      window.alert(german ? "Der Gastwarenkorb bleibt separat gespeichert. Bitte prüfe die Mengen." : "Your guest basket is saved separately. Please check the quantities.");
    }
    try { sessionStorage.removeItem(emailDraftKey); } catch { /* Optional draft. */ }
    const destination = signInReturn() || "/";
    const depth = history.state?.authDepth ?? 0;
    // Replace the entry screen, so Back cannot reopen an already verified form.
    if (depth > 0 && depth < history.length) {
      signedInDestination.current = destination;
      history.go(-depth);
    } else {
      router.replace(destination);
    }
  }
  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const deliveryValid = name.trim().length > 0 && street.trim().length > 0 && validPoint(point) && (!phone.trim() || validContactPhone(phone));
  const stepContent = {
    email: { title: german ? "Mit E-Mail fortfahren" : "Continue with email", detail: "" },
    signin: { title: german ? "Passwort eingeben" : "Enter your password", detail: email.trim() },
    recover: { title: german ? "Code zum Zurücksetzen" : "Password reset code", detail: german ? "Gib den Code aus deiner E-Mail ein." : "Enter the code from your email." },
    verify: { title: german ? "Bestätigungscode" : "Verification code", detail: german ? "Gib den Code aus deiner E-Mail ein." : "Enter the code from your email." },
    location: { title: german ? "Wohin liefern wir?" : "Where should we deliver?", detail: german ? "Markiere den Eingang auf der Karte." : "Mark your entrance on the map." },
    forgot: { title: german ? "Passwort vergessen" : "Forgot password", detail: german ? "Gib deine E-Mail-Adresse ein, um einen Code anzufordern." : "Enter your account email to request a reset code." },
    reset: { title: german ? "Neues Passwort festlegen" : "Set a new password", detail: german ? "Wähle ein neues Passwort für dein Konto." : "Choose a new password for your account." },
  };
  const content = step === "welcome" ? null : stepContent[step];
  if (!ready) return <LaunchArtwork animate />;
  return <main className="auth-shell">
    <section className="intro-stage auth-screen auth-landing" data-step="welcome"
        data-intro={returning ? "ready" : "reveal"}>
        <div className="welcome-pizza" aria-hidden="true">
          <PizzaSteam scene="intro" active={!content} />
        </div>
        <div className="welcome-art" aria-hidden="true"><span /></div>
        <BrandLogo className="intro-mark" />
        <div className="welcome-copy">
          <AnimatedTitle delay={returning ? 120 : 180}>Say Yes to Pizza</AnimatedTitle>
          <p>{german
            ? <>Ein Hauch von Mehl, ein Funke Glut,<br />ein Stück Pizza tut so gut.</>
            : <>A little fire, a little flour,<br />a slice of joy at any hour.</>}</p>
        </div>
        <div className="auth-options">
          <div className="welcome-heading">
            <h2>{german ? "Willkommen" : "Welcome"}</h2>
            <p>{german ? "Melde dich an oder erstelle ein Konto." : "Sign in or create an account."}</p>
          </div>
          <Button className="auth-primary" aria-haspopup="dialog" aria-expanded={!!content} onPress={() => move("email")}>
            <Mail aria-hidden /> {german ? "Mit E-Mail fortfahren" : "Continue with email"}
          </Button>
          {step==="welcome"&&<Social de={german} onToken={data=>void request(async()=>{
            const result=await api<Session|{email:string;linkToken:string}>("account/auth/social",data);
            if("account" in result){acceptSession(result);finish();return}
            pendingIdentity.current=result;
            setEmail(result.email);
            await sendCode("verify",result.email);
          })}/>}
          {step==="welcome"&&requestError&&<p role="alert">{requestError}</p>}
          <Button className="welcome-guest" variant="ghost" onPress={() => finish("guest")}>
            {german ? "Als Gast fortfahren" : "Continue as guest"} <ArrowRight aria-hidden />
          </Button>
        </div>
    </section>
    {content && <BottomSheet ref={sheet} fitContent className="auth-register" title={content.title}
      closeLabel={german ? "Schließen" : "Close"} onClose={closeEmail}
      onCloseStart={() => { verificationId.current++; }}
      leading={step !== "email" && <UiButton data-yp-control="" type="button" data-android-back="" isDisabled={busy} aria-label={german ? "Zurück" : "Go back"}
        onClick={goBack}><BackIcon /></UiButton>}>
      <AuthSheetBody page={step}>
        {content.detail && <div className="auth-intro">
          {verifying && <strong>{email.trim()}</strong>}
          <p>{content.detail}</p>
        </div>}
        {step === "reset" ? <PasswordStep busy={busy}
          submitLabel={german ? "Passwort ändern" : "Reset password"}
          finish={password => request(async () => {
            await api("account/auth/password/reset", { password, verificationToken:verificationToken.current });
            if (history.state?.authDepth && location.pathname === routes.signin) {
              window.history.back();
            } else {
              window.history.replaceState(null, "", withSignInReturn(routes.signin, signInReturn()));
              show("signin");
            }
          })} /> : <UiForm data-yp-control="" className="auth-form" onSubmit={event => {
          event.preventDefault();
          if (step === "email" || step === "forgot") {
            if (!emailValid) return;
            if (step === "forgot") return issueCode("recover");
            return void request(async () => {
              const result = await api<{next:"signin"|"verify"}>("account/auth/continue", {email:email.trim()});
              if (result.next === "signin") move("signin");
              else await sendCode("verify");
            });
          }
          const submittedCode = new FormData(event.currentTarget).get("otp");
          void request(async () => {
            if (verifying) {
              const recovering = step === "recover";
              if (phase !== "type" || typeof submittedCode !== "string" || !/^\d{5}$/.test(submittedCode)) return;
              const attempt = verificationId.current;
              setPhase("check");
              try {
                await holdCodePhase("check");
                if (verificationId.current !== attempt) return;
                const result = await api<Proof|Session>("account/auth/otp/confirm", {email:email.trim(), otp:submittedCode, challengeId:challenge.current});
                if (verificationId.current !== attempt) return;
                if ("account" in result) acceptSession(result);
                else verificationToken.current = result.verificationToken;
                const setup = "next" in result && result.next === "sign-up";
                setPhase("ok");
                await holdCodePhase("ok");
                if (verificationId.current !== attempt) return;
                if (recovering) move("reset");
                else if (setup) move("location"); else await completeMember();
              } catch (cause) {
                setPhase("no");
                await new Promise(resolve => setTimeout(resolve, 950));
                if (verificationId.current !== attempt) return;
                setCode("");
                setPhase("type");
                throw cause;
              }
            } else if (step === "location") {
              if (!deliveryValid) return;
              acceptSession(await api<Session>("account/auth/sign-up", {
                email:email.trim(), name:name.trim(), street:street.trim(), point, verificationToken:verificationToken.current,
                invitationCode:invitationCode.trim()||undefined,
                ...(phone.trim() ? {phone:phone.replace(/[\s()-]/g,"")} : {})
              }));
              await completeMember();
            } else {
              acceptSession(await api<Session>("account/auth/sign-in", {email:email.trim(), password:loginPassword}));
              finish();
            }
          });
        }}>
          {(step === "email" || step === "forgot") &&
            <TextField type="email" isReadOnly={busy} isRequired value={email} onChange={setEmail}>
              <Label>{german ? "E-Mail-Adresse" : "Email address"}</Label>
              <Input autoFocus autoComplete="email" />
            </TextField>}
          {step === "signin" && <>
            <TextField isRequired value={loginPassword} onChange={setLoginPassword}>
              <Label>{german ? "Passwort" : "Password"}</Label>
              <PasswordInput label={german ? "Passwort" : "Password"} current />
            </TextField>
            <div className="auth-signin-links">
              <Button type="button" variant="ghost" isDisabled={busy} onPress={() => issueCode("verify")}>
                {german ? "Mit Code anmelden" : "Sign in with a code"}
              </Button>
              <Button type="button" variant="ghost" isDisabled={busy} onPress={() => issueCode("recover")}>
                {german ? "Passwort zurücksetzen" : "Reset password"}
              </Button>
            </div>
          </>}
          {verifying && <>
            <OneTimeCode code={code} onChange={setCode} phase={phase} disabled={busy} german={german} onComplete={form => form.requestSubmit()} />
            <Button type="button" variant="ghost" className="auth-alternative" isDisabled={busy} onPress={() => issueCode(step)}>{german ? "Code erneut senden" : "Resend code"}</Button>
          </>}
          {step === "location" && <>
            <AddressPin line={street} point={point} onChange={setPoint} />
            <TextField isRequired value={name} onChange={setName}>
              <Label>{german ? "Dein Name" : "Your name"}</Label>
              <Input autoComplete="name" maxLength={100} dir="auto" />
            </TextField>
            <TextField isRequired value={street} onChange={setStreet}>
              <Label>{german ? "Straße und Hausnummer" : "Street and house number"}</Label>
              <Input autoComplete="address-line1" placeholder="Tandelmarktgasse 1" />
            </TextField>
            <TextField type="tel" value={phone} onChange={setPhone}>
              <Label>{german ? "Telefon (optional)" : "Phone number (optional)"}</Label>
              <Input autoComplete="tel" placeholder="+43 660 1234567" />
            </TextField>
            {phone.trim() && !validContactPhone(phone) && <small>{german ? "Ländervorwahl angeben, z. B. +43." : "Include a country code, e.g. +43."}</small>}
            <TextField value={invitationCode} onChange={setInvitationCode} isReadOnly={busy}>
              <Label>{german?"Einladungscode (optional)":"Invitation code (optional)"}</Label>
              <Input autoComplete="off" maxLength={32} autoCapitalize="characters" />
            </TextField>
          </>}

          {requestError && <p role="alert">{requestError}</p>}
          {notice && <p role="status">{notice}</p>}
          <footer>
            <Button className="auth-primary" type="submit" isPending={busy} isDisabled={verifying ? code.length !== 5 : step === "location" ? !deliveryValid : !emailValid || (step === "signin" && !loginPassword)}>
            {step === "location" ? (german ? "Konto erstellen" : "Create account") :
              step === "signin" ? (german ? "Anmelden" : "Sign in") :
              step === "email" ? (german ? "Weiter" : "Continue") :
              step === "forgot" ? (german ? "Code senden" : "Send code") :
              verifying ? (german ? "Code bestätigen" : "Verify code") : (german ? "Weiter" : "Next")}
          </Button></footer>
        </UiForm>}
        {step === "reset" && requestError && <p role="alert">{requestError}</p>}
      </AuthSheetBody>
    </BottomSheet>}
  </main>;
}

