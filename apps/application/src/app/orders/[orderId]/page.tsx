import "./order.css";

import { Suspense } from "react";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";
import { OfflineOrder } from "../../../features/orders/[orderId]/offline-order";

export const metadata = { referrer: "no-referrer" } as const;

export default function OrderPage() {
  return <Suspense fallback={<LoadingSkeleton page layout="checkout" />}><OfflineOrder /></Suspense>;
}

export async function generateStaticParams() { return [{orderId:"details"}, {orderId:"demo"}]; }
