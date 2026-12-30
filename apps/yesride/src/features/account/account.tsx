import { Choice, VehicleChoice } from "../../shared/choice";
import { Link as UiLink } from "@heroui/react";
import {Switch} from "@heroui/react";
import {Button as RideButton,Form as RideForm,TextArea as RideTextArea,Input as RideInput} from "@heroui/react";
import { alerts, notifyOffer } from "./alerts";
import { hasDevice } from "../../shared/device";
import { Privacy } from "./privacy";
import { useState } from "react";
import { MenuRow } from "../../shared/ride-kit";
import {
  CircleUserRound,
  Sun,
  Pencil,
  Package,
  Wallet,
  ShieldAlert,
  CalendarDays,
  Truck,
  Store,
  History,
  Headphones,
  LogOut,
  SlidersHorizontal,
  Bell,
  Check,
  Phone,
} from "lucide-react";
import {
  type Dashboard,
  type Profile,
  type Link,
  type Go,
  type Submit,
  type Page,
  date,
} from "../../shared/data";
import { ChangePhone } from "./change-phone";
type Props = {
  activeShift: boolean;
  expired: () => void;
  token: string;
  profile: Profile;
  links: Link[];
  phone: string;
  accountId: string;
  submit: Submit;
  go: Go;
  page: Page;
  logout: () => void;
  data?: Dashboard;
  refresh: () => void;
};
import { Art, Panel, Fleet, ThemeChoice } from "../../shared/elements";
export function Restaurants({
  links,
  submit,
  go,
  accountId,
  refresh,
}: Pick<Props, "links" | "submit" | "go" | "accountId" | "refresh">) {
  const [leaving, setLeaving] = useState<Link>();
  return (
    <>
      <h2>Restaurant invitations</h2>
      <p>Share your courier ID with the restaurant.</p>
      <code>{accountId}</code>
      {!links.length && <p>No invitations yet.</p>}
      {links.map((l) => (
        <article key={l.id}>
          <h3>{l.restaurantName}</h3>
          <small>{l.status}</small>
          {l.status === "INVITED" && (
            <div className="actions">
              {["accept", "decline"].map((action) => (
                <RideButton variant="ghost"
                  key={action}
                  className={action === "accept" ? "" : "text"}
                  onPress={() =>
                    void submit("invitations/" + l.id + "/" + action, {
                      expectedVersion: l.version,
                    })
                  }
                >
                  {action === "accept" ? "Accept invitation" : "Decline"}
                </RideButton>
              ))}
            </div>
          )}
          {["ACTIVE", "SUSPENDED", "INCOMPLETE"].includes(l.status) && (
            <RideButton variant="ghost"
              className="text"
              onPress={() => setLeaving(l)}
            >
              Leave fleet
            </RideButton>
          )}
        </article>
      ))}
      {leaving && (
        <Panel title="Leave fleet?" close={() => setLeaving(undefined)} art="warning">
          <p>You’ll need a new invitation to rejoin {leaving.restaurantName}.</p>
          <div className="actions">
            <RideButton variant="ghost" onPress={() => setLeaving(undefined)}>Cancel</RideButton>
            <RideButton variant="danger" onPress={() => {
              setLeaving(undefined);
              void submit("restaurants/memberships/" + leaving.id + "/leave", {
                expectedVersion: leaving.version,
              });
            }}>Leave fleet</RideButton>
          </div>
        </Panel>
      )}
      <MenuRow
        label="Courier profile"
        icon={<CircleUserRound />}
        onSelect={() => go("Account")}
      />
      <RideButton variant="ghost" className="text" onPress={refresh}>
        Refresh
      </RideButton>
    </>
  );
}
const topics = [
  {
    label: "Delivery",
    icon: Package,
    questions: [
      [
        "What if the customer is unavailable?",
        "Message the customer from the delivery sheet. Report a delivery issue and wait for operations to confirm a retry or return.",
      ],
      [
        "How do I collect several packages?",
        "Check each label against the package ID. Scan the matching QR or enter the pickup code for each one.",
      ],
    ],
  },
  {
    label: "Payment",
    icon: Wallet,
    questions: [
      [
        "When does a withdrawal arrive?",
        "Open Wallet and select the request to see its current status and receipt. The requested balance stays reserved during review.",
      ],
      [
        "How do I check my earnings?",
        "Open the earnings report in Wallet. Choose Daily or Monthly, then open a payment category.",
      ],
    ],
  },
  {
    label: "Account",
    icon: Truck,
    questions: [
      [
        "How do I start a shift?",
        "Accept a restaurant invitation and wait for a scheduled shift. Use the power button, then scan the kitchen QR or enter its six-digit PIN.",
      ],
      [
        "How do I change my number?",
        "Finish your shift first. Open Courier profile, then verify both phone numbers.",
      ],
    ],
  },
  {
    label: "Safety",
    icon: ShieldAlert,
    questions: [
      [
        "How do I get urgent help?",
        "Move to safety. Use the emergency call button in Safety & help for urgent assistance. Tickets may take time to review.",
      ],
    ],
  },
];
function Help({ data, submit, page, go }: Props) {
  const [body, draft] = useState("");
  const safety = page === "Safety";
  const [sent, set] = useState(false),
    [filter, pick] = useState(safety ? "Safety" : ""),
    [question, show] = useState<string[]>(),
    [writing, write] = useState(false);
  const current = topics.find((t) => t.label === filter);
  return (
    <>
      {safety && !writing && (
        <article className="center safety-page">
          <Art name="safety" />
          <h2>Need urgent help?</h2>
          <p>
            Move to a safe place. Support tickets are not monitored as an
            emergency service.
          </p>
          <UiLink data-yp-control="" className="call" href="tel:112">
            <Phone size={17} /> Call 112 · EU emergency
          </UiLink>
        </article>
      )}
      {!safety && !question && !writing && (
        <>
          {filter ? (
            <RideButton variant="ghost" className="tiny" onPress={() => pick("")}>
              ‹ All categories
            </RideButton>
          ) : (
            <>
              <h3>Categories</h3>
              <div className="categories">
                {topics.map(({ label, icon: Icon }) => (
                  <RideButton variant="ghost"
                    key={label}
                    aria-pressed={filter === label}
                    onPress={() => {
                      pick(filter === label ? "" : label);
                      write(false);
                    }}
                  >
                    <Icon />
                    {label}
                  </RideButton>
                ))}
              </div>
            </>
          )}
          <h3>{filter || "Frequently asked questions"}</h3>
          <div className="grouped faq">
            {(current ? [current] : topics).flatMap((t) =>
              t.questions.map((q) => (
                <RideButton variant="ghost"
                  key={q[0]}
                  onPress={() => {
                    show(q);
                    pick(t.label);
                    write(false);
                  }}
                >
                  {q[0]} <span>›</span>
                </RideButton>
              )),
            )}
          </div>
        </>
      )}
      {question && (
        <>
          <RideButton variant="ghost"
            className="tiny"
            onPress={() => {
              if (!writing) show(undefined);
              write(false);
            }}
          >
            ‹ All questions
          </RideButton>
          <h2 className="help-topic">{question[0]}</h2>
          {!writing && <p>{question[1]}</p>}
          {filter === "Safety" && (
            <RideButton variant="ghost" onPress={() => go("Safety")}>Safety & help</RideButton>
          )}
        </>
      )}
      {!writing ? (
        <RideButton variant="ghost" className="contact-btn" onPress={() => write(true)}>
          <Headphones size={18} />
          Contact support
        </RideButton>
      ) : (
        <RideForm
          className="ticket"
          onSubmit={(e) => {
            e.preventDefault();
            void submit(
              "tickets",
              Object.fromEntries(new FormData(e.currentTarget)),
              () => set(true),
            );
          }}
        >
          {!question && (
            <RideButton variant="ghost"
              type="button"
              className="tiny text"
              onPress={() => write(false)}
            >
              ‹ Cancel
            </RideButton>
          )}
          <div hidden={!!question}>
            <Choice label="Topic" name="subject" defaultValue={filter || "Delivery"} options={["Account", "Payment", "Delivery", "Safety", "Other"].map(id => ({id, label: id}))} />
          </div>
          <label>
            Details
            <RideTextArea
              placeholder="How can we help?"
              required
              minLength={3}
              maxLength={1000}
              name="body"
              value={body}
              onChange={(e) => draft(e.target.value)}
            />
          </label>
          <RideButton type="submit" variant="ghost" isDisabled={body.trim().length < 3} className="ink">
            Send request
          </RideButton>
        </RideForm>
      )}
      {sent && (
        <Panel
          title="Request received"
          art="support"
          close={() => {
            set(false);
            draft("");
            write(false);
          }}
        >
          <p role="status">Request received. Check Alerts for the reply.</p>
          <RideButton variant="ghost" className="ink" onPress={() => go("Home")}>
            Back to map
          </RideButton>
        </Panel>
      )}
      {!writing && !question && !!data?.tickets.length && <h3>My tickets</h3>}
      {!writing &&
        !question &&
        data?.tickets.map((t) => (
          <details key={t.id}>
            <summary>
              {t.subject} · {date(t.time)}
            </summary>
            <p>{t.body}</p>
            <strong>{t.reply || "Awaiting reply"}</strong>
          </details>
        ))}
    </>
  );
}
function Settings({ token,accountId }: { token: string;accountId:string }) {
  const [buzz, updateBuzz] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(
      ["offer", "messages", "change", "complete"].map((k) => [
        k,
        localStorage.getItem("ride-buzz-" + k) === "on",
      ]),
    ),
  );
  const [usage,shareUsage]=useState(()=>localStorage.getItem("ride-usage:"+accountId)==="yes");
  const [info, set] = useState(""),
    [size, setSize] = useState(
      () => localStorage.getItem("ride-size") || "normal",
    ),
    [reduced, setReduced] = useState(
      () => localStorage.getItem("ride-motion") === "off",
    ),
    [enabled, setEnabled] = useState(
      () => localStorage.getItem("ride-alerts") === "yes",
    ),
    [pending, setPending] = useState(false);
  const toggle = (name: string, value: string) => {
    localStorage.setItem("ride-" + name, value);
    window.dispatchEvent(new Event("ride-settings"));
    set("Preferences saved.");
  };
  return (
    <>
      <div className="grouped">
        <h3>
          <Sun size={18} />
          Appearance
        </h3>
        <ThemeChoice />
 <label className="reason">Share usage with Yespiz<RideInput type="checkbox" checked={usage} onChange={e=>{shareUsage(e.target.checked);localStorage.setItem("ride-usage:"+accountId,e.target.checked?"yes":"no")}}/></label><small>Optional. Admins can see pages and completed actions linked to your account for 30 days.</small>
      </div>
      <div className="grouped">
        <h3>Text size</h3>
        <div className="segment appearance">
          {["small", "normal", "large"].map((key) => (
            <RideButton variant="ghost"
              key={key}
              aria-pressed={key === size}
              onPress={() => {
                toggle("size", key);
                setSize(key);
              }}
            >
              {key}
            </RideButton>
          ))}
        </div>
        <Switch
          className="text preference"
          
          isSelected={reduced}
          onChange={() => {
            toggle("motion", reduced ? "on" : "off");
            setReduced(!reduced);
          }}
        ><Switch.Content>
          Reduced motion
        <Switch.Control><Switch.Thumb/></Switch.Control></Switch.Content></Switch>
      </div>
      <h3>Delivery alerts</h3>
      <div className="grouped">
        <Switch
          className="text preference"
          
          isSelected={enabled}
          isDisabled={pending}
          onChange={async () => {
            setPending(true);
            try {
              set(await alerts(token));
              setEnabled(localStorage.getItem("ride-alerts") === "yes");
            } catch {
              set("Unable to update notifications.");
            } finally {
              setPending(false);
            }
          }}
        ><Switch.Content>
          <span>
            System notifications<small>{process.env.NEXT_PUBLIC_YESRIDE_PUSH === "1" ? "Receive alerts for new offers" : "New offers while YesRide is running"}</small>
          </span>
        <Switch.Control><Switch.Thumb/></Switch.Control></Switch.Content></Switch>
      </div>
      {enabled && hasDevice() && <RideButton variant="ghost" className="text" onPress={() => {
        void notifyOffer(true).then(() => set("Test notification sent."), () => set("Check notification settings."));
      }}>Test notification</RideButton>}
      <h3>Vibration</h3>
      <div className="grouped">
        {Object.entries({
          offer: "New offer",
          messages: "Support or customer message",
          change: "Assignment change",
          complete: "Confirmed delivery",
        }).map(([k, v]) => (
          <Switch
            key={k}
            className="text preference"
            
            isSelected={buzz[k]}
            onChange={() => {
              toggle("buzz-" + k, buzz[k] ? "off" : "on");
              updateBuzz({ ...buzz, [k]: !buzz[k] });
              if (!buzz[k]) {
                if (navigator.vibrate) navigator.vibrate(45);
                else set("Vibration is unavailable on this device.");
              }
            }}
          ><Switch.Content>
            <span>
              {v}
              <small>While YesRide is open</small>
            </span>
          <Switch.Control><Switch.Thumb/></Switch.Control></Switch.Content></Switch>
        ))}
      </div>
      <p role="status">{info}</p>
      <Privacy token={token} />
    </>
  );
}
export function Account(props: Props) {
  const { profile: p, page, links, submit, go, logout, data, phone } = props;
  const [exit, confirm] = useState(false);
  if (page === "Restaurants") return <Restaurants {...props} />;
  if (page === "Settings") return <Settings token={props.token} accountId={props.accountId}/>;
  if (page === "Help" || page === "Safety") return <Help {...props} />;
  if (page === "Alerts") {
    const ids = data?.notices.filter((m) => m.fresh).map((m) => m.id) ?? [];
    return (
      <>
        {!!ids.length && (
          <RideButton variant="ghost"
            className="text"
            onPress={() =>
              void submit("notices/read", { ids }, undefined, "PUT")
            }
          >
            <Check size={18} />
            Mark all as read
          </RideButton>
        )}
        {data?.announcement&&<article className="grouped"><h3>{data.announcement.headline}</h3><p>{data.announcement.message}</p></article>}
        {!data?.announcement&&!data?.notices.length && (
          <div className="empty-art">
            <Art name="bell" />
            <h2>No messages yet.</h2>
            <p>Updates about your shifts and deliveries will appear here.</p>
            <RideButton variant="ghost" className="ink" onPress={props.refresh}>
              Refresh
            </RideButton>
          </div>
        )}
        {data?.notices.map((m) => (
          <RideButton variant="ghost"
            className="notice"
            key={m.id}
            onPress={() => {
              if (m.fresh)
                void submit("notices/read", { ids: [m.id] }, undefined, "PUT");
              go(
                m.title.includes("Wallet") || m.title.includes("Withdrawal")
                  ? "Wallet"
                  : m.title.includes("Shift")
                    ? "Schedule"
                    : m.title.includes("Restaurant")
                      ? "Restaurants"
                      : m.title.includes("delivery")
                        ? "Home"
                        : "Help",
              );
            }}
          >
            <b>
              {m.fresh && "● "}
              {m.title}
            </b>
            <p>{m.body}</p>
            <small>{date(m.time)}</small>
          </RideButton>
        ))}
      </>
    );
  }

  if (page === "Vehicle")
    return (
      <>
        <div className="garage">
          <Fleet type={p.vehicleType} />
        </div>
        {Object.entries({
          Courier: p.name,
          "Vehicle type": p.vehicleType,
          Model: p.model,
          "License plate": p.plate,
        }).map(([label, v]) => (
          <div className="info-row" key={label}>
            <small>{label}</small>
            {v || "—"}
          </div>
        ))}
        <RideButton variant="ghost" className="text" onPress={() => go("Account")}>
          Edit details
        </RideButton>
      </>
    );
  if (page === "Account")
    return (
      <div className="editor">
        <Fleet type="avatar" />
        <ChangePhone
          activeShift={props.activeShift}
          token={props.token}
          current={phone}
          signedOut={props.expired}
        />
        <RideForm
          onSubmit={(e) => {
            e.preventDefault();
            void submit(
              "profile",
              Object.fromEntries(new FormData(e.currentTarget)),
              () => go("Profile"),
              "PUT",
            );
          }}
        >
          <label>
            Name
            <RideInput name="name" required maxLength={100} defaultValue={p.name} />
          </label>
          <VehicleChoice initial={p.vehicleType} />
          <label>
            Model
            <RideInput name="model" defaultValue={p.model} maxLength={100} />
          </label>
          <label>
            License plate
            <RideInput name="plate" defaultValue={p.plate} maxLength={500} />
          </label>
          <label>Base city<RideInput name="city" autoComplete="address-level2" maxLength={80} defaultValue={p.city}/></label>
          <label>Preferred language<RideInput name="language" maxLength={40} defaultValue={p.language}/></label>
          <label>Emergency contact · optional<RideInput name="emergencyContact" type="tel" maxLength={24} defaultValue={p.emergencyContact}/></label>
          <RideButton type="submit" variant="ghost">Save profile</RideButton>
        </RideForm>
      </div>
    );
  return (
    <>
      {links.some((l) => l.status === "INVITED") && (
        <RideButton variant="ghost" className="activation-alert" onPress={() => go("Restaurants")}>
          <Store size={20} />
          Restaurant invitation <b>Review</b>
        </RideButton>
      )}
      <RideButton variant="ghost" className="person" onPress={() => go("Account")}>
        <Fleet type="avatar" />
        <span>
          <b>{p.name}</b>
          <small>Courier{data?.rating?.count?" · ★ "+data.rating.score+" ("+data.rating.count+")":""}</small>
        </span>
        <Pencil size={17} />
      </RideButton>
      <RideButton variant="ghost" className="vehicle" onPress={() => go("Vehicle")}>
        <span className="vehicle-preview">
          <Fleet type={p.vehicleType} />
        </span>
        <span className={p.plate ? "plate" : ""}>
          <b>{p.plate || p.model || p.vehicleType || "My vehicle"}</b>
          {!p.plate && <small>Vehicle details</small>}
        </span>
      </RideButton>
      <div className="grouped">
        <MenuRow
          icon={<CircleUserRound />}
          label="Courier profile"
          onSelect={() => go("Account")}
        />
        <MenuRow
          icon={<History />}
          label="Delivery history"
          onSelect={() => go("History")}
        />
        <MenuRow
          icon={<Bell />}
          label="Alerts"
          detail={
            data?.notices.some((n) => n.fresh) ? <i className="unread" /> : null
          }
          onSelect={() => go("Alerts")}
        />
        <MenuRow
          icon={<SlidersHorizontal />}
          label="Accessibility & settings"
          onSelect={() => go("Settings")}
        />
        <MenuRow
          icon={<Headphones />}
          label="Help & support"
          onSelect={() => go("Help")}
        />
      </div>
      <div className="grouped">
        <h3>
          <Sun size={18} />
          Appearance
        </h3>
        <ThemeChoice />
      </div>
      <div className="grouped">
        <MenuRow
          icon={<Store />}
          label="Restaurants"
          detail={links.length}
          onSelect={() => go("Restaurants")}
        />
        <MenuRow
          icon={<CalendarDays />}
          label="My shifts"
          onSelect={() => go("Schedule")}
        />
        <MenuRow
          icon={<LogOut />}
          label="Sign out"
          onSelect={() => confirm(true)}
        />
      </div>
      {exit && (
        <Panel
          title="Sign out of YesRide?"
          art="logout"
          close={() => confirm(false)}
        >
          <p>
            Signing out won’t end an active shift. You’ll need an SMS code to
            sign in again.
          </p>
          <div className="actions">
            <RideButton variant="ghost" className="text" onPress={() => confirm(false)}>
              Stay
            </RideButton>
            <RideButton variant="ghost" className="reject" onPress={logout}>
              Sign out
            </RideButton>
          </div>
        </Panel>
      )}
    </>
  );
}
