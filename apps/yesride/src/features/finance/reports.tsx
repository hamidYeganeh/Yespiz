import {Form as RideForm,Button as RideButton,TextArea as RideTextArea,Input as RideInput} from "@heroui/react";
import { Panel, Art } from "../../shared/elements";
import { useState } from "react";
import { Button, Card } from "@heroui/react";
import { Segment, MenuRow } from "../../shared/ride-kit";
import {
  ArrowUpRight,
  ArrowDownLeft,
  Plus,
  ChevronDown,
  ChevronRight,
  Clock,
  Gift,
  Package,
  Star,
  History,
  Wallet,
  ReceiptText,
} from "lucide-react";
import {
  type Dashboard,
  type Go,
  type Submit,
  type Page,
  type Past,
  type Entry,
  type Payout,
  money,
  short,
  date,
} from "../../shared/data";

type Props = {
  failure?: string;
  data: Dashboard;
  page: Page;
  go: Go;
  submit: Submit;
  review?: string;
};
function Review({ trip, submit, go }: { trip: Past; submit: Submit; go: Go }) {
  const [stars, rate] = useState(0);
  return (
    <div className="review">
      <article>
        <h2>Delivery complete</h2>
        {!!trip.cents && <h1>{money(trip.cents)}</h1>}
        <details>
          <summary>View details</summary>
          <p>
            {trip.branch} · {short(trip.reference)}
          </p>
          <p>
            {date(trip.time)} · {trip.packages}{" "}
            {trip.packages === 1 ? "package" : "packages"}
          </p>
        </details>
      </article>
      {trip.stars ? (
        <article>Feedback saved · {trip.stars}/5</article>
      ) : (
        <RideForm
          onSubmit={(e) => {
            e.preventDefault();
            void submit(
              "reviews",
              {
                tripId: trip.id,
                stars,
                note: String(new FormData(e.currentTarget).get("note") || ""),
              },
              () => go("Home"),
            );
          }}
        >
          <article>
            <Art name="rating" size={88} />
            <b>How did this delivery go?</b>
            <div className="stars">
              {[1, 2, 3, 4, 5].map((i) => (
                <RideButton variant="ghost"
                  type="button"
                  aria-label={i + " stars"}
                  aria-pressed={i <= stars}
                  key={i}
                  onPress={() => rate(i)}
                >
                  <Star fill={i <= stars ? "currentColor" : "none"} />
                </RideButton>
              ))}
            </div>
          </article>
          {!!stars && (
            <RideTextArea
              name="note"
              maxLength={500}
              placeholder="Optional feedback"
            />
          )}
          <RideButton type="submit" variant="ghost" isDisabled={!stars}>Send feedback</RideButton>
        </RideForm>
      )}
      <RideButton variant="ghost" className="text" onPress={() => go("Home")}>
        Back to map
      </RideButton>
    </div>
  );
}
function HistoryList({ data, submit, go }: Props) {
  const [filter, pick] = useState("All"),
    [day, choose] = useState(""),
    [selected, show] = useState("");
  const items = data.history.filter(
    (t) =>
      (filter === "All" || t.status === filter.toUpperCase()) &&
      (!day || localDay(t.time) === day),
  );
  const t = items.find((r) => r.id === selected);
  if (t)
    return (
      <>
        <RideButton variant="ghost" className="text" onPress={() => show("")}>
          ‹ All deliveries
        </RideButton>
        <h3>Delivery details</h3>
        <section className="summary-box">
          <small>Order</small>
          <b>
            {short(t.reference)} {t.simulated && " · Demo"}
          </b>
          <small>Restaurant</small>
          <b>
            {t.branch} · {t.packages}{" "}
            {t.packages === 1 ? "package" : "packages"}
          </b>
          {t.acceptedAt && <p>Accepted · {date(t.acceptedAt)}</p>}
          {t.pickedAt && <p>Picked up · {date(t.pickedAt)}</p>}
          <p>
            {t.status} · {date(t.time)}
          </p>
        </section>
        <h3>Payment details</h3>
        <section className="summary-box">
          <div className="line">
            Delivery earnings<b className="credit">{money(t.cents || 0)}</b>
          </div>
          {data.entries
            .filter((e) => e.tripId === t.id)
            .map((e) => (
              <div key={e.id} className="line">
                {e.description}
                <b>{money(e.cents)}</b>
              </div>
            ))}
        </section>
        {t.status === "DELIVERED" && (
          <details className="history-feedback">
            <summary>Delivery feedback</summary>
            <Review trip={t} submit={submit} go={go} />
          </details>
        )}
        <RideButton variant="ghost" className="text" onPress={() => go("Help")}>
          Support
        </RideButton>
      </>
    );
  return (
    <>
      <div className="chips">
        <Segment
          items={["All", "Delivered", "Returned"]}
          value={filter}
          select={pick}
        />
        <label className="date-filter">
          <RideInput
            type="date"
            aria-label="Delivery date"
            value={day}
            onChange={(e) => choose(e.target.value)}
          />
        </label>
      </div>
      {!items.length && (
        <div className="empty-art">
          <Art name="location" />
          <p>No deliveries for this selection.</p>
          <RideButton variant="ghost"
            onPress={() => {
              choose("");
              pick("All");
            }}
          >
            Clear filters
          </RideButton>
        </div>
      )}
      <div className="history-list">
        {items.map((t, i) => (
          <div key={t.id}>
            {(!i || localDay(t.time) !== localDay(items[i - 1].time)) && (
              <h3>
                {new Date(t.time).toLocaleDateString("en-GB", {
                  dateStyle: "medium",
                })}
              </h3>
            )}
            <RideButton variant="ghost" className="ledger" onPress={() => show(t.id)}>
              <span
                className={t.status === "DELIVERED" ? "positive" : "negative"}
              >
                <Package />
              </span>
              <span>
                <b>{t.branch + " · " + short(t.reference)}</b>
                <small>
                  {date(t.time)} · {t.status.toLowerCase()}
                </small>
                <small>
                  {t.packages} {t.packages === 1 ? "package" : "packages"}
                </small>
              </span>
              <ChevronRight size={17} />
            </RideButton>
          </div>
        ))}
      </div>
    </>
  );
}
function localDay(iso: string) {
  const t = new Date(iso);
  return new Date(t.getTime() - t.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
}
const earnings = (rows: Entry[]) =>
  rows
    .filter((e) => e.kind !== "withdrawal" && !e.depositId)
    .reduce((n, e) => n + e.cents, 0);
function isPenalty(e: Entry) {
  return e.category === "late" || e.category === "cancellation";
}
function Chart({ data, go, page }: Props) {
  const [net, setNet] = useState(false);
  const [period, choose] = useState("Daily"),
    [offset, select] = useState(0);
  const monthly = period === "Monthly";
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    if (monthly) {
      d.setDate(1);
      d.setMonth(d.getMonth() - 6 + i);
    } else d.setDate(d.getDate() - 6 + i);
    const prefix = localDay(d.toISOString()).slice(0, monthly ? 7 : 10);
    const entries = data.entries.filter(
      (t) => !t.depositId && localDay(t.time).startsWith(prefix),
    );
    const jobs = data.history.filter((t) =>
      localDay(t.time).startsWith(prefix),
    );
    return {
      prefix,
      entries,
      jobs,
      label: d.toLocaleString(
        "en-GB",
        monthly ? { month: "short" } : { weekday: "short" },
      ),
      cents: earnings(entries),
      count: jobs.filter((t) => t.status === "DELIVERED").length,
    };
  });
  const current = days[6 - offset],
    income = page === "Income";
  const values = days.map((d) => (income || net ? d.cents : d.count)),
    max = Math.max(1, ...values.map(Math.abs));
  const [detail, view] = useState(""),
    [row, open] = useState<Entry>();
  const sections = [
    {
      id: "delivery",
      label: "Delivery pay",
      rows: current.entries.filter(
        (e) =>
          e.kind === "delivery" ||
          (e.kind === "adjustment" && e.cents >= 0 && !e.depositId),
      ),
    },
    {
      id: "bonus",
      label: "Bonuses",
      rows: current.entries.filter((e) => e.kind === "bonus"),
    },
    {
      id: "debits",
      label: "Deductions",
      rows: current.entries.filter(
        (e) => e.kind === "adjustment" && e.cents < 0 && !isPenalty(e),
      ),
    },
    {
      id: "penalty",
      label: "Penalties",
      rows: current.entries.filter((e) => isPenalty(e) && e.cents < 0),
    },
  ];
  const group = sections.find((g) => g.id === detail);
  if (group)
    return (
      <>
        <div className="center category-art">
          <Art
            name={
              detail === "bonus"
                ? "gift"
                : detail === "penalty"
                  ? "warning"
                  : detail === "debits"
                    ? "deduction"
                    : "rating"
            }
            size={112}
          />
          <h1>{money(earnings(group.rows))}</h1>
          <p>
            {group.label} · {current.prefix}
          </p>
        </div>
        <div className="summary-box">
          <div className="line">
            Entries <b>{group.rows.length}</b>
          </div>
          <div className="line">
            Net earnings<b>{money(current.cents)}</b>
          </div>
        </div>
        <h3>{group.label}</h3>
        <div>
          {group.rows.map((e) => (
            <RideButton variant="ghost" className="ledger" key={e.id} onPress={() => open(e)}>
              <span className={e.cents > 0 ? "positive" : "negative"}>
                <ReceiptText />
              </span>
              <span>
                {e.description}
                <small>{date(e.time)}</small>
              </span>
              <b>{money(e.cents)}</b>
            </RideButton>
          ))}
        </div>
        <RideButton variant="ghost" onPress={() => view("")}>Back to report</RideButton>
        {row && <Receipt choice={row} close={() => open(undefined)} />}
      </>
    );
  return (
    <>
      <Segment
        items={["Daily", "Monthly"]}
        value={period}
        select={(v) => {
          choose(v);
          select(0);
        }}
      />
      {(!income || net) && (
        <>
          <div className="graph">
            {days.map((d, i) => (
              <RideButton variant="ghost"
                key={d.prefix}
                onPress={() => select(6 - i)}
                aria-pressed={current === d}
                aria-label={d.prefix}
              >
                <i
                  style={{
                    height: Math.max(4, (Math.abs(values[i]) / max) * 80) + "%",
                  }}
                />
                {d.label}
              </RideButton>
            ))}
          </div>
          <div className="center">
            <h1>{net ? money(current.cents) : current.count + " delivered"}</h1>
            <small>{current.prefix}</small>
          </div>
          <div className="summary-box">
            <div className="line">
              Returned <b>{current.jobs.length - current.count}</b>
            </div>
            <div className="line">
              Packages delivered
              <b>
                {current.jobs.reduce(
                  (n, j) => n + (j.status === "DELIVERED" ? j.packages : 0),
                  0,
                )}
              </b>
            </div>
          </div>
        </>
      )}
      {net ? (
        <RideButton variant="ghost" className="text" onPress={() => setNet(false)}>
          Back to report
        </RideButton>
      ) : (
        <>
          <RideButton variant="ghost" className="black" onPress={() => setNet(true)}>
            <span>{monthly ? "Monthly" : "Daily"} net earnings</span>
            <strong>{money(current.cents)}</strong>
          </RideButton>
          <div className="breakdown">
            {sections.map((g) => (
              <details name="earnings" key={g.id}>
                <summary>
                  <span>{g.label}</span>
                  <b
                    className={
                      g.id === "debits" || g.id === "penalty"
                        ? "debit"
                        : g.id === "bonus"
                          ? "credit"
                          : ""
                    }
                  >
                    {money(earnings(g.rows))}
                  </b>
                  <ChevronDown size={15} />
                </summary>
                {g.rows.length ? (
                  <>
                    {g.rows.slice(0, 3).map((e) => (
                      <div key={e.id} className="line">
                        <small>{e.description}</small>
                        <b>{money(e.cents)}</b>
                      </div>
                    ))}
                    <RideButton variant="ghost" className="text" onPress={() => view(g.id)}>
                      View all
                    </RideButton>
                  </>
                ) : (
                  <small>No entries.</small>
                )}
              </details>
            ))}
          </div>
        </>
      )}
      {!income && (
        <>
          <MenuRow
            label="Delivery history"
            icon={<History />}
            onSelect={() => go("History")}
          />
          <MenuRow
            label={income ? "Wallet" : "Earnings report"}
            icon={<Wallet />}
            onSelect={() => go(income ? "Wallet" : "Income")}
          />
        </>
      )}
    </>
  );
}
function Receipt({
  choice,
  close,
}: {
  choice: Entry | Payout;
  close: () => void;
}) {
  const payout = "status" in choice;
  return (
    <Panel
      full={!!(payout && choice.deposit && choice.status !== "pending")}
      title={
        payout
          ? choice.deposit
            ? choice.status === "paid"
              ? "Deposit confirmed"
              : choice.status === "rejected"
                ? "Deposit declined"
                : "Deposit"
            : "Withdrawal"
          : choice.description
      }
      art={
        payout && !choice.deposit
          ? undefined
          : payout
            ? choice.status === "paid"
              ? "done"
              : choice.status === "rejected"
                ? "blocked"
                : "phone"
            : choice.kind === "bonus"
              ? "gift"
              : choice.cents < 0
                ? isPenalty(choice)
                  ? "warning"
                  : "deduction"
                : "rating"
      }
      close={close}
    >
      <div className="receipt">
        <div>
          Amount<b>{money(choice.cents)}</b>
        </div>
        {payout && (
          <div>
            Status
            <b
              className={
                choice.status === "paid"
                  ? "credit"
                  : choice.status === "rejected"
                    ? "debit"
                    : ""
              }
            >
              {choice.status === "pending" && choice.forwardedAt
                ? "Forwarded"
                : choice.status}
            </b>
          </div>
        )}
        <div>
          Details
          <b>
            {payout ? choice.receipt || "Awaiting review" : choice.description}
          </b>
        </div>
        <div>
          {payout ? "Requested on" : "Date"}
          <b>{date(choice.time)}</b>
        </div>
        {payout && (
          <div>
            Method
            <b>{choice.method === "branch" ? "At branch" : "Bank transfer"}</b>
          </div>
        )}
        {payout && choice.forwardedAt && (
          <div>
            Forwarded<b>{date(choice.forwardedAt)}</b>
          </div>
        )}
        {payout && choice.resolvedAt && (
          <div>
            Processed on<b>{date(choice.resolvedAt)}</b>
          </div>
        )}
        <div>
          Reference<code>{choice.id}</code>
        </div>
      </div>
      <RideButton variant="ghost" onPress={close}>Done</RideButton>
    </Panel>
  );
}
function Method({
  value,
  select,
}: {
  value: string;
  select: (v: "bank" | "branch") => void;
}) {
  return (
    <div className="methods">
      {(["bank", "branch"] as const).map((v) => (
        <label key={v}>
          <span>
            {v === "bank" ? "Bank transfer" : "At branch"}
            <small>
              {v === "bank"
                ? "Via your finance team"
                : "With the branch manager"}
            </small>
          </span>
          <RideInput
            type="radio"
            name="method"
            value={v}
            checked={value === v}
            onChange={() => select(v)}
          />
        </label>
      ))}
    </div>
  );
}
function Cash({ data, go, page, submit, failure }: Props) {
  const [payCash,selectCash]=useState<string>();
  const { wallet, entries, payouts } = data;
  const [choice, choose] = useState<Entry | Payout>(),
    [amount, change] = useState(""),
    [confirm, ask] = useState(false);
  const [deposit, add] = useState(false),
    [method, select] = useState<"bank" | "branch">("bank");
  const pending = data.deposits?.find((p) => p.status === "pending");
  const noun = deposit ? "Deposit" : "Withdrawal";
  const cents = Math.round(Number(amount) * 100);
  const valid =
    /^\d+(\.\d{1,2})?$/.test(amount) &&
    cents > 0 &&
    cents <= 2147483647 &&
    (deposit ? !pending : cents <= wallet.available);
  const rows = [
    ...entries.filter((e) => !e.payoutId && !e.depositId),
    ...payouts,
    ...(data.deposits || []).map((d) => ({ ...d, deposit: true })),
  ].sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
  const full = page === "Transactions";
  const [receipt, requested] = useState(0);
  const [withdraw, setWithdraw] = useState(page === "Withdraw");
  const [filter, pick] = useState("All");
  const active = choice && rows.find((r) => r.id === choice.id);
  const visible = rows.filter(
    (e) =>
      filter === "All" ||
      (filter === "Credits"
        ? "kind" in e
          ? e.cents > 0
          : !!e.deposit
        : filter === "Debits"
          ? "kind" in e && e.cents < 0
          : "status" in e && !e.deposit),
  );
  const latest = payouts[0];
  function close() {
    select("bank");
    add(false);
    setWithdraw(false);
    ask(false);
    change("");
    if (page === "Withdraw") go("Wallet");
  }
  return (
    <>
      {!full ? (
        <>
          <Card className="balance">
            <Card.Content>
              <span>Available balance</span>
              <strong>{money(wallet.available)}</strong>
            </Card.Content>
          </Card>
          {!!data.cash?.length && <Card className="cash-custody"><Card.Header><Card.Title>Cash to return · {money(data.cash.filter(c=>!c.receivedAt).reduce((a,c)=>a+c.cents,0))}</Card.Title></Card.Header>
          <Card.Content>{data.cash.map(c=><div key={c.id} className="cash-row"><span><b>{c.branch} · {money(c.cents)}</b><small>{c.reference.slice(-6)}{c.tip?" · Tip kept "+money(c.tip):""}</small></span>
           {c.receivedAt?<small>Settled</small>:c.handedAt?<small>Awaiting receipt</small>:<Button variant="secondary" onPress={()=>selectCash(c.id)}>Hand over</Button>}
           {payCash===c.id && <Panel title="Cash handover" close={()=>selectCash(undefined)}><p>Confirm you gave {money(c.cents)} to {c.branch}. The restaurant must confirm receipt separately.</p><Button onPress={()=>void submit("cash/"+c.id+"/handover",{},()=>selectCash(undefined))}>I handed over the cash</Button><Button variant="ghost" onPress={()=>selectCash(undefined)}>Back</Button></Panel>}
          </div>)}</Card.Content></Card>}
          <div className="quick">
            <RideButton variant="ghost" onPress={() => go("Transactions")}>
              <Clock />
              Transactions
            </RideButton>
            <RideButton variant="ghost" onPress={() => setWithdraw(true)}>
              <ArrowUpRight />
              Withdraw
            </RideButton>
            <RideButton variant="ghost"
              onPress={() => {
                if (pending) return choose(pending);
                add(true);
                setWithdraw(true);
              }}
            >
              <Plus />
              {pending ? "Pending" : "Add funds"}
            </RideButton>
          </div>
          {data.reminder && (
            <RideButton variant="ghost"
              className={
                "settlement " +
                (data.reminder.overdue ? "failed-note" : "warning")
              }
              onPress={() => go("Help")}
            >
              <b>
                {data.reminder.overdue
                  ? "Settlement overdue"
                  : "Upcoming settlement"}{" "}
                · {date(data.reminder.dueAt)}
              </b>
              <span>{data.reminder.description}</span>
            </RideButton>
          )}
          {pending ? (
            <RideButton variant="ghost" className="warning" onPress={() => choose(pending)}>
              Deposit awaiting confirmation · {money(pending.cents)}
            </RideButton>
          ) : wallet.held > 0 ? (
            <RideButton variant="ghost"
              className="warning"
              onPress={() =>
                choose(payouts.find((p) => p.status === "pending"))
              }
            >
              {money(wallet.held)} awaiting settlement
            </RideButton>
          ) : (
            latest?.resolvedAt && (
              <RideButton variant="ghost"
                className={
                  latest.status === "paid" ? "paid-note" : "failed-note"
                }
                onPress={() => choose(latest)}
              >
                Withdrawal {latest.status} · View receipt
              </RideButton>
            )
          )}
          <div className="line last">
            <h2>Latest transactions</h2>
            <RideButton variant="ghost" className="tiny" onPress={() => go("Transactions")}>
              View all
            </RideButton>
          </div>
        </>
      ) : (
        <div className="chips">
          <Segment
            items={["All", "Credits", "Debits", "Withdrawals"]}
            value={filter}
            select={pick}
          />
        </div>
      )}
      {!visible.length && (
        <div className="empty-art">
          <Art name="deduction" size={80} />
          <p>Your transactions will appear here.</p>
        </div>
      )}
      <div className="ledger-list">
        {visible.slice(0, full ? visible.length : 6).map((row) => {
          const positive = "kind" in row && row.cents > 0;
          return (
            <RideButton variant="ghost" className="ledger" key={row.id} onPress={() => choose(row)}>
              <span className={positive ? "positive" : "negative"}>
                {positive ? (
                  row.kind === "bonus" ? (
                    <Gift />
                  ) : (
                    <ArrowDownLeft />
                  )
                ) : (
                  <ArrowUpRight />
                )}
              </span>
              <span>
                <b>
                  {"kind" in row
                    ? row.kind
                    : (row.deposit ? "Deposit" : "Withdrawal") +
                      " · " +
                      row.status}
                </b>
                <small>{date(row.time)}</small>
              </span>
              <b>
                {money(
                  "status" in row && !row.deposit && row.status !== "rejected"
                    ? -row.cents
                    : row.cents,
                )}
              </b>
            </RideButton>
          );
        })}
      </div>
      {active && <Receipt choice={active} close={() => choose(undefined)} />}
      {receipt > 0 && (
        <Panel
          art="done"
          full
          title={noun + " requested"}
          close={() => {
            requested(0);
            close();
          }}
        >
          <div className="receipt">
            <div>
              Amount<b>{money(receipt)}</b>
            </div>
            <div>
              Status<b>Awaiting review</b>
            </div>
          </div>
          <p>
            {deposit ? "Only payments confirmed by finance are credited. " : ""}
            Track settlement in Transactions.
          </p>
          <RideButton variant="ghost" className="ink" onPress={() => go("Transactions")}>
            Transactions
          </RideButton>
        </Panel>
      )}
      {withdraw && (
        <Panel
          title={
            confirm
              ? "Review " + noun.toLowerCase()
              : deposit
                ? "Add funds"
                : "Withdraw from wallet"
          }
          close={close}
        >
          <RideForm
            className="payout"
            onSubmit={(e) => {
              e.preventDefault();
              if (!valid) return;
              if (!confirm) return ask(true);
              void submit(
                deposit ? "deposits" : "payouts",
                { cents, method },
                () => {
                  setWithdraw(false);
                  ask(false);
                  change("");
                  requested(cents);
                },
              );
            }}
          >
            {failure && <p role="alert">{failure}</p>}
            {!confirm ? (
              <>
                <label>
                  Amount in EUR
                  <RideInput
                    value={amount}
                    onChange={(e) => change(e.target.value.replace(",", "."))}
                    inputMode="decimal"
                    placeholder="0.00"
                  />
                </label>
                <div className="presets">
                  {[10, 25, 50].map((n) => (
                    <RideButton variant="ghost"
                      type="button"
                      className="text"
                      key={n}
                      isDisabled={!deposit && wallet.available < n * 100}
                      onPress={() => change(String(n))}
                    >
                      €{n}
                    </RideButton>
                  ))}
                  {!deposit && (
                    <RideButton variant="ghost"
                      type="button"
                      className="text"
                      onPress={() =>
                        change((wallet.available / 100).toFixed(2))
                      }
                    >
                      Use full balance
                    </RideButton>
                  )}
                </div>
                <div className="line">
                  <small>Available</small>
                  <b>{money(wallet.available)}</b>
                </div>
                {!deposit && (
                  <div className="method-options">
                    <Method value={method} select={select} />
                  </div>
                )}
                {!!amount && !valid && (
                  <p role="alert">
                    {deposit
                      ? "Check your deposit amount and pending requests."
                      : "Enter a positive amount within your available balance."}
                  </p>
                )}
                <div className="actions">
                  <Button
                    type="submit"
                    className="primary ink"
                    isDisabled={!valid}
                  >
                    Review request
                  </Button>
                  <RideButton variant="ghost" type="button" className="text" onPress={close}>
                    Cancel
                  </RideButton>
                </div>
              </>
            ) : (
              <>
                <div className="receipt">
                  <div>
                    Amount<b>{money(cents)}</b>
                  </div>
                  <div>
                    {deposit ? "Available now" : "Remaining balance"}
                    <b>{money(wallet.available - (deposit ? 0 : cents))}</b>
                  </div>
                </div>
                <Method value={method} select={select} />
                <p className="warning">
                  {deposit
                    ? "Report a payment you’ve already made. Finance verifies it before crediting your balance."
                    : "Funds are reserved until finance settles this request."}
                </p>
                <div className="actions">
                  <RideButton type="submit" variant="ghost" isDisabled={!valid} className="ink">
                    {deposit ? "Request credit" : "Confirm withdrawal"}
                  </RideButton>
                  <RideButton variant="ghost"
                    type="button"
                    className="text"
                    onPress={() => ask(false)}
                  >
                    Edit amount
                  </RideButton>
                </div>
              </>
            )}
          </RideForm>
        </Panel>
      )}
    </>
  );
}
export function Reports(props: Props) {
  if (props.page === "History") return <HistoryList {...props} />;
  if (props.page === "Feedback") {
    const trip = props.data.history.find((t) => t.id === props.review);
    return trip ? (
      <Review trip={trip} go={props.go} submit={props.submit} />
    ) : (
      <p>Refreshing delivery receipt…</p>
    );
  }
  if (["Performance", "Income"].includes(props.page))
    return <Chart {...props} />;
  return <Cash {...props} />;
}
