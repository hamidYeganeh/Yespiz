"use client";
import { api } from "../../auth/actions";
import { useEffect, useState } from "react";
import { BottomSheet } from "@/components/ui/xevrion-stacked-drawer";
import { Button, TextArea } from "@heroui/react";
import { Check, Star } from "lucide-react";
import { useTranslations } from "next-intl";
import { orderNumber } from "../order-href";
import { useOrder } from "../use-order";
import "./review.css";

type Review = { rating: number; text: string };

export function OrderReviewSheet({
  reference,
  onClose,
}: {
  reference: string;
  onClose: () => void;
}) {
  const t = useTranslations("Application");
  const { order, ready, status } = useOrder(reference);
  const path = "orders/" + encodeURIComponent(reference) + "/review";
  const [loaded, setLoaded] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [rating, rate] = useState(0);
  const [text, write] = useState("");
  const [saved, setSaved] = useState(false);
  const [error, fail] = useState(false);

  useEffect(() => {
    let current = true;
    if (status !== "completed") return;
    void api<Review>(path)
      .then((value) => {
        if (!current) return;
        rate(value.rating);
        write(value.text);
        setEditing(true);
        setLoaded(path);
      })
      .catch((err) => {
        if (!current) return;
        if (err.message === "404") {
          rate(0);
          write("");
          setEditing(false);
          setLoaded(path);
        } else fail(true);
      });
    return () => {
      current = false;
    };
  }, [path, status]);

  return (
    <BottomSheet
      title={t(editing ? "orderList.edit" : "orderList.review")}
      className="review-sheet"
      fitContent
      closeLabel={t("checkout.close")}
      onClose={onClose}
    >
      {(close) =>
        !ready || !order || status !== "completed" ? (
          <p role="status">
            {t(ready ? "orderList.reviewUnavailable" : "orderList.loading")}
          </p>
        ) : loaded !== path ? (
          <p role="status">
            {t(error ? "orderList.reviewSaveError" : "orderList.loading")}
          </p>
        ) : (
          <form
            onSubmit={async (event) => {
              event.preventDefault();
              if (!rating || saved || busy) return;
              setBusy(true);
              try {
                await api<Review>(path, { rating, text: text.trim() }, "PUT");
                setEditing(true);
                fail(false);
                setSaved(true);
              } catch {
                fail(true);
              } finally {
                setBusy(false);
              }
            }}
            onChange={() => {
              setSaved(false);
              fail(false);
            }}
          >
            <fieldset disabled={busy}>
              <legend>
                {t("home.activeOrder", { reference: orderNumber(reference) })} ·{" "}
                {t("orderList.rating")}
              </legend>
              <div className="review-stars">
                {[1, 2, 3, 4, 5].map((n) => (
                  <label key={n} data-lit={n <= rating}>
                    <input
                      type="radio"
                      name="rating"
                      value={n}
                      required
                      checked={rating === n}
                      onChange={() => rate(n)}
                      aria-label={t("orderList.stars", { rating: n })}
                    />
                    <Star size={24} aria-hidden="true" />
                  </label>
                ))}
              </div>
            </fieldset>
            <TextArea
              disabled={busy}
              rows={3}
              maxLength={2000}
              value={text}
              onChange={(event) => write(event.target.value)}
              aria-label={t("orderList.comment")}
              placeholder={t("orderList.comment")}
            />
            {error && <p role="alert">{t("orderList.reviewSaveError")}</p>}
            {saved && (
              <p role="status">
                <Check size={18} />
                {t("orderList.reviewSaved")}
              </p>
            )}
            {saved ? (
              <Button key="close" type="button" fullWidth onPress={close}>
                {t("checkout.close")}
              </Button>
            ) : (
              <Button
                key="save"
                fullWidth
                type="submit"
                isDisabled={!rating || busy}
              >
                {t("orderList.save")}
              </Button>
            )}
          </form>
        )
      }
    </BottomSheet>
  );
}
