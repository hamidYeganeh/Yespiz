"use client";
import Link from "next/link";
import Image from "next/image";
import { useFormatter, useLocale } from "next-intl";
import { ingredientLabels } from "@/shared/base-menu";
import { catalogImage, useLiveCatalogState } from "./live-catalog";

export function DisplayDetail({ id }: { id: string }) {
  const { items, failed, retry } = useLiveCatalogState();
  const item = items?.find(entry => entry.id === id);
  const de = useLocale().startsWith("de");
  const format = useFormatter();
  const image = item && catalogImage(item);
  return <article style={{ maxWidth: 480, margin: "auto", padding: "48px 24px", display: "grid", gap: 18 }}>
    <Link href="/menu/">← {de ? "Speisekarte" : "Menu"}</Link>
    {failed ? <button type="button" onClick={retry}>{de ? "Erneut versuchen" : "Retry"}</button> :
      item ? <>
        {image && <Image src={image} alt="" width={400} height={300} unoptimized style={{ width: "100%", objectFit: "contain" }} />}
        <h1>{item.name}</h1>
        <strong>{format.number(item.price / 100, { style: "currency", currency: "EUR" })}</strong>
        <p>{item.ingredients.map(key => ingredientLabels[key as keyof typeof ingredientLabels]?.[de ? 1 : 0] ?? key).join(", ")}</p>
        <p>{item.crossContact}</p>
        {!item.available && <p>{de ? "Derzeit nicht bestellbar" : "Ordering currently unavailable"}</p>}
      </> : <p role="status">{items ? (de ? "Nicht verfügbar" : "Unavailable") : "…"}</p>}
  </article>;
}
