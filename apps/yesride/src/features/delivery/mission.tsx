import {Button as RideButton,Form as RideForm,Input as RideInput,TextArea as RideTextArea} from "@heroui/react";
import { useEffect, useState, useRef } from "react";
import { Button } from "@heroui/react";
import {
  QrCode,
  RefreshCw,
  X,
  Timer,
  ChevronUp,
  ChevronDown,
  TriangleAlert,
  Headphones,
} from "lucide-react";
import { OrderContact, Scanner, SharePosition, type Trip } from "../shifts/shifts";
import { Code, Panel } from "../../shared/elements";
import { api } from "../../shared/api";
import { money, short, type Go, type Submit } from "../../shared/data";
export function Mission({
  trip: t,
  declines,
  invalid,
  clearError,
  token,
  submit,
  go,
  refresh,
  done,
}: {
  declines: number;
  trip: Trip;
  invalid: boolean;
  clearError: () => void;
  token: string;
  submit: Submit;
  go: Go;
  refresh: () => void;
  done: (id: string) => void;
}) {
  const [cancel, askCancel] = useState(false),
    [cause, choose] = useState("");
  const [declining, setDeclining] = useState(false);
  const [now, tick] = useState(Date.now);
  const [scan, show] = useState(false),
    [error, fail] = useState(""),
    [compact, fold] = useState(false);
  const touch = useRef(0);
  useEffect(() => {
    const clock = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(clock);
  }, []);
  const returning = t.status === "RETURNING",
    deliver = t.status === "PICKED_UP",
    offer = t.status === "OFFERED";
  const stop = t.stops[0];
  const seconds = t.offerUntil
    ? Math.max(0, Math.ceil((Date.parse(t.offerUntil) - now) / 1000))
    : 0;
  const path = returning
    ? "stops/" + stop.id + "/return"
    : deliver
      ? "stops/" + stop.id + "/deliver"
      : "packages/" + stop.packageIds[0] + "/pickup";
  const pin = returning ? "Return" : deliver ? "Customer" : "Pickup";
  const label = returning
    ? "Confirm return"
    : deliver
      ? "Confirm delivery"
      : "Confirm pickup";
  function handoff(data: object) {
    show(false);
    if (!deliver && !returning && t.pickupCodeUntil && Date.parse(t.pickupCodeUntil) <= Date.now()) {
      fail("Pickup code expired. Ask the kitchen for a new one.");
      return;
    }
    void submit(path, data, () => {
      if (deliver) done(t.id);
    });
  }

  const [issue, report] = useState(false),
    [reason, select] = useState(""),
    [expanded, expand] = useState(false);
  const [collected,confirmCash]=useState(false),[tip,setTip]=useState("");
  const [code, setCode] = useState("");
  const [delayed, ack] = useState(0),
    [details, showPay] = useState(false),
    [typing, focus] = useState(false);
  const remaining = Math.ceil((Date.parse(t.promisedAt) - now) / 1000);
  const clock =
    Math.floor(Math.abs(remaining) / 60) +
    ":" +
    String(Math.abs(remaining) % 60).padStart(2, "0");
  const expiredCode =
    !deliver && !returning && !!t.pickupCodeUntil && Date.parse(t.pickupCodeUntil) <= now;
  const title = returning
    ? "Return to branch"
    : deliver
      ? "Deliver to customer"
      : t.status === "EXCEPTION"
        ? "Delivery paused"
        : "Collect the order";
  const due = new Date(t.promisedAt).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
  const fee = !!t.feeCents && money(t.feeCents);
  const pickup = (
    <div className="waypoint">
      <i />
      <div>
        <b>{t.branchName}</b>
        <small>
          {t.branchAddress ||
            (deliver
              ? "Collected"
              : returning
                ? "Return location"
                : offer
                  ? "Restaurant"
                  : t.ready
                    ? "Ready for pickup"
                    : "Preparing")}
        </small>
      </div>
    </div>
  );
  const destination = (
    <div className="waypoint">
      <i />
      <div>
        <b>
          {deliver
            ? stop.address
            : stop.packageCount +
              " package" +
              (stop.packageCount === 1 ? "" : "s") +
              " · Due " +
              due}
        </b>
        <small>
          {deliver ? (
            stop.notes
          ) : (
            <>
              {t.distanceKm != null && "≈ " + t.distanceKm + " km direct · "}
              {t.routeMinutes
                ? t.routeMinutes + " min from branch"
                : "Delivery"}
              {t.delayMinutes > 0 &&
                " · Kitchen delay +" + t.delayMinutes + " min"}
            </>
          )}
        </small>
      </div>
    </div>
  );
  if (offer)
    return (
      <article className="offer">
        {t.priorityUntil && Date.parse(t.priorityUntil) > now && (
          <div className="priority-offer">
            Dispatch priority ·{" "}
            {Math.ceil((Date.parse(t.priorityUntil) - now) / 1000)}s left
          </div>
        )}
        {t.cashDue && <small>Cash collection · {money(t.cashDue)}</small>}<div className="offer-title">
          <strong>{fee || "New delivery"}</strong>
          <span>
            {t.simulated ? "Demo · " : ""}
            {t.ready ? "Ready for pickup" : "Preparing"}
          </span>
        </div>
        <div className="journey">
          {pickup}
          {destination}
        </div>
        <div className="line">
          <small>{short(stop.reference)}</small>
          <b className="time">
            <Timer size={15} />{" "}
            {seconds ? "Offer expires in " + seconds + "s" : "Offer expired"}
          </b>
        </div>
        <div className="actions">
          <Button
            className="primary"
            isDisabled={!seconds}
            onPress={() =>
              void submit("trips/" + t.id + "/accept", { offerId: t.offerId })
            }
          >
            Accept trip
          </Button>
          <RideButton variant="ghost"
            className="cancel-circle"
            aria-label="Decline"
            isDisabled={!seconds}
            onPress={() => setDeclining(true)}
          >
            <X />
          </RideButton>
        </div>
        {declining && (
          <Panel
            title="Decline this offer?"
            art="blocked"
            close={() => setDeclining(false)}
          >
            <p>
              Declining releases this offer to other couriers. Your shift stays
              active.
            </p>
            <div className="receipt">
              <div>
                Declined this shift<b>{declines}</b>
              </div>
              <div>
                Time left<b>{seconds}s</b>
              </div>
            </div>
            <div className="actions">
              <RideButton variant="ghost" className="text" onPress={() => setDeclining(false)}>
                Back
              </RideButton>
              <RideButton variant="ghost"
                className="reject"
                isDisabled={!seconds}
                onPress={() =>
                  void submit("trips/" + t.id + "/decline", {
                    offerId: t.offerId,
                  })
                }
              >
                Decline offer
              </RideButton>
            </div>
          </Panel>
        )}
      </article>
    );
  return (
    <article
      className="mission"
      data-typing={typing || invalid}
      data-fold={compact}
      data-open={expanded}
    >
      <RideButton variant="ghost"
        className="handle"
        onTouchStart={(e) => {
          touch.current = e.touches[0].clientY;
        }}
        onTouchEnd={(e) => {
          const dy = e.changedTouches[0].clientY - touch.current;
          if (Math.abs(dy) > 22) {
            fold(dy > 0);
            expand(dy < 0);
          }
        }}
        aria-label={compact ? "Expand trip" : "Collapse trip"}
        onPress={() => {
          fold(!compact);
          expand(false);
        }}
      >
        <i />
        {compact ? <ChevronUp /> : <ChevronDown />}
      </RideButton>
      {!returning &&
        (expanded ||
          remaining < 0 ||
          t.delayMinutes > 0 ||
          !t.ready ||
          typing) && (
          <RideButton variant="ghost"
            className={"eta " + (remaining < 0 ? "debit" : "")}
            onPress={() => {
              fold(false);
              expand(!expanded);
            }}
          >
            <strong>{clock}</strong>
            {remaining < 0 ? "Past target" : "Time left"}
          </RideButton>
        )}
      <div className="line job-title">
        <div>
          <h2>{title}</h2>
          <small>
            {t.simulated ? "Demo · " : ""}
            {short(stop.reference)}
            {t.slot === 2 && " · Stop 2"} · Due {due}
          </small>
        </div>
        <div className="job-tools">
          {t.status === "ACCEPTED" &&
            stop.packageCount === stop.packageIds.length && (
              <RideButton variant="ghost"
                className="tiny debit"
                aria-label="Release delivery"
                onPress={() => askCancel(true)}
              >
                <X size={16} />
              </RideButton>
            )}
          {deliver && (
            <OrderContact
              api={api}
              token={token}
              path={"orders/" + stop.reference + "/chat"}
              waiting={false}
            />
          )}
          <OrderContact
            api={api}
            token={token}
            path={"orders/" + stop.reference + "/support"}
            waiting={t.supportWaiting}
          />
          <RideButton variant="ghost"
            className="text tiny"
            onPress={refresh}
            aria-label="Refresh trips"
          >
            <RefreshCw size={15} />
            <span className="sr-only">Refresh trips</span>
          </RideButton>
        </div>
      </div>
      <div hidden={compact} className="job-content">
        <div className="journey">
          {pickup}
          {destination}
        </div>

        {remaining < 0 && (
          <small className="debit">Running late · Check in with support</small>
        )}
        {t.delayMinutes > delayed && (
          <Panel
            title={"Kitchen delay · +" + t.delayMinutes + " min"}
            art="update"
            close={() => ack(t.delayMinutes)}
          >
            <p>Updated delivery target · {due}</p>
            <RideButton variant="ghost" className="text" onPress={() => ack(t.delayMinutes)}>
              Got it
            </RideButton>
          </Panel>
        )}
        {t.status === "EXCEPTION" ? (
          <p className="warning">
            Issue reported. Contact operations before leaving the shift.
          </p>
        ) : !t.ready && !deliver && !returning ? (
          <p className="warning">Assigned. Waiting for the kitchen.</p>
        ) : (
          <>
            {!deliver && !returning && (
              <div className="line parcel">
                <small>
                  Match label · {stop.packageCount - stop.packageIds.length + 1}{" "}
                  / {stop.packageCount}
                </small>
                <code>{stop.packageIds[0]}</code>
              </div>
            )}
            {expiredCode && (
              <div className="line expiry">
                <small>
                  Pickup code expired. Ask the kitchen for a new one.
                </small>
                <RideButton variant="ghost" className="tiny" onPress={refresh}>
                  Refresh
                </RideButton>
              </div>
            )}
            <RideForm
              className="handoff"

              key={path}
              onSubmit={(e) => {
                e.preventDefault();
                if(deliver && t.cashDue && !collected)return;
                handoff({pin:code,...(deliver&&t.cashDue?{cashCents:t.cashDue,tipCents:Math.round(Number(tip)*100)}:{})});
              }}
            >
              {deliver && !!t.cashDue && <>
              <label className="reason">Collected {money(t.cashDue)} in cash<RideInput type="checkbox" required checked={collected} onChange={e=>confirmCash(e.target.checked)}/></label>
              <label>Cash tip received · optional (€)<RideInput type="number" step="0.01" min="0" max="100" inputMode="decimal" value={tip} onChange={e=>setTip(e.target.value)}/></label>
              </>}
              <Code
                label={pin + " PIN"}
                invalid={invalid}
                change={(v) => {
                  setCode(v);
                  clearError();
                }}
              />
              {error && <p role="alert">{error}</p>}
              <div className="actions">
                <RideButton type="submit" variant="ghost" isDisabled={code.length !== 6 || invalid || expiredCode || (deliver && !!t.cashDue && !collected)}>
                  {label}
                </RideButton>
                {!deliver && (
                  <RideButton variant="ghost"
                    type="button"
                    className="scan"
                    aria-label="Scan kitchen QR"
                      isDisabled={expiredCode}
                    onPress={() => show(true)}
                  >
                    <QrCode />
                  </RideButton>
                )}
              </div>
            </RideForm>
            {!typing && !invalid && (
              <RideButton variant="ghost"
                className="primary start-handoff"
                onPress={() => focus(true)}
              >
                {deliver
                  ? "Arrived at destination"
                  : returning
                    ? "Return package"
                    : "Ready to collect"}
              </RideButton>
            )}
            {typing && !invalid && (
              <RideButton variant="ghost" className="tiny" onPress={() => focus(false)}>
                Show route
              </RideButton>
            )}
          </>
        )}
        {deliver && (
          <div className="line extras">
            <SharePosition api={api} token={token} id={t.id} />
            <RideButton variant="ghost" className="tiny" onPress={() => report(true)}>
              <TriangleAlert size={14} />
              Report delivery issue
            </RideButton>
          </div>
        )}
        <RideButton variant="ghost" className="tiny more-trip" onPress={() => expand(!expanded)}>
          {expanded ? "Hide details" : "Trip details"} {fee && " · " + fee}
          {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </RideButton>
        {expanded && (
          <section className="trip-extra">
            <div className="line">
              Packages<b>{stop.packageCount}</b>
            </div>
            {!details && <div className="line">
              Delivery pay<b>{fee || "Not specified"}</b>
            </div>}
            <RideButton variant="ghost" className="text" onPress={() => showPay(!details)}>
              {details ? "Hide payment" : "Payment details"}
            </RideButton>
            {details && (
              <div className="summary-box">
                <div className="line">
                  Order<b>{short(stop.reference)}</b>
                </div>
                <div className="line">
                  Delivery fee<b>{fee || "—"}</b>
                </div>
                <div className="line">
                  Pay on completion<b className="credit">{fee || "—"}</b>
                </div>
              </div>
            )}
            <RideButton variant="ghost" className="text" onPress={() => go("Help")}>
              <Headphones size={17} /> Support
            </RideButton>
          </section>
        )}
      </div>
      {cancel && (
        <Panel title="Release delivery" close={() => askCancel(false)}>
          <p>Why can’t you pick up this order?</p>
          <RideForm
            onSubmit={(e) => {
              e.preventDefault();
              askCancel(false);
              void submit("trips/" + t.id + "/release", { reason: cause });
            }}
          >
            {Object.entries({
              delay: "Kitchen delay",
              vehicle: "Vehicle issue",
              emergency: "Emergency",
            }).map(([v, label]) => (
              <label key={v} className="reason">
                {label}
                <RideInput
                  required
                  type="radio"
                  name="reason"
                  checked={cause === v}
                  onChange={() => choose(v)}
                />
              </label>
            ))}
            <div className="actions">
              <RideButton variant="ghost"
                type="button"
                className="text"
                onPress={() => askCancel(false)}
              >
                Back
              </RideButton>
              <RideButton type="submit" variant="ghost" className="reject" isDisabled={!cause}>
                Release
              </RideButton>
            </div>
          </RideForm>
        </Panel>
      )}
      {scan && (
        <Panel title="Scan kitchen QR" close={() => show(false)}>
          <Scanner
            action={returning ? "return" : "pickup"}
            onCode={(qr) => handoff({ qr })}
            onError={(message) => {
              show(false);
              fail(message);
            }}
          />
          <RideButton variant="ghost" onPress={() => show(false)}>Enter PIN instead</RideButton>
        </Panel>
      )}
      {issue && (
        <Panel title="Report delivery issue" close={() => report(false)}>
          <RideForm
            onSubmit={(e) => {
              e.preventDefault();
              void submit(
                "stops/" + stop.id + "/fail",
                Object.fromEntries(new FormData(e.currentTarget)),
                () => report(false),
              );
            }}
          >
            {Object.entries({
              no_answer: "No answer",
              wrong_address: "Incorrect address",
              damaged: "Damaged package",
              missing_items: "Missing items",
              inaccessible: "Cannot access building",
              refused: "Customer refused delivery",
              customer_did_not_pay: "Customer did not pay",
              return: "Return required",
            }).map(([v, text]) => (
              <label key={v} className="reason">
                {text}
                <RideInput
                  type="radio"
                  name="reason"
                  value={v}
                  checked={v === reason}
                  onChange={() => select(v)}
                />
              </label>
            ))}
            {reason==="customer_did_not_pay" && !!t.cashDue && <p className="warning">Keep the order and wait for dispatch. No cash will be recorded.</p>}{reason === "customer_did_not_pay" && !t.cashDue && (
              <p className="warning">
                This order is marked prepaid. Do not collect cash. Dispatch will
                verify payment before delivery resumes.
              </p>
            )}
            <RideTextArea
              name="note"
              maxLength={500}
              placeholder="Details for operations"
            />
            <div className="actions">
              <RideButton variant="ghost"
                type="button"
                className="text"
                onPress={() => report(false)}
              >
                Back
              </RideButton>
              <RideButton type="submit" variant="ghost" className="reject" isDisabled={!reason}>
                Report issue
              </RideButton>
            </div>
          </RideForm>
        </Panel>
      )}
    </article>
  );
}
