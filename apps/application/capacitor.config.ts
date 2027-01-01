import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: (process.argv.includes("ios") ? process.env.NEXT_PUBLIC_YESPIZ_IOS_ID : process.env.NEXT_PUBLIC_YESPIZ_ANDROID_ID) || "com.yespiz.application.demo",
  appName: "Yespiz",
  webDir: "out",
  backgroundColor: "#000000",
  loggingBehavior: "none",
  // Capacitor initially serves the root index for extensionless URLs.
  // Let AppEntry route from / so the document and its URL always agree.
  server: { appStartPath: "/" },
  plugins: {
    // The installed app loads from https://localhost. Send remote fetches
    // through the native HTTP client and retain the same API/session contract.
    CapacitorHttp: { enabled: true },
    SystemBars: { style: "DARK", insetsHandling: "css", initialViewportFitValueHint: "cover" },
  },
};
export default config;
