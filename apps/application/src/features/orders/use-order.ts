"use client";

import { useEffect, useState } from "react";
import {api, ApiFailure} from "../auth/actions";
import { useGuest } from "../shared-ui/guest-session";
import type { OrderStatus, StoredOrder } from "./order-data";

export type TrackedOrder = StoredOrder & {
  status: OrderStatus;
  journey: "received" | "scheduled" | "onWay" | "delivered";
  running: boolean;
};

export function useOrders() {
  const guest = useGuest();
  const [snapshot, setSnapshot] = useState<{ guest: boolean; orders: TrackedOrder[]; failure?: "expired" | "stale" }>();

  useEffect(() => {
    // GuestSession remounts this subtree when the account changes.
    if (guest) return;
    let disposed=false,request=0,timer:number;
    async function refresh(){
      let delay=30000;
      const current=++request;
      window.clearTimeout(timer);
      try {
        const orders=(await api<TrackedOrder[]>("orders")).map(o=>({...o,total:o.total/100}));
        if(orders.some(o=>o.status==="active"))delay=4000;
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
  }, [guest]);

  if (guest) return { orders: [] as TrackedOrder[], ready: true };
  if (snapshot?.guest !== guest) return { orders: [], ready: false };
  return { orders: snapshot.orders, ready: true, failure: snapshot.failure };
}

export function useOrder(reference: string) {
  const { orders, ready } = useOrders();
  const order = orders.find(entry => entry.reference === reference);
  return { order, ready, status: order?.status ?? "active" };
}
