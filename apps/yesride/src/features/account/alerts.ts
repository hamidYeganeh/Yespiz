import { Capacitor } from "@capacitor/core";
import { api } from "../../shared/api";
import { device, hasDevice } from "../../shared/device";

const remote = process.env.NEXT_PUBLIC_YESRIDE_PUSH === "1";

export function clearLocalOffer() {
  if (hasDevice()) void device.clearOffer().catch(() => {});
}

export async function notifyOffer(test = false) {
  if (localStorage.getItem("ride-alerts") !== "yes") return;
  if (hasDevice() && (!remote || test)) return device.offer({ test });
  if (!Capacitor.isNativePlatform() && "Notification" in window && Notification.permission === "granted")
    new Notification("YesRide", { body: test ? "Test notification" : "New delivery offer", tag: "yesride" });
}

export async function alerts(token: string) {
  const key = "ride-alerts";
  const native = Capacitor.isNativePlatform();
  if (localStorage.getItem(key) === "yes") {
    if (native && remote) await api("device", undefined, token, undefined, "DELETE");
    clearLocalOffer();
    localStorage.removeItem(key);
    return "System notifications off.";
  }
  if (native) {
    if (hasDevice() && !(await device.enable()).granted)
      return "Allow notifications in Android settings.";
    if (!remote) {
      if (!hasDevice()) return "Use the Alerts inbox on this device.";
      localStorage.setItem(key, "yes");
      await notifyOffer(true);
      return "Test sent. Offer notifications work while YesRide is running.";
    }
    const { PushNotifications: push } =
      await import("@capacitor/push-notifications");
    if ((await push.requestPermissions()).receive !== "granted")
      return "Notifications permission denied.";
    const registration = await new Promise<string>((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error("Timeout")), 12000);
      void Promise.all([
        push.addListener("registration", (t) => resolve(t.value)),
        push.addListener("registrationError", () =>
          reject(Error("Registration failed")),
        ),
      ])
        .then(async (handlers) => {
          try {
            await push.register();
          } catch (e) {
            reject(e);
          } finally {
            setTimeout(() => {
              clearTimeout(timeout);
              handlers.forEach((h) => void h.remove());
            }, 12500);
          }
        })
        .catch(reject);
    });
    await api(
      "device",
      { platform: Capacitor.getPlatform(), token: registration },
      token,
      undefined,
      "PUT",
    );
  } else {
    if (!("Notification" in window))
      return "Use the Alerts inbox on this device.";
    if ((await Notification.requestPermission()) !== "granted")
      return "Notifications permission denied.";
  }
  localStorage.setItem(key, "yes");
  return native
    ? "System notifications enabled."
    : "Offer notifications enabled while YesRide is running.";
}

export function vibrate(event: "offer" | "messages" | "change" | "complete") {
  if (!document.hidden && localStorage.getItem("ride-buzz-" + event) === "on")
    navigator.vibrate?.([70, 45, 70]);
}
