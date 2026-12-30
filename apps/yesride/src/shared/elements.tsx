import {Surface,Input as RideInput,Button as RideButton} from "@heroui/react";
import { useState, useRef, useLayoutEffect, type ReactNode } from "react";
import { X } from "lucide-react";

const symbols = [
  "scan",
  "location",
  "lost",
  "offline",
  "bell",
  "update",
  "safety",
  "support",
  "gift",
  "deduction",
  "warning",
  "rating",
  "logout",
  "phone",
  "blocked",
  "done",
] as const;
export type SymbolName = (typeof symbols)[number];
export function Art({ name, size = 96 }: { name: SymbolName; size?: number }) {
  const i = symbols.indexOf(name);
  return (
    <span
      aria-hidden
      className="art"
      style={{
        width: size,
        height: size,
        backgroundPosition:
          ((i % 4) * 100) / 3 + "% " + (Math.floor(i / 4) * 100) / 3 + "%",
      }}
    />
  );
}
export function Fleet({ type }: { type?: string }) {
  const variant =
    type === "avatar"
      ? "avatar"
      : type === "car"
        ? "car"
        : type === "bicycle" || type === "ebike"
          ? "bike"
          : "scooter";
  return <span aria-hidden className={"fleet " + variant} />;
}
export function Code({
  label,
  name = "pin",
  invalid = false,
  change,
}: {
  label: string;
  name?: string;
  invalid?: boolean;
  change?: (v: string) => void;
}) {
  const [digits, set] = useState("");
  return (
    <label className="code-field">
      {label}
      <span
        className="code-box"
        data-full={digits.length === 6}
        data-error={invalid}
      >
        <RideInput
          name={name}
          onChange={(e) => {
            const v = e.target.value.replace(/\D/g, "").slice(0, 6);
            set(v);
            change?.(v);
          }}
          required
          value={digits}
          aria-label={label}
          aria-invalid={invalid}
          autoComplete={name === "otp" ? "one-time-code" : "off"}
          inputMode="numeric"
          pattern="[0-9]{6}"
          maxLength={6}
          onFocus={(e) => e.currentTarget.select()}
        />
        {Array.from({ length: 6 }, (_, i) => (
          <span
            key={i}
            aria-hidden
            data-current={i === digits.length}
            data-filled={!!digits[i]}
          >
            {digits[i]}
          </span>
        ))}
      </span>
    </label>
  );
}
export function Panel({
  title,
  children,
  close,
  art,
  full = false,
  closeButton = false,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  art?: SymbolName;
  full?: boolean;
  closeButton?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={full ? "ride-dialog full-dialog" : "ride-dialog"}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <Surface className="tray">
        {art && <Art name={art} />}
        {closeButton ? (
          <header className="sheet-heading">
            <h2>{title}</h2>
            <RideButton type="button" isIconOnly variant="ghost" aria-label="Close" onPress={close}>
              <X size={20} aria-hidden />
            </RideButton>
          </header>
        ) : <h2>{title}</h2>}
        {children}
      </Surface>
    </dialog>
  );
}
export function ThemeChoice() {
  const [theme, set] = useState(
    () => localStorage.getItem("ride-theme") || "system",
  );
  return (
    <div className="segment appearance">
      {["light", "dark", "system"].map((key) => (
        <RideButton variant="ghost"
          type="button"
          key={key}
          aria-pressed={key === theme}
          onPress={() => {
            localStorage.setItem("ride-theme", key);
            window.dispatchEvent(new Event("ride-settings"));
            set(key);
          }}
        >
          {key}
        </RideButton>
      ))}
    </div>
  );
}
