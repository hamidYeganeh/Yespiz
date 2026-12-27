import {api,storeProfile,type Session} from "../app/auth/actions";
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
  } catch { rememberAppEntry("guest"); return false; }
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

// Keep browsing, basket and delivery data in the guest tab, separate from the demo account.
export function shoppingStorage() {
  if (isGuest()) return sessionStorage;
  const email = JSON.parse(localStorage.getItem("yespiz.profile.account") || "null")?.email;
  if (!email) return sessionStorage;
  const prefix = "yespiz.user." + encodeURIComponent(email) + ":";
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
