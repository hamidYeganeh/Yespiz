"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useProfileValue } from "./profile-data";
import { useGuest } from "../components/guest-session";
import { api } from "../auth/actions";
import type { Address } from "./address-payment";
type Book = { items: Address[]; selectedId?: string };
const choose = (selectedId: string) =>
  api<Book>("account/preferences/delivery-address", { selectedId }, "PUT");

export function useAddresses() {
  const guest = useGuest();
  const [items, update, ready] = useProfileValue<Address[]>("addresses", []);
  const [selectedId, saveId, selectionReady] = useProfileValue(
    "delivery-address-id",
    "",
  );
  const selecting = useRef(false);
  const [selectionError, fail] = useState(false);
  const revision = useRef(0);
  function apply(book: Book, keepDraft: boolean) {
    update((current) => [
      ...current.filter((a) => a.id.startsWith("draft-")),
      ...book.items,
    ]);
    saveId((current) =>
      keepDraft &&
      current.startsWith("draft-") &&
      items.some((a) => a.id === current)
        ? current
        : (book.selectedId ?? ""),
    );
  }
  const refresh = useEffectEvent((book: Book) => {
    apply(book, true);
  });
  useEffect(() => {
    if (guest || !ready || !selectionReady) return;
    let active = true;
    const start = revision.current;
    void api<Book>("account/addresses")
      .then((book) => {
        if (active && start === revision.current) refresh(book);
      })
      .catch(() => {
        /* Keep the last known addresses during a connection outage. */
      });
    return () => {
      active = false;
    };
  }, [guest, ready, selectionReady]);
  async function select(id: string) {
    if (selecting.current) return false;
    selecting.current = true;
    fail(false);
    revision.current++;
    try {
      if (guest || id.startsWith("draft-")) saveId(id);
      else apply(await choose(id), false);
      return true;
    } catch {
      fail(true);
      return false;
    } finally {
      selecting.current = false;
    }
  }
  async function save(address: Address, makeActive = false) {
    const { id, ...fields } = address;
    const form = {
      ...fields,
      name: address.name.trim(),
      line: address.line.trim(),
    };
    const create = !id || id.startsWith("draft-");
    const saved = guest
      ? { ...form, id: id || "draft-" + crypto.randomUUID() }
      : await api<Address>(
          create
            ? "account/addresses"
            : "account/addresses/" + encodeURIComponent(id),
          form,
          create ? "POST" : "PUT",
          create ? id || crypto.randomUUID() : undefined,
        );
    const activate =
      makeActive || (id.startsWith("draft-") && id === selectedId);
    if (activate && !guest) await choose(saved.id);
    revision.current++;
    if (activate) saveId(saved.id);
    update((current) => {
      const next = current.filter(
        (item) => item.id !== saved.id || item.id === id,
      );
      return next.some((item) => item.id === id)
        ? next.map((item) => (item.id === id ? saved : item))
        : [...next, saved];
    });
    return saved;
  }
  async function remove(id: string) {
    const book =
      !guest && !id.startsWith("draft-")
        ? await api<Book>(
            "account/addresses/" + encodeURIComponent(id),
            undefined,
            "DELETE",
          )
        : undefined;
    revision.current++;
    if (book) return apply(book, true);
    if (selectedId === id) saveId(items.find((a) => a.id !== id)?.id ?? "");
    update((current) => current.filter((item) => item.id !== id));
  }
  return {
    items,
    save,
    remove,
    ready: ready && selectionReady,
    selectedId,
    select,
    selectionError,
  };
}
