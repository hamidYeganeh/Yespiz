import { notFound } from "next/navigation";
import { menu } from "../../../features/menu/[id]/catalog";
import { DishDetail } from "../../../features/menu/[id]/dish-detail";
export default async function MenuPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const item = menu.find((entry) => entry.id === id);
  if (!item) notFound();
  return <DishDetail key={id} item={item} />;
}

export async function generateStaticParams() { return menu.map(({id}) => ({id})); }
