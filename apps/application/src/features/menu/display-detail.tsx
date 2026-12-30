"use client";
import Link from "next/link";
import Image from "next/image";
import { useFormatter, useLocale } from "next-intl";
import { ingredientLabels } from "@/shared/base-menu";
import { catalogImage, useLiveCatalogState } from "./live-catalog";
import { ArrowLeft } from "@/shared/icons/icon";
import "./display-detail.css";

export function DisplayDetail({
  id,
  close,
}: {
  id: string;
  close?: () => void;
}) {
  const { items, failed, retry } = useLiveCatalogState();
  const item = items?.find((entry) => entry.id === id);
  const de = useLocale().startsWith("de");
  const format = useFormatter();
  const image = item && catalogImage(item);
  const name = (de ? item?.de : item?.en) ?? item?.name ?? id;
  const eur = (cents: number) =>
    format.number(cents / 100, { style: "currency", currency: "EUR" });
  return (
    <article className="display-dish">
      <div className="display-dish-nav">
        {close ? (
          <button type="button" onClick={close}>
            <ArrowLeft />
            {de ? "Zurück" : "Back"}
          </button>
        ) : (
          <Link href="/menu/">
            <ArrowLeft />
            {de ? "Speisekarte" : "Menu"}
          </Link>
        )}
      </div>
      {failed ? (
        <div role="alert">
          <p>
            {de
              ? "Das Produkt konnte nicht geladen werden."
              : "Couldn’t load this item."}
          </p>
          <button type="button" onClick={retry}>
            {de ? "Erneut versuchen" : "Retry"}
          </button>
        </div>
      ) : item ? (
        <>
          {image && (
            <div className="display-dish-art">
              <Image
                src={image}
                alt=""
                width={400}
                height={400}
                unoptimized
                loading="eager"
              />
            </div>
          )}
          <div className="display-dish-title">
            <h1>{name}</h1>
            <strong>{eur(item.price)}</strong>
          </div>
          {item.size && <p>{item.size}</p>}
          {!item.available && (
            <p className="display-dish-status">
              {de
                ? "Derzeit nicht bestellbar"
                : "Ordering currently unavailable"}
            </p>
          )}
          {!!item.ingredients.length && (
            <section>
              <h2>{de ? "Zutaten" : "Ingredients"}</h2>
              <p>
                {item.ingredients
                  .map(
                    (key) =>
                      ingredientLabels[key as keyof typeof ingredientLabels]?.[
                        de ? 1 : 0
                      ] ?? key,
                  )
                  .join(", ")}
              </p>
            </section>
          )}
          {(!!item.allergens.length || item.crossContact) && (
            <section>
              <h2>{de ? "Allergene" : "Allergens"}</h2>
              {!!item.allergens.length && <p>{item.allergens.join(", ")}</p>}
              {item.crossContact && <p>{item.crossContact}</p>}
            </section>
          )}
        </>
      ) : (
        <p role="status">
          {items
            ? de
              ? "Nicht verfügbar"
              : "Unavailable"
            : de
              ? "Wird geladen…"
              : "Loading item…"}
        </p>
      )}
    </article>
  );
}
