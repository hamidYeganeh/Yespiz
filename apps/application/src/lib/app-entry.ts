import {api,ApiFailure,storeProfile,type Session} from "../features/auth/actions";
export const website = process.env.NEXT_PUBLIC_YESPIZ_TARGET === "website";

const entryKey = "yespiz-app-entered";
const memberKey = "yespiz.session.present";
let fallbackEntry: string | null = null;

function currentEntry() {
  try { return fallbackEntry ?? sessionStorage.getItem(entryKey); } catch { return fallbackEntry; }
}

export function rememberAppEntry(mode: "member" | "guest") {
  const entry = mode === "guest" ? "guest" : "1";
  try {
    if (mode === "member") localStorage.setItem(memberKey, "1");
    else localStorage.removeItem(memberKey);
  } catch { /* Session-only mode when persistent storage is unavailable. */ }
  try {
    if(mode==="guest"){sessionStorage.removeItem("yespiz.experience.enabled");sessionStorage.removeItem("experience.session");sessionStorage.removeItem("experience.seq")}
    sessionStorage.setItem(entryKey, entry);
    fallbackEntry = null;
  } catch { fallbackEntry = entry; }
  window.dispatchEvent(new Event("yespiz-entry"));
}

export async function resumeMember() {
  if (isGuest()) return false;
  try {
    if (localStorage.getItem(memberKey) !== "1") return false;
    const renew = async () => {
      if (isGuest()) throw new Error("Session ended");
      const session = await api<Session>("account/auth/refresh", undefined, "POST");
      if (isGuest()) throw new Error("Session ended");
      storeProfile(session.account);
    };
    if(navigator.locks) await navigator.locks.request("yespiz-refresh",renew);
    else await renew();
  } catch (error) {
    // A network outage in this tab must not sign every other tab out.
    if (error instanceof ApiFailure && (error.status === 401 || error.status === 403))
      rememberAppEntry("guest");
    return false;
  }
  rememberAppEntry("member");
  return true;
}

export function isGuest() {
  const entry = currentEntry();
  if (entry === "guest") return true;
  // A direct web visit (including a shared product URL) starts in the
  // guest's tab unless a previous sign-in is still valid.
  try { return localStorage.getItem(memberKey) !== "1"; } catch { return true; }
}

function memberPrefix() {
  if (isGuest()) return "";
  try {
    const email = JSON.parse(localStorage.getItem("yespiz.profile.account") || "null")?.email;
    return email ? "yespiz.user." + encodeURIComponent(email) + ":" : "";
  } catch { return ""; }
}

// Native storage events carry the full key, local notifications use the short one.
export function shoppingEvent(event: StorageEvent, ...names: string[]) {
  if (!event.key || names.includes(event.key)) return true;
  const prefix = memberPrefix();
  return !!prefix && names.some(name => event.key === prefix + name);
}

// Keep guest choices in this document only when the browser denies storage.
// Do not mask quota errors on an existing basket or fall back for a member.
const temporary = new Map<string,string>();
const memory = {
  getItem: (key:string) => temporary.get(key) ?? null,
  setItem: (key:string,value:string) => { temporary.set(key,value); },
  removeItem: (key:string) => { temporary.delete(key); },
};

export function tabStorage() {
  try {
    const store = sessionStorage;
    store.getItem(entryKey);
    return store;
  } catch { return memory; }
}

export function storageBlocked() {
  try {
    localStorage.getItem(memberKey);
    return tabStorage() === memory;
  } catch { return true; }
}

export function shoppingStorage() {
  const prefix = memberPrefix();
  if (!prefix) return tabStorage();
  function key(name:string) {
    return ["yespiz.profile.account","yespiz.profile.password-pending","yespiz.profile.password-reminder"].includes(name) ? name : prefix + name;
  }
  return {
    getItem: (name:string) => localStorage.getItem(key(name)),
    setItem: (name:string,value:string) => localStorage.setItem(key(name),value),
    removeItem: (name:string) => localStorage.removeItem(key(name))
  };
}

export function isNewAppEntry() {
  if (website) return false;
  const [navigation] = performance.getEntriesByType("navigation");
  if (navigation && new URL(navigation.name).pathname !== "/") return false;
  return !currentEntry();
}
