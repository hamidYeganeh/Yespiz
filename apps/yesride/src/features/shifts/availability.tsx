import {Button as RideButton} from "@heroui/react";
import { Info, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { Art, Panel } from "../../shared/elements";
import { Scanner, type Shift } from "./shifts";
import { type Submit, type Go } from "../../shared/data";
export function Availability({
  shift,
  go,
  submit,
  close,
}: {
  shift?: Shift;
  go: Go;
  submit: Submit;
  close: () => void;
}) {
  const [scan, setScan] = useState(false),
    [failed, fail] = useState("");
  const online = shift?.status === "ACTIVE";
  if (scan && shift)
    return (
      <Panel title="Scan the kitchen QR" close={close}>
        <div className="viewfinder">
          <Scanner
            action="check-in"
            onCode={(qr) => {
              close();
              void submit("shifts/" + shift.id + "/check-in", { qr });
            }}
            onError={(message) => {
              setScan(false);
              fail(message);
            }}
          />
        </div>
        <RideButton variant="ghost" onPress={close}>Close camera</RideButton>
      </Panel>
    );
  return (
    <Panel
      title={online ? "Going offline?" : "Activate your shift"}
      art={online ? undefined : "scan"}
      close={close}
    >
      <p>
        {online
          ? "Finish all your deliveries first. Check out at the kitchen to stop receiving offers."
          : failed
            ? failed + " Open My shifts to enter the kitchen PIN."
            : shift
              ? "Scan the kitchen QR or enter the shift PIN at " +
                shift.branchName +
                "."
              : "You’ll need a scheduled shift and a code from the kitchen."}
      </p>
      {shift && !online && !failed && (
        <RideButton variant="ghost" className="primary" onPress={() => setScan(true)}>
          Scan kitchen QR
        </RideButton>
      )}
      <div className="actions">
        <RideButton variant="ghost"
          className={online ? "primary" : "ink"}
          onPress={() => go("Schedule")}
        >
          {online ? "Go to checkout" : "My shifts"}
        </RideButton>
        <RideButton variant="ghost"
          className={online ? "text" : "cancel-circle"}
          aria-label="Close"
          onPress={close}
        >
          {online ? "Stay online" : "×"}
        </RideButton>
      </div>
    </Panel>
  );
}
export function OfferRules({ shift }: { shift: Shift }) {
  const [detail, show] = useState(false),
    [dismissed, dismiss] = useState("");
  const count = shift.declinedCount || 0,
    limit = shift.declineLimit;
  const left = limit ? Math.max(0, limit - count) : null;
  const key = shift.id + "-" + count;
  const title =
    left === 0
      ? "Offers paused"
      : left === 1
        ? "One decline left"
        : "Receiving offers";
  const art = left === 0 ? "blocked" : left === 1 ? "warning" : "done";
  const body =
    left === 0
      ? "The decline limit was reached. New offers are paused for the rest of this shift."
      : left === 1
        ? "Declining one more offer pauses new requests until your next shift."
        : "You can accept offers while your shift is active.";
  function close() {
    show(false);
    dismiss(key);
  }
  return (
    <>
      <RideButton variant="ghost"
        className="limit-link"
        onPress={() => show(true)}
        aria-label="Offer rules"
      >
        {left !== null && left <= 1 ? (
          <TriangleAlert className="debit" size={16} />
        ) : (
          <Info size={16} />
        )}
      </RideButton>
      {(detail || (left !== null && left <= 1 && key !== dismissed)) && (
        <Panel
          title={detail ? "Offer rules" : title}
          full={detail}
          art={detail ? undefined : art}
          close={close}
        >
          {detail && (
            <>
              <Art name={art} />
              <h3>{title}</h3>
            </>
          )}
          <p>{body}</p>
          {detail ? (
            <>
              <div className="rule-count">
                <span>
                  <strong>{count}</strong>Declined
                </span>
                <span>
                  <strong>{limit || "∞"}</strong>Shift limit
                </span>
              </div>
              <div className="rule-notes">
                <b>What happens when I decline?</b>
                <p>
                  The delivery is released to other couriers. Accepted stops
                  stay assigned to you.
                </p>
                <b>When does the counter reset?</b>
                <p>
                  Each shift starts with a fresh count.{" "}
                  {limit
                    ? "The restaurant set this shift’s limit to " + limit + "."
                    : "No limit is set for this shift."}
                </p>
              </div>
              <RideButton variant="ghost" className="text final-action" onPress={close}>
                Got it
              </RideButton>
            </>
          ) : (
            <div className="actions">
              <RideButton variant="ghost" className="text" onPress={() => show(true)}>
                View rules
              </RideButton>
              <RideButton variant="ghost"
                className="cancel-circle"
                aria-label="Dismiss"
                onPress={close}
              >
                ×
              </RideButton>
            </div>
          )}
        </Panel>
      )}
    </>
  );
}
