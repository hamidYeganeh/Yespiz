import { Button, Link } from "@heroui/react";
import { useState } from "react";
import { api } from "../../shared/api";

type Receipt = { request: { id: string; state: string } | null };
const email = process.env.NEXT_PUBLIC_PRIVACY_EMAIL;
const operator = process.env.NEXT_PUBLIC_LEGAL_NAME;
const address = process.env.NEXT_PUBLIC_LEGAL_ADDRESS;
const retention = process.env.NEXT_PUBLIC_RETENTION_NOTICE;

export function Privacy({ token }: { token?: string }) {
  const [receipt, save] = useState<Receipt>();
  const [busy, wait] = useState(false);
  const [error, fail] = useState(false);
  async function review(submit: boolean) {
    if (busy || !token || (submit && (!receipt || receipt.request))) return;
    wait(true);
    fail(false);
    try {
      const result = await api<Receipt>("account/deletion", submit ? { confirmDeletion: true } : undefined, token);
      if (!result || !("request" in result)) throw Error();
      save(result);
    } catch { fail(true); }
    finally { wait(false); }
  }
  return <details style={{ padding: "1rem", lineHeight: 1.55, overflowWrap: "anywhere" }}>
    <summary style={{ cursor: "pointer", fontWeight: 600 }}>Privacy &amp; account deletion</summary>
    {(!operator || !email || !address || !retention) && <p>Local draft · Operator, contact or retention details pending.</p>}
    <p>{operator} {address}</p>
    <p>YesRide uses your phone, profile, vehicle and shift information to manage access, assignments, deliveries and earnings. Assigned restaurants and customers receive delivery details. Service providers process maps, messages and optional push tokens. Optional usage reporting links activity to your account.</p>
    <p>Camera frames stay on this device. Only the scanned code is sent for verification. You can share your location during delivery. Customers see an approximate point that expires after 45 seconds. Sharing stops when you leave the app. Change permissions in device settings.</p>
    <p>Contact support for access, correction, objection, deletion or withdrawal of a pending request. Never send a password or login code.</p>
    {email && <Link href={"mailto:" + email}>{email}</Link>}
    {retention && <p>{retention}</p>}
    {token ? <>
      {!receipt && <Button type="button" variant="ghost" isDisabled={busy} onPress={() => void review(false)}>Delete account</Button>}
      {receipt?.request ? <p role="status">Request {receipt.request.id} · {receipt.request.state === "working" ? "Under review" : "Received"}. Your account has not been deleted yet.</p> : receipt && <>
        <p>This requests deletion of your entire Yespiz account across all linked roles, including your profile and personal data. Support will verify your identity and review open trips and balances. Accounting or dispute records may need to be retained.</p>
        <Button type="button" variant="ghost" isDisabled={busy} onPress={() => save(undefined)}>Cancel</Button>
        <Button type="button" variant="danger" isDisabled={busy} onPress={() => void review(true)}>Confirm deletion request</Button>
      </>}
      {error && <p role="alert">Could not verify the request. Check your connection and try again.</p>}
    </> : <p>Sign in and open Profile → Accessibility &amp; settings → Privacy to request deletion.</p>}
  </details>;
}
