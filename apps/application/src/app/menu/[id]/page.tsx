import { notFound } from "next/navigation";
import { drinks } from "@/shared/base-menu";
import { DisplayDetail } from "@/features/menu/display-detail";
import { menu } from "../../../features/menu/[id]/catalog";
import { DishDetail } from "../../../features/menu/[id]/dish-detail";
export default async function MenuPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (drinks.some(drink => drink.id === id)) return <DisplayDetail id={id} />;
  const item = menu.find((entry) => entry.id === id);
  if (!item) notFound();
  return <DishDetail key={id} item={item} />;
}

export async function generateStaticParams() { return [...menu, ...drinks].map(({id}) => ({id})); }
