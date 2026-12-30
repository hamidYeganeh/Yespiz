import { Link as UiLink } from "@heroui/react";
import {Form as RideForm,Button as RideButton,TextArea as RideTextArea} from "@heroui/react";
import { useState } from "react";
import {
  Bike,
  HeartPulse,
  ShieldAlert,
  Wrench,
  PackageCheck,
  Package,
  Clock3,
} from "lucide-react";
import { Button } from "@heroui/react";
import { type Trip } from "../shifts/shifts";
import { type Submit, short } from "../../shared/data";
import { Panel } from "../../shared/elements";
import "./dispatch.css";

const reasons = [
  ["accident", "Accident", Bike],
  ["medical", "Medical issue", HeartPulse],
  ["breakdown", "Vehicle breakdown", Wrench],
  ["unsafe", "Unsafe situation", ShieldAlert],
] as const;

export function SafetyReport({
  shiftId,
  submit,
  close,
  error,
  busy,
}: {
  shiftId: string;
  submit: Submit;
  close: () => void;
  error: string;
  busy: boolean;
}) {
  const [reason, select] = useState("");
  const [attempted, setAttempted] = useState(false);
  return (
    <Panel title="Report to dispatch" close={close}>
      <RideForm
        className="ride-safety"
        onSubmit={(e) => {
          e.preventDefault();
          if (!navigator.onLine || busy || !reason) return;
          setAttempted(true);
          void submit(
            "shifts/" + shiftId + "/safety",
            { reason, note: new FormData(e.currentTarget).get("note") },
            close,
          );
        }}
      >
        <p>
          In immediate danger? <UiLink data-yp-control="" href="tel:112">Call 112</UiLink>. This report only
          goes to dispatch.
        </p>
        <div className="safety-options">
          {reasons.map(([key, title, Icon]) => (
            <RideButton variant="ghost"
              key={key}
              type="button"
              aria-pressed={reason === key}
              onPress={() => select(key)}
            >
              <Icon size={21} />
              {title}
            </RideButton>
          ))}
        </div>
        <RideTextArea
          name="note"
          maxLength={500}
          aria-label="Details for dispatch"
          placeholder="Location and details for dispatch (optional)"
        />
        <small>
          Pauses all stops and new offers until dispatch reviews your report.
          Keep collected packages with you if safe.
        </small>
        {attempted && error && <p role="alert">{error}</p>}
        <div className="actions">
          <RideButton variant="ghost" type="button" className="text" onPress={close}>
            Back
          </RideButton>
          <Button
            type="submit"
            className="reject"
            isDisabled={busy || !reason || !navigator.onLine}
          >
            Pause & report
          </Button>
        </div>
      </RideForm>
    </Panel>
  );
}

export function Batch({ rows }: { rows: Trip[] }) {
  return (
    <ol className="batch-route" aria-label="Batch itinerary">
      {rows.map((t, i) => {
        const stop = t.stops[0],
          picked = t.status === "PICKED_UP";
        const Icon = picked ? PackageCheck : Package;
        return (
          <li key={t.id}>
            <span>{t.status === "OFFERED" ? i + 1 : t.slot}</span>
            <div>
              <b>{short(stop.reference)}</b>
              <small>
                <Icon size={13} />
                {t.status === "RETURNING"
                  ? "Return"
                  : t.status === "EXCEPTION"
                    ? "Paused"
                    : picked
                      ? "On board"
                      : stop.packageCount + " × parcel"}
                {t.distanceKm != null ? " · " + t.distanceKm + " km" : ""}
              </small>
            </div>
            <time dateTime={t.promisedAt}>
              <Clock3 size={13} />
              {new Date(t.promisedAt).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
                hour12: false,
              })}
            </time>
          </li>
        );
      })}
    </ol>
  );
}
