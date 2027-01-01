"use client";
import { Button as UiButton } from "@heroui/react";
import { AnimatedTitle } from "@/components/ui/animated-title";

import { RatingStars } from "../../../shared-ui/rating-stars";
import { PageTransition, PageTransitionShared } from "../../../shared-ui/page-transition";
import { BackIcon } from "@/shared/icons/back-icon";
import Image from "next/image";
import { BackLink } from "../../../shared-ui/back-link";
import { useTranslations } from "next-intl";
import { SpinningCounter } from "./spinning-counter";
import { EmojiReactions } from "../../../shared-ui/EmojiReactions";
import { ProgressBar } from "@heroui/react/progress-bar";
import { Card } from "@heroui/react/card";
import type { MenuItem } from "../catalog";
import { ProgressiveBlur } from "../progressive-blur";
import "../../../../app/menu/[id]/reviews/reviews.css";
import {useLiveCatalogState} from "../../live-catalog";

import {useEffect,useState} from "react";
import {api} from "../../../auth/actions";
type Reviews={rating:number;ratings:number;starCounts:number[];reviews:{key:string;name:string;avatar:string;stars:number;days:number;text:string}[]};

export function ReviewsScreen({ dish }: { dish: MenuItem }) {
  const t = useTranslations("Application.menu");
  return (
    <PageTransition effect="slide"><main className="ratings-page">
      <header>
        <ProgressiveBlur direction="top" />
        <BackLink href={`/menu/${dish.id}`} aria-label={t(dish.key)}>
          <BackIcon />
        </BackLink>
        <AnimatedTitle>{t("reviewTitle")}</AnimatedTitle>
      </header>
      <ReviewsContent dish={dish} />
    </main></PageTransition>
  );
}

export function ReviewsContent({ dish:product }: { dish: MenuItem }) {
  const t = useTranslations("Application.menu");
  const id = product.id;
  const {cityId}=useLiveCatalogState();
  const [loaded,setDish]=useState<Reviews & {city:string;productId:string}>();
  const dish=loaded?.city===cityId && loaded.productId===id ? loaded : undefined;
  const [error,setError]=useState(false);
  const [attempt,retry]=useState(0);
  useEffect(()=>{
    let active=true;
    if(!cityId)return;
    api<Reviews>("menu/items/"+encodeURIComponent(id)+"/reviews?cityId="+cityId).then(data=>{if(active){setDish({...data,city:cityId,productId:id});setError(false)}}).catch(()=>{if(active)setError(true)});
    return ()=>{active=false};
  },[id,attempt,cityId]);
  if(error)return <UiButton data-yp-control="" type="button" onPress={()=>retry(i=>i+1)}>↻ {t("reviews")}</UiButton>;
  if(!dish)return <p role="status">…</p>;
  if(!dish.ratings)return <p className="pantry-label" role="status">{t("noReviews")}</p>;
  return (
    <div className="reviews-content">
      <section className="rating-overview" aria-label={t("reviewTitle")}>
        <div className="rating-average">
          <strong><PageTransitionShared name={`review-score-${id}`}><SpinningCounter value={dish.rating} /></PageTransitionShared></strong>
          <RatingStars value={dish.rating} />
          <span className="review-count">
            <span>(</span><PageTransitionShared name={`review-count-${id}`}><SpinningCounter value={dish.ratings} /></PageTransitionShared>
            <span className="review-count-label">{t("reviewUnit", { count: dish.ratings })})</span>
          </span>
        </div>
        <ol className="rating-bars" reversed>
          {dish.starCounts.map((count, index) => (
            <li key={index}>
              <b>{5 - index}</b>
              <ProgressBar aria-label={`${5 - index} ★`} value={count} maxValue={Math.max(1,dish.ratings)} size="sm" color="accent">
                <ProgressBar.Track><ProgressBar.Fill className="rating-bar-fill" /></ProgressBar.Track>
              </ProgressBar>
            </li>
          ))}
        </ol>
      </section>
      {dish.reviews.map(({ key, name, avatar, stars, days,text }) => (
        <article className="review-entry" key={key}>
          <Card className="rating-card">
            <Card.Header>
              {avatar&&<Image src={avatar} alt="" width={32} height={32} />}
              <h2 className="card__title">{name}</h2>
              <RatingStars value={stars} />
            </Card.Header>
            <Card.Content>{text}</Card.Content>
            <Card.Footer>
              <small>{t("days", { count: days })}</small>
            </Card.Footer>
          </Card>
          <EmojiReactions reviewId={`${id}-${key}`} />
        </article>
      ))}
    </div>
  );
}
