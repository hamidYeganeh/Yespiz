"use client";
import { RecoveryScreen } from "../features/shared-ui/recovery-screen";

export default function AppError({ retry }: { retry: () => void }) {
  return <RecoveryScreen retry={retry} />;
}
