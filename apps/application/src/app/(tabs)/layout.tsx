import type { ReactNode } from "react";
import { AppEntry } from "../../features/launch/app-entry";
import { MainTabs } from "../../features/shell/main-tabs";
import "../profile/profile.css";
import "./tabs.css";
import "./dock-motion.css";

export default function TabLayout({ children }: { children: ReactNode }) {
  return <AppEntry>{children}<MainTabs /></AppEntry>;
}
