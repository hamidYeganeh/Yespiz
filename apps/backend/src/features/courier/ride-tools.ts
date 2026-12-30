import { z } from 'zod';

export function feeCents(value = process.env.YESRIDE_DELIVERY_CENTS) {
  return value && /^[1-9]\d{0,6}$/.test(value) ? Number(value) : null;
}

const point = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
export function approximateKm(start: unknown, end: unknown) {
  const a = point.safeParse(start),
    b = point.safeParse(end);
  if (!a.success || !b.success) return null;
  const r = Math.PI / 180;
  const h =
    Math.sin(((b.data.lat - a.data.lat) * r) / 2) ** 2 +
    Math.cos(a.data.lat * r) *
      Math.cos(b.data.lat * r) *
      Math.sin(((b.data.lng - a.data.lng) * r) / 2) ** 2;
  // Only disclose a coarse distance before the customer handoff.
  return Math.round(12742 * Math.asin(Math.sqrt(Math.min(1, h))) * 2) / 2;
}

export function available(total: number, held: number) {
  return Math.max(0, total - held);
}
