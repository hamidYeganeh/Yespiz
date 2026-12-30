import { Choice } from "../../shared/choice";
import {Button as RideButton} from "@heroui/react";
import {useJourney} from "../insights/journey";
import { vibrate, notifyOffer } from "../account/alerts";
import {
  addTransitionType,
  startTransition,
  useCallback,
  useEffectEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { FloatingNavigation } from "../../shared/ride-kit";
import {
  House,
  ChartNoAxesColumn,
  Power,
  Wallet,
  UserRound,
  Bell,
  ArrowLeft,
  Headphones,
  RefreshCw,
  Headset,
  Navigation,
  ShieldAlert,
} from "lucide-react";
import { api } from "../../shared/api";
import { sendTripCommand } from "../../shared/trip-command";
import { type Shift, type Trip, Directions, Schedule } from "../shifts/shifts";
import {
  money,
  type Profile,
  type Dashboard,
  type Page,
  type Link,
  type Submit,
} from "../../shared/data";
import { Availability, OfferRules } from "../shifts/availability";
import { Art, Panel } from "../../shared/elements";
import { Street } from "../delivery/street";
import { SafetyReport, Batch } from "../delivery/dispatch";
import { Mission } from "../delivery/mission";
import { Account, Restaurants } from "../account/account";
import { Reports } from "../finance/reports";
import { PageTransition } from "../../shared/page-transition";

type Props = {
  token: string;
  phone: string;
  accountId: string;
  logout: () => void;
  expired: () => void;
  authError: string;
};
type Cached = {
  address: string;
  notes?: string;
  point?: Trip["branchPoint"];
  at: number;
};
const mainTabs: Page[] = ["Home", "Performance", "Wallet", "Profile"];
type State = { shifts: Shift[]; profile: Profile; links: Link[] };
const titles: Partial<Record<Page, string>> = {
  Help: "Help & support",
  History: "Delivery history",
  Schedule: "My shifts",
  Income: "Earnings report",
  Account: "Courier profile",
  Vehicle: "My vehicle",
  Feedback: "Delivery receipt",
  Safety: "Safety & help",
};
export function Ride({
  token,
  phone,
  accountId,
  logout,
  expired,
  authError,
}: Props) {
  const [hidePair, hide] = useState(false);
  const [pairPreview, preview] = useState("");
  const [reporting, reportSafety] = useState(false);
  const [partner, choosePartner] = useState("");
  const [safety, help] = useState(false),
    [removed, notice] = useState(false);
  const completed = useRef(""),
    lastAssigned = useRef("");
  const [activation, activate] = useState(false);
  const [page, setPage] = useState<Page>("Home"),
    [data, setData] = useState<Dashboard>(),
    [state, save] = useState<State>();
  const [trips, setTrips] = useState<Trip[]>(),
    [selected, pick] = useState(""),
    [review, rate] = useState("");
  const [busy, wait] = useState(false),
    [error, fail] = useState(""),
    [offline, disconnect] = useState(false),
    [stale, unavailable] = useState(false),
    [deskError, deskFail] = useState(false);
  const [cached, remember] = useState<Cached>(),
    [revision, reload] = useState(0);
  const lastMessage = useRef<string | undefined>(undefined);
  const pendingWithdrawal = useRef<{ body: string; key: string } | null>(null);
  const changing = useRef(false),
    generation = useRef(0),
    lastOffer = useRef(""),
    expire = useRef(expired);
  useEffect(() => {
    expire.current = expired;
  }, [expired]);
  const refresh = useCallback(() => reload((v) => v + 1), []);
  const active = state?.shifts.find((s) => s.status === "ACTIVE");
  const canStart =
    !active &&
    state?.shifts.some((s) => s.canCheckIn) &&
    state.links.some((l) => l.status === "ACTIVE");
  const invitation =
    state?.links.some((l) => l.status === "INVITED") &&
    !state.links.some((l) => l.status === "ACTIVE" || l.status === "SUSPENDED");
  const activeId = active?.id;
  const trip = trips?.find((t) => t.id === selected) ?? trips?.[0];
  const logAction=useJourney(token,accountId,page,trip?.status);
  const currentTrip = useRef<string | undefined>(undefined);
  useEffect(() => {
    currentTrip.current = trip?.id;
  }, [trip?.id]);
  const options = trips?.filter(
    (t) => t.offerId && trip?.pairWith?.includes(t.offerId),
  );
  const pair = options?.find((t) => t.id === partner) ?? options?.[0];
  const paused = active?.safetyPaused || trip?.safetyPaused;
  const waypoint =
    trip?.status === "PICKED_UP" ? trip.stops[0].point : trip?.branchPoint;
  const home = page === "Home";
  const openNotification = useEffectEvent((target: unknown) => {
    if (localStorage.getItem("ride-alerts") === "yes") {
      go(target === "Home" ? "Home" : "Alerts");
      refresh();
    }
  });
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_YESRIDE_PUSH !== "1") return;
    let alive = true;
    const subscription = import("@capacitor/push-notifications").then(({ PushNotifications }) =>
      PushNotifications.addListener("pushNotificationActionPerformed", event => {
        if (alive) openNotification(event.notification.data?.target);
      }),
    ).catch(() => undefined);
    return () => {
      alive = false;
      void subscription.then(handle => handle?.remove());
    };
  }, []);
  function go(next: Page) {
    if (next === page) return;
    // A collection can arrive after the last dashboard poll.
    if (next === "Wallet") refresh();
    activate(false);
    if (next !== "Home")
      window.history.pushState({ yesride: next }, "", "#" + next.toLowerCase());
    else
      window.history.replaceState(
        { yesride: next },
        "",
        location.pathname + location.search,
      );
    startTransition(() => setPage(next));
    fail("");
  }
  useEffect(() => {
    history.replaceState(
      { yesride: "Home" },
      "",
      location.pathname + location.search,
    );
    function back(e: PopStateEvent) {
      startTransition(() => {
        addTransitionType("nav-back");
        setPage(e.state?.yesride || "Home");
      });
      fail("");
    }
    function lost() {
      generation.current++;
      disconnect(true);
      setTrips(undefined);
    }
    function visible() {
      if (!document.hidden) refresh();
    }
    window.addEventListener("popstate", back);
    window.addEventListener("offline", lost);
    window.addEventListener("online", refresh);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.removeEventListener("popstate", back);
      window.removeEventListener("offline", lost);
      window.removeEventListener("online", refresh);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [refresh]);
  useEffect(() => {
    if (!cached) return;
    const timer = setTimeout(
      () => remember(undefined),
      Math.max(0, cached.at + 300000 - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [cached]);
  useEffect(() => {
    let alive = true;
    const timers = new Set<number>();
    function repeat(
      work: () => Promise<void>,
      delay: number,
      onFail: () => void,
    ) {
      async function run() {
        const g = generation.current;
        try {
          if (!changing.current && !document.hidden) await work();
        } catch (e) {
          if (alive && g === generation.current) {
            if (e instanceof Error && e.message === "401") expire.current();
            else {
              if (e instanceof Error && /^4\d\d$/.test(e.message))
                remember(undefined);
              onFail();
            }
          }
        } finally {
          if (alive) {
            const id = window.setTimeout(() => {
              timers.delete(id);
              void run();
            }, delay);
            timers.add(id);
          }
        }
      }
      void run();
    }
    repeat(
      async () => {
        const g = generation.current;
        const [shifts, profile, links] = await Promise.all([
          api<Shift[]>("shifts", undefined, token),
          api<Profile>("profile", undefined, token),
          api<Link[]>("restaurants/memberships", undefined, token),
        ]);
        if (!alive || g !== generation.current) return;
        save({ shifts, profile, links });
        unavailable(false);
        if (!shifts.some((s) => s.status === "ACTIVE")) {
          remember(undefined);
          setTrips(undefined);
          disconnect(false);
        }
      },
      20000,
      () => unavailable(true),
    );
    repeat(
      async () => {
        const g = generation.current;
        const dashboard = await api<Dashboard>("dashboard", undefined, token);
        if (alive && g === generation.current) {
          const latest =
            dashboard.notices.find(
              (n) => n.fresh && /support|message/i.test(n.title),
            )?.id || "";
          if (
            lastMessage.current !== undefined &&
            latest &&
            latest !== lastMessage.current
          )
            vibrate("messages");
          lastMessage.current = latest;
          setData(dashboard);
          deskFail(false);
        }
      },
      30000,
      () => deskFail(true),
    );
    return () => {
      alive = false;
      timers.forEach((id) => clearTimeout(id));
    };
  }, [token, revision]);
  useEffect(() => {
    if (!activeId) return;
    let alive = true,
      timer: number;
    async function read() {
      const g = generation.current;
      try {
        if (changing.current || document.hidden || !navigator.onLine) return;
        const rows = await api<Trip[]>("trips", undefined, token);
        if (!alive || g !== generation.current) return;
        const current =
          rows.find((t) => t.id === currentTrip.current) ?? rows[0];
        const stop =
          current?.status === "PICKED_UP" ? current.stops[0] : undefined;
        remember(
          stop?.address
            ? {
                at: Date.now(),
                address: stop.address,
                notes: stop.notes,
                point: stop.point,
              }
            : undefined,
        );
        if (
          lastAssigned.current &&
          lastAssigned.current !== completed.current &&
          !rows.some((t) => t.id === lastAssigned.current)
        ) {
          notice(true);
          vibrate("change");
        }
        lastAssigned.current =
          current?.status !== "OFFERED" ? current?.id || "" : "";
        if (completed.current && !rows.some((t) => t.id === completed.current))
          completed.current = "";
        setTrips(rows);
        disconnect(false);
        const offer = rows.find((t) => t.offerId);
        if (offer?.offerId && offer.offerId !== lastOffer.current) {
          lastOffer.current = offer.offerId;
          vibrate("offer");
          void notifyOffer().catch(() => { /* The offer card remains available. */ });
        }
      } catch (e) {
        if (alive && g === generation.current) {
          if (e instanceof Error && /^4\d\d$/.test(e.message))
            remember(undefined);
          if (e instanceof Error && e.message === "401") expire.current();
          setTrips(undefined);
          disconnect(true);
        }
      } finally {
        if (alive) timer = window.setTimeout(read, 3500);
      }
    }
    void read();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [token, activeId, revision]);
  useEffect(() => {
    let alive = true,
      timer: number;
    async function updates() {
      try {
        if (document.hidden || !navigator.onLine) {
          timer = window.setTimeout(updates, 4000);
          return;
        }
        const event = await api<{ enabled: boolean; changed: boolean }>(
          "updates",
          undefined,
          token,
        );
        if (!alive || !event.enabled) return;
        if (event.changed && !changing.current) refresh();
        timer = window.setTimeout(updates, 250);
      } catch {
        if (alive) timer = window.setTimeout(updates, 15000);
      }
    }
    void updates();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [token, refresh]);
  const submit: Submit = async (path, body, after, method) => {
    if (changing.current) return;
    if (!navigator.onLine) {
      fail("Please reconnect before continuing.");
      return;
    }
    changing.current = true;
    generation.current++;
    wait(true);
    fail("");
    const job =
      path === "routes" || /^(trips|stops|packages|shifts)\//.test(path);
    try {
      if (path === "payouts" || path === "deposits") {
        const payload = path + JSON.stringify(body);
        if (pendingWithdrawal.current?.body !== payload)
          pendingWithdrawal.current = {
            body: payload,
            key: crypto.randomUUID(),
          };
        const request = pendingWithdrawal.current;
        await sendTripCommand(() =>
          api(path, body, token, request.key, method),
        );
        pendingWithdrawal.current = null;
      } else
        await sendTripCommand((key) => api(path, body, token, key, method));
      logAction(path);
      if (/\/(deliver|return|release)$/.test(path))
        completed.current = trip?.id || "";
      if (job) {
        setTrips(undefined);
        remember(undefined);
        pick("");
      }
      if (path.startsWith("shifts/")) go("Home");
      after?.();
    } catch (e) {
      const status = e instanceof Error ? e.message : "";
      if (!/^4\d\d$/.test(status)) logAction("request-error");
        if (status === "409") pendingWithdrawal.current = null;
      if (status === "401") expire.current();
      else if (job) {
        if (status !== "403") setTrips(undefined);
        remember(undefined);
        fail(
          status === "403"
            ? "Code or permission denied. Check the trip before retrying."
            : "Step not confirmed. Check the refreshed trip before retrying.",
        );
      } else
        fail(
          status === "409"
            ? "This action is no longer available. Review the latest status."
            : "Could not confirm your request. Refresh before retrying.",
        );
    } finally {
      changing.current = false;
      wait(false);
      refresh();
    }
  };
  const base = {
    ...state,
    expired,
    token,
    phone,
    accountId,
    submit,
    go,
    page,
    logout,
    data,
    refresh,
  };
  const blocked = offline || stale;
  const full = mainTabs.includes(page);
  const showNav = full && (!trip || !home) && !(home && blocked);
  const tabs = [
    { label: "Profile", icon: <UserRound /> },
    { label: "Wallet", icon: <Wallet /> },
    { label: "Schedule", icon: <Power /> },
    { label: "Performance", icon: <ChartNoAxesColumn /> },
    { label: "Home", icon: <House /> },
  ];
  return (
    <main
      data-page={page}
      className={
        "shell ride " +
        (showNav ? "with-nav" : "") +
        (home && blocked ? " unavailable" : "")
      }
    >
      <div className="map-live" hidden={!home}>
        <Street
          branch={
            trip?.branchPoint ??
            active?.branchPoint ??
            state?.shifts[0]?.branchPoint
          }
          destination={
            trip?.stops[0]?.point ?? (offline ? cached?.point : undefined)
          }
          active={home}
          job={!!trip || !!(offline && cached)}
          vehicle={state?.profile.vehicleType}
        />
        <header className="map-head">
          <RideButton variant="ghost"
            className={"round" + (trip ? " urgent" : "")}
            aria-label={trip || active ? "Safety" : "Help"}
            onPress={() => (trip || active ? help(true) : go("Help"))}
          >
            {trip || active ? <ShieldAlert /> : <Headphones />}
          </RideButton>
          {(!trip || trip.status === "OFFERED") && (
            <RideButton variant="ghost" className="amount" onPress={() => go("Wallet")}>
              {data ? money(data.wallet.available) : "Wallet"}
            </RideButton>
          )}
          {trip ? (
            <RideButton variant="ghost"
              className="round"
              aria-label="Support"
              onPress={() => go("Help")}
            >
              <Headset />
            </RideButton>
          ) : (
            <RideButton variant="ghost"
              className="round"
              aria-label="Alerts"
              onPress={() => go("Alerts")}
            >
              <Bell />
              {data?.notices.some((n) => n.fresh) && <i />}
            </RideButton>
          )}
        </header>
      </div>
      <PageTransition
        effect={full ? "fade" : "slide"}
        pageKey={page}
        className={home ? "overlay-page" : "screen"}
      >
        {!home && (
          <header className={"heading" + (full ? " tab-heading" : "")}>
            {!full && (
              <RideButton variant="ghost"
                className="back-chip"
                aria-label="Back"
                onPress={() => history.back()}
              >
                <span>
                  <ArrowLeft size={18} />
                </span>
                {titles[page] || page}
              </RideButton>
            )}
            {full && <h1>{titles[page] || page}</h1>}
            {page === "Wallet" ? (
              <RideButton variant="ghost" className="tiny report-link" onPress={() => go("Income")}>
                Earnings report
              </RideButton>
            ) : page === "History" ? (
              <RideButton variant="ghost"
                className="round"
                aria-label="Go home"
                onPress={() => go("Home")}
              >
                <House />
              </RideButton>
            ) : (
              !full && (
                <RideButton variant="ghost"
                  className="tiny reload"
                  aria-label="Refresh"
                  onPress={refresh}
                >
                  <RefreshCw size={16} />
                </RideButton>
              )
            )}
          </header>
        )}
        {home && !paused && trip && trip.status !== "OFFERED" && waypoint && (
          <div className="navigate">
            <Navigation size={15} />
            <Directions stop={{ point: waypoint }} />
          </div>
        )}
        <fieldset
          key={home ? (trip?.id ?? "idle") + trip?.status : page}
          className={
            home
              ? "sheet" +
                (trip
                  ? " job-sheet"
                  : !blocked &&
                      !error &&
                      !authError &&
                      (!state ||
                        active ||
                        invitation ||
                        state.links.some((l) => l.status === "ACTIVE"))
                    ? " status-bar"
                    : "")
              : "body"
          }
          disabled={busy}
        >
          {(error || authError) && <p role="alert">{error || authError}</p>}
          {stale && !home && <p role="alert">Unable to load your shifts.</p>}
          {home ? (
            <>
              {stale && !offline ? (
                <>
                  <Art name="blocked" />
                  <h2 className="center offline-title">
                    Connection interrupted
                  </h2>
                  <p className="center">
                    Check the network and try reconnecting without a VPN.
                  </p>
                </>
              ) : offline ? (
                <>
                  <Art name="offline" />
                  <h2 className="center offline-title">You’re offline</h2>
                  <p className="center">
                    Reconnect before confirming pickup or delivery.
                  </p>
                  {cached && (
                    <article>
                      <h3>Last verified destination</h3>
                      <small>Available for up to five minutes offline.</small>
                      <Directions stop={cached} />
                    </article>
                  )}
                </>
              ) : paused ? (
                <div className="pause-summary">
                  <ShieldAlert size={25} />
                  <h2>Dispatch paused</h2>
                  <p>
                    Safety report received. Wait for dispatch to confirm next
                    steps.
                  </p>
                  {trips?.length ? <Batch rows={trips} /> : null}
                  <div className="actions">
                    <RideButton variant="ghost" className="text" onPress={refresh}>
                      Refresh
                    </RideButton>
                    <RideButton variant="ghost" className="ink" onPress={() => go("Help")}>
                      Support
                    </RideButton>
                  </div>
                </div>
              ) : trip ? (
                <>
                  {trips && trips.length > 1 && (
                    <>
                      {" "}
                      {trip.status !== "OFFERED" && (
                        <details className="batch-active">
                          <summary>Batch · {trips.length} stops left</summary>
                          <Batch rows={trips} />
                        </details>
                      )}
                      <div className="actions stop-tabs">
                        {trips.map((t, i) => (
                          <RideButton variant="ghost"
                            className="text"
                            key={t.id}
                            aria-pressed={trip.id === t.id}
                            onPress={() => {
                              pick(t.id);
                              choosePartner("");
                              const stop = t.stops[0];
                              remember(
                                t.status === "PICKED_UP" && stop.address
                                  ? {
                                      at: Date.now(),
                                      address: stop.address,
                                      notes: stop.notes,
                                      point: stop.point,
                                    }
                                  : undefined,
                              );
                            }}
                          >
                            {t.status === "OFFERED"
                              ? "Offer " + (i + 1)
                              : "Stop " + t.slot}{" "}
                            · {t.stops[0].reference.slice(-5)}
                          </RideButton>
                        ))}
                      </div>
                    </>
                  )}
                  {pair &&
                    trip.status === "OFFERED" &&
                    !hidePair &&
                    pairPreview !== [trip.id, pair.id].sort().join() && (
                      <Panel
                        title="Another stop nearby"
                        art="location"
                        close={() => preview([trip.id, pair.id].sort().join())}
                      >
                        <p>
                          Both deliveries fit this route. Review the stops and
                          choose one or collect both at {trip.branchName}.
                        </p>
                        <Batch rows={[trip, pair]} />
                        <div className="actions">
                          <RideButton variant="ghost"
                            className="ink"
                            onPress={() =>
                              preview([trip.id, pair.id].sort().join())
                            }
                          >
                            Review route
                          </RideButton>
                          <RideButton variant="ghost"
                            className="text debit"
                            onPress={() => hide(true)}
                          >
                            Dismiss
                          </RideButton>
                        </div>
                      </Panel>
                    )}
                  {pair && trip.status === "OFFERED" && (
                    <>
                      {options && options.length > 1 && (
                        <Choice label="Second stop" value={pair.id} onChange={choosePartner} options={options.map(t => ({id:t.id, label:t.stops[0].reference.slice(-5)+" · "+t.distanceKm+" km · "+t.routeMinutes+" min"}))} />
                      )}
                      <RideButton variant="ghost"
                        className="batch-accept"
                        onPress={() =>
                          void submit("routes", {
                            offers: [trip.offerId, pair.offerId],
                          })
                        }
                      >
                        Accept both · 2 stops{" "}
                        {trip.feeCents && pair.feeCents
                          ? money(trip.feeCents + pair.feeCents)
                          : ""}
                      </RideButton>
                    </>
                  )}
                  <Mission
                    key={trip.id + trip.status + trip.stops[0].packageIds[0]}
                    token={token}
                    declines={active?.declinedCount ?? 0}
                    trip={trip}
                    clearError={() => fail("")}
                    invalid={!!error}
                    submit={submit}
                    go={go}
                    refresh={refresh}
                    done={(id) => {
                      vibrate("complete");
                      if (trips?.length === 1) {
                        rate(id);
                        go("Feedback");
                      }
                    }}
                  />
                </>
              ) : state && !active && invitation ? (
                <div className="shift-strip">
                  <RideButton variant="ghost" className="tiny" onPress={() => go("Restaurants")}>
                    <b>Activate</b>Fleet invitation
                  </RideButton>
                </div>
              ) : state && !active && !state.links.length ? (
                <Restaurants {...base} links={state.links} />
              ) : state &&
                !active &&
                !state.links.some((l) => l.status === "ACTIVE") ? (
                <>
                  <Art
                    name={
                      state.links.some((l) => l.status === "SUSPENDED")
                        ? "blocked"
                        : "scan"
                    }
                    size={80}
                  />
                  <h2 className="center">
                    {state.links.some((l) => l.status === "SUSPENDED")
                      ? "Fleet access paused"
                      : "Activate your courier profile"}
                  </h2>
                  <p className="center">
                    Check your restaurant membership before starting a shift.
                  </p>
                  <RideButton variant="ghost" className="ink" onPress={() => go("Restaurants")}>
                    Restaurants
                  </RideButton>
                </>
              ) : (
                <>
                  {!blocked && (
                    <div
                      className={
                        "shift-strip" + (active || canStart ? " searching" : "")
                      }
                    >
                      <RideButton variant="ghost" className="tiny" onPress={() => activate(true)}>
                        {active ? (
                          <>
                            <span className="pulse" />
                            {active.declineLimit &&
                            active.declinedCount >= active.declineLimit
                              ? "Offers paused"
                              : trips?.length === 0
                                ? "No open trips."
                                : "Online"}
                          </>
                        ) : canStart ? (
                          "Start shift"
                        ) : state ? (
                          <>
                            <b>Check in</b> You’re offline
                          </>
                        ) : (
                          "Loading your schedule…"
                        )}
                      </RideButton>
                      {active && trips && <OfferRules shift={active} />}
                    </div>
                  )}
                </>
              )}
              {(!trip || blocked) && (
                <RideButton variant="ghost"
                  className="refresh-map"
                  aria-label="Refresh schedule"
                  onPress={refresh}
                >
                  <RefreshCw size={15} />
                  <span className={blocked ? "" : "sr-only"}>
                    Refresh schedule
                  </span>
                </RideButton>
              )}
            </>
          ) : page === "Schedule" ? (
            <>
              {state && <Schedule rows={state.shifts} submit={submit} />}
              <RideButton variant="ghost" className="text" onPress={() => go("Restaurants")}>
                Restaurants
              </RideButton>
            </>
          ) : [
              "History",
              "Income",
              "Feedback",
              "Performance",
              "Wallet",
              "Withdraw",
              "Transactions",
            ].includes(page) ? (
            data ? (
              <Reports
                data={data}
                go={go}
                page={page}
                submit={submit}
                review={review}
                failure={error}
              />
            ) : (
              !deskError && <p>Loading…</p>
            )
          ) : (
            state && (
              <Account
                activeShift={!!active}
                {...base}
                profile={state.profile}
                links={state.links}
              />
            )
          )}
          {deskError && !home && (
            <p role="alert">
              Could not refresh reports and messages. Please retry.
            </p>
          )}
          {blocked && !state && (
            <RideButton variant="ghost" className="text" onPress={logout}>
              Sign out
            </RideButton>
          )}
        </fieldset>
      </PageTransition>
      {activation && home && (
        <Availability
          shift={active || state?.shifts.find((s) => s.canCheckIn)}
          submit={submit}
          go={go}
          close={() => activate(false)}
        />
      )}
      {home && removed && (
        <Panel
          title="Delivery no longer assigned"
          art="blocked"
          close={() => notice(false)}
        >
          <p>
            The dispatch list has changed. Check the current assignments or
            contact support.
          </p>
          <RideButton variant="ghost" className="ink" onPress={() => notice(false)}>
            Back to map
          </RideButton>
        </Panel>
      )}
      {home && active && reporting && (
        <SafetyReport
          shiftId={active.id}
          submit={submit}
          close={() => reportSafety(false)}
          busy={busy}
          error={error}
        />
      )}
      {home && safety && (
        <Panel art="safety" title="Need urgent help?" close={() => help(false)}>
          <p>
            For immediate help, open the emergency call screen. Support tickets
            are reviewed separately.
          </p>
          {active && !paused && (
            <RideButton variant="ghost"
              className="ink"
              onPress={() => {
                help(false);
                reportSafety(true);
              }}
            >
              Report to dispatch
            </RideButton>
          )}
          <div className="actions">
            <RideButton variant="ghost"
              className="reject"
              onPress={() => {
                help(false);
                go("Safety");
              }}
            >
              Emergency help
            </RideButton>
            <RideButton variant="ghost"
              className="cancel-circle"
              aria-label="Close"
              onPress={() => help(false)}
            >
              ×
            </RideButton>
          </div>
        </Panel>
      )}
      {showNav && (
        <FloatingNavigation
          actions={tabs.map(({ label, icon }) => ({
            label,
            icon,
            primary: label === "Schedule",
            active: label === "Schedule" ? !!active : page === label,
            onSelect: () =>
              label === "Schedule" && home ? activate(true) : go(label as Page),
          }))}
        />
      )}
      {!home && trip?.status === "OFFERED" && (
        <RideButton variant="ghost" className="offer-toast" onPress={() => go("Home")}>
          New offer · {trip.branchName} →
        </RideButton>
      )}
    </main>
  );
}
