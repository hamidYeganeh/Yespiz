import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";

type Sample = { latitude: number; longitude: number; accuracy: number };
export const device = registerPlugin<{
  gps(options: { active: boolean }): Promise<{ watching: boolean }>;
  addListener(name: "fix", callback: (fix: Sample & { timestamp: number }) => void): Promise<PluginListenerHandle>;
  enable(): Promise<{ granted: boolean }>;
  offer(options: { test: boolean }): Promise<void>;
  clearOffer(): Promise<void>;
}>("RideDevice");

export const hasDevice = () => Capacitor.isPluginAvailable("RideDevice");

export function watchGps(publish: (pos: { coords: Sample; timestamp: number }) => void) {
  let closed = false;
  let running = false;
  const listener = device.addListener("fix", (fix) => {
    if (!closed) publish({ coords: fix, timestamp: fix.timestamp });
  });
  function start() {
    if (closed || running) return;
    running = true;
    void listener.then(async () => {
      if (!closed) running = (await device.gps({ active: true })).watching;
    }).catch(() => { running = false; });
  }
  start();
  return {
    start,
    stop() {
      closed = true;
      void listener.then(h => h.remove()).catch(() => {});
      void device.gps({ active: false }).catch(() => {});
    },
  };
}
