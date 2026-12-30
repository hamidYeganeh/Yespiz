import type { CapacitorConfig } from "@capacitor/cli";

export default {
  appId: (process.argv.includes("ios") ? process.env.YESRIDE_IOS_BUNDLE_ID : process.env.YESRIDE_ANDROID_ID) || "com.yespiz.yesride",
  appName: "YesRide",
  webDir: ".next-native",
  backgroundColor: "#f4f4ed",
  loggingBehavior: "none",
  plugins: {
    PushNotifications: { presentationOptions: ["alert", "sound", "badge"] },
  },
} satisfies CapacitorConfig;
