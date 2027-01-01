import type { ConfiguredLine } from "../payment/cart";

export type OrderStatus = "active" | "completed" | "cancelled";

export type StoredOrder = {
  promisedAt?:string;
  paymentStatus?:string;
  simulated?:boolean;
  point?: { lat:number; lng:number };
  kitchenId?: string;
  paymentMethod?: string;
  stage?: string;
  scheduledAt?: string;
  reference: string;
  date: string;
  total: number;
  address: string;
  items?: Record<string, number>;
  configuredItems?: ConfiguredLine[];
  status?: OrderStatus;
  distance?: number;
};

// Old receipts remain readable after retiring the original demo menu.
export const retiredNames: Record<string, string> = {
  "1": "American pizza", "3": "Classic Margherita", "4": "Double Pepperoni",
  "5": "Basil Margherita", "6": "Spicy Pepperoni",
};
