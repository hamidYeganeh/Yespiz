export type Profile = {
  name: string;city?:string;language?:string;emergencyContact?:string;
  model?: string;
  vehicleType?: string;
  plate?: string;
  complete: boolean;
};
export type Link = {
  id: string;
  restaurantName: string;
  status: string;
  version: number;
};
export type Past = {
  id: string;
  reference: string;
  time: string;
  status: string;
  acceptedAt: string;
  pickedAt: string;
  branch: string;
  packages: number;
  simulated: boolean;
  cents?: number;
  stars?: number;
};
export type Entry = {
  id: string;
  kind: string;
  cents: number;
  time: string;
  description: string;
  payoutId?: string;
  depositId?: string;
  category?: string;
  tripId?: string;
};
export type Payout = {
  forwardedAt?:string;
  method?: "branch" | "bank";
  deposit?: boolean;
  id: string;
  time: string;
  cents: number;
  status: string;
  receipt?: string;
  resolvedAt?: string;
};
export type Dashboard = {
 announcement?:{headline:string;message:string}|null;
 rating?:{score:number|null;count:number};
 cash?:{id:string;reference:string;cents:number;tip:number;branch:string;handedAt?:string;receivedAt?:string}[];
  reminder?:{dueAt:string;description:string;overdue:boolean}|null;
  history: Past[];
  entries: Entry[];
  payouts: Payout[];
  deposits?: Payout[];
  tickets: {
    id: string;
    time: string;
    subject: string;
    body: string;
    reply?: string;
  }[];
  notices: {
    id: string;
    time: string;
    title: string;
    body: string;
    fresh: boolean;
  }[];
  wallet: { total: number; available: number; held: number; currency: string };
};
export type Page =
  | "Home"
  | "Performance"
  | "Wallet"
  | "Profile"
  | "Help"
  | "Alerts"
  | "Schedule"
  | "Vehicle"
  | "Account"
  | "Restaurants"
  | "Settings"
  | "Withdraw"
  | "Income"
  | "History"
  | "Safety"
  | "Feedback"
  | "Transactions";
export type Go = (page: Page) => void;
export type Submit = (
  path: string,
  data: object,
  after?: () => void,
  method?: string,
) => Promise<void>;
export function money(cents: number) {
  return (cents / 100).toLocaleString("en-AT", {
    style: "currency",
    currency: "EUR",
  });
}
export function date(t: string) {
  return new Date(t).toLocaleString("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}
export function short(ref: string) {
  return "#" + ref.slice(2, 10).toUpperCase();
}
