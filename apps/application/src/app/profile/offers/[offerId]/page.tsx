import { notFound } from "next/navigation";
import { offerIds } from "../../../../features/profile/offers/tickets";
import { OfferDetailsScreen } from "../../../../features/profile/offers/offers-screen";

export default async function OfferDetail({params}: {params:Promise<{offerId:string}>}) {
  const { offerId } = await params;
  if (!offerIds.some(id => id === offerId)) notFound();
  return <OfferDetailsScreen offerId={offerId} />;
}

export async function generateStaticParams() { return offerIds.map(offerId => ({offerId})); }
