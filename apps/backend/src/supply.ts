import type { Sql } from './database.js';

// A hold occupies one courier until delivery, even before cooking starts.
export const occupied = `SELECT m.courier_shift_id AS shift_id,m.id AS match_id,m.promised_at+coalesce(o.delay_minutes,0)*interval '1 minute' AS promised_at,m.payload,m.branch_id,o.reference
FROM checkout_matches m LEFT JOIN checkout_quotes q ON q.match_id=m.id
LEFT JOIN orders o ON o.quote_id=q.id LEFT JOIN trips t ON t.reference=o.reference
WHERE m.courier_shift_id IS NOT NULL AND
(m.expires_at>clock_timestamp() OR (o.payment='paid' AND o.state IN ('confirmed','preparing','ready','dispatched') AND (t.status IS NULL OR t.status='OFFERED' AND NOT EXISTS(SELECT FROM kitchen_events k WHERE k.reference=o.reference AND k.action='reoffer') AND t.offer_until>clock_timestamp() AND NOT EXISTS(SELECT FROM trip_declines d WHERE d.offer_id=t.offer_id AND d.shift_id=m.courier_shift_id))))`;

export async function courierSlot(
  sql: Sql,
  branch: string,
  pizzas: number,
  start: Date,
  end: Date,
  scheduled: boolean,
  exclude?: string,
  required?: string,
  preview = false,
) {
  const {
    rows: [shift],
  } = await sql.query(
    `SELECT s.id FROM courier_shifts s
 JOIN fleets f ON f.id=s.fleet_id AND f.status='ACTIVE' AND s.branch_id=ANY(f.branch_ids)
 JOIN accounts a ON a.id=s.user_id AND a.disabled_at IS NULL AND a.phone_verified_at IS NOT NULL
 JOIN memberships r ON r.user_id=s.user_id AND r.role='RIDER' AND r.status='ACTIVE' AND r.scope_type='account'
 WHERE s.branch_id=$1 AND s.capacity>=$2 AND s.starts_at<=$3 AND s.ends_at>=$4
 AND (s.status='ACTIVE' OR ($5 AND s.status='PLANNED' AND s.starts_at>now()))
 AND ($7::uuid IS NULL OR s.id=$7)
 AND NOT EXISTS(SELECT FROM trips t WHERE t.shift_id=s.id AND t.status IN ('ACCEPTED','PICKED_UP','EXCEPTION'))
 AND NOT EXISTS(SELECT FROM (${occupied}) h WHERE h.shift_id=s.id AND h.match_id IS DISTINCT FROM $6::uuid
 AND (h.promised_at>$3 OR h.reference IS NOT NULL AND h.promised_at<=now())
 AND COALESCE((h.payload->>'scheduledAt')::timestamptz,now())<$4)
 ORDER BY s.capacity,s.ends_at,s.id LIMIT 1` +
      (preview ? '' : ' FOR UPDATE OF s'),
    [branch, pizzas, start, end, scheduled, exclude ?? null, required ?? null],
  );
  return shift ? String(shift.id) : null;
}
export async function hasCommitment(sql: Sql, id: string) {
  return (
    (
      await sql.query(
        `SELECT 1 FROM (${occupied}) h WHERE h.shift_id=$1 LIMIT 1`,
        [id],
      )
    ).rows.length > 0
  );
}
