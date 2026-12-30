"use client";

import { useEffect, useState } from "react";
import {api, ApiFailure} from "../auth/actions";
import { shoppingStorage } from "@/lib/app-entry";
import { useGuest } from "../shared-ui/guest-session";
import { useProfileValue } from "../profile/profile-data";
import { demoDuration, milestones, type OrderStatus, type StoredOrder } from "./order-data";

export function trackingStart(order: Pick<StoredOrder, "date" | "scheduledAt" | "reference">) {
  return Date.parse(order.scheduledAt ?? "") || Date.parse(order.date) ||
    Number(shoppingStorage().getItem("yespiz-tracking-start-" + order.reference));
}

export function orderStatus(order: StoredOrder, now: number, start = trackingStart(order)): OrderStatus {
  if(order.paymentStatus)return order.status??"active";
  const storage = shoppingStorage();
  if (order.status === "cancelled" || storage.getItem("yespiz-cancelled-" + order.reference) === "yes") return "cancelled";
  if (storage.getItem("yespiz-delivered-" + order.reference) === "yes" ||
      (start && now >= start + demoDuration)) return "completed";
  return order.status ?? "active";
}

function resolveOrders(source: StoredOrder[], now: number) {
  let next = Infinity;
  const orders = source.map(order => {
    const start = trackingStart(order);
    const status = orderStatus(order, now, start);
    const elapsed = now - start;
    const running = status === "active" && !!start;
    const stage = !running ? "received" : elapsed < 0 ? "scheduled" :
      milestones.findLast(step => elapsed >= step.at * demoDuration)!.label;
    if (running) {
      const upcoming = milestones.find(step => elapsed < step.at * demoDuration);
      if (upcoming) next = Math.min(next, start + upcoming.at * demoDuration);
    }
    return { ...order, status, journey: stage, running } as const;
  });
  return { orders, next };
}

export type TrackedOrder = ReturnType<typeof resolveOrders>["orders"][number];

export function useOrders() {
  const guest = useGuest();
  const [saved,,ready] = useProfileValue<StoredOrder[]>("orders", []);
  const [snapshot, setSnapshot] = useState<{ guest: boolean; orders: TrackedOrder[]; failure?: "expired" | "stale" }>();

  useEffect(() => {
    if (!ready) return;
    let disposed=false,request=0,timer:number;
    async function refresh(){
      let delay=30000;
      const current=++request;
      window.clearTimeout(timer);
      try {
        const orders=guest?resolveOrders(saved,Date.now()).orders:
          (await api<TrackedOrder[]>("orders")).map(o=>({...o,total:o.total/100}));
        if(orders.some(o=>o.stage==="matching"||o.stage==="waiting"))delay=4000;
        if(!disposed&&current===request)setSnapshot({guest,orders});
      }catch(error){
        if(!disposed&&current===request){
          const expired=error instanceof ApiFailure && [401,403].includes(error.status);
          setSnapshot(old=>({
            guest,
            orders: !expired && old?.guest===guest ? old.orders : [],
            failure: expired ? "expired" : "stale",
          }));
        }
      }finally{
        if(!disposed&&current===request&&!guest)timer=window.setTimeout(refresh,delay);
      }
    }
    void refresh();
    const events=["orders-updated","order-cancelled","pageshow","focus","online"];
    events.forEach(name=>window.addEventListener(name,refresh));
    return ()=>{disposed=true;window.clearTimeout(timer);events.forEach(name=>window.removeEventListener(name,refresh))};
  }, [guest, saved, ready]);

  if (!ready || snapshot?.guest !== guest) return { orders: [], ready: false };
  return { orders: snapshot.orders, ready: true, failure: snapshot.failure };
}

export function useOrder(reference: string) {
  const { orders, ready } = useOrders();
  const order = orders.find(entry => entry.reference === reference);
  return { order, ready, status: order?.status ?? "active" };
}
