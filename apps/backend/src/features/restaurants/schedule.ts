import type { Sql } from '../../database.js';
import { z } from 'zod';

const clock = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const period = z
  .strictObject({ start: clock, end: z.union([clock, z.literal('24:00')]) })
  .refine((p) => p.start !== p.end);
const day = z
  .array(period)
  .max(12)
  .refine((periods) => {
    const sorted = [...periods].sort((a, b) => a.start.localeCompare(b.start));
    return sorted.every(
      (p, i) =>
        !i ||
        (sorted[i - 1].end > sorted[i - 1].start &&
          sorted[i - 1].end <= p.start),
    );
  });
export const calendar = z.strictObject({
  weekly: z.array(day).length(7),
  exceptions: z.record(z.iso.date(), day),
});
export type Calendar = z.infer<typeof calendar>;

// Week starts on Monday. A dated exception replaces the entire local day,
// including carry-over from the previous evening. Closing instants are exclusive.
export function openAt(schedule: Calendar, timezone: string, instant: Date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(instant)
      .map((p) => [p.type, p.value]),
  );
  const today = parts.year + '-' + parts.month + '-' + parts.day;
  const now = parts.hour + ':' + parts.minute;
  const date = new Date(today + 'T00:00:00Z');
  const index = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - 1);
  const yesterday = date.toISOString().slice(0, 10);
  const special = schedule.exceptions[today];
  const periods = special ?? schedule.weekly[index];
  if (periods.some((p) => now >= p.start && (p.end < p.start || now < p.end)))
    return true;
  if (special) return false;
  const previous =
    schedule.exceptions[yesterday] ?? schedule.weekly[(index + 6) % 7];
  return previous.some((p) => p.end < p.start && now < p.end);
}
export async function openBranches(sql: Sql, zoneId: string, instant: Date) {
  const { rows } = await sql.query(
    `SELECT b.id,b.data->'point' AS point,r.id AS restaurant_id,b.schedule,b.travel_minutes,b.prep_minutes,c.data->>'timezone' AS timezone,b.data->'ovens' AS ovens
 FROM branches b JOIN restaurants r ON b.restaurant_id=r.id
 JOIN accounts a ON a.id=r.owner_id JOIN markets c ON c.id=r.city_id JOIN markets p ON p.id=c.parent_id
 JOIN markets z ON z.parent_id=c.id AND z.id=ANY(b.zone_ids)
 WHERE z.id=$1 AND z.kind='zones' AND z.published AND z.status='ACTIVE' AND c.status='ACTIVE' AND p.status='ACTIVE'
 AND r.status='APPROVED' AND a.disabled_at IS NULL AND NOT b.admin_paused AND NOT b.business_paused
 AND b.data ? 'ovens' AND b.schedule IS NOT NULL AND b.prep_minutes IS NOT NULL
 AND EXISTS(SELECT FROM memberships m WHERE m.user_id=a.id AND m.role='BUSINESS' AND m.scope_type='account' AND m.status='ACTIVE')
 ORDER BY b.id`,
    [zoneId],
  );
  return rows.filter((r) =>
    openAt(r.schedule as Calendar, String(r.timezone), instant),
  );
}
