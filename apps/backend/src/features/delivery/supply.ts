import type { Sql } from '../../database.js';

// During a broadcast, defer new checkouts to a paid basket at its original
// kitchen only. If that offer is gone, protect the last remaining kitchen.
// Actual acceptance still validates capacity at the winner under lock.
export const priorityOffers = `SELECT m.*,f.branch_id AS kitchen_id,
    GREATEST(statement_timestamp(),(m.payload->>'scheduledAt')::timestamptz) AS starts_at
    FROM kitchen_offers f JOIN orders o ON o.reference=f.reference
    JOIN checkout_quotes q ON q.id=o.quote_id JOIN checkout_matches m ON m.id=q.match_id
    WHERE f.status='OPEN' AND f.expires_at>statement_timestamp()
    AND o.payment IN ('paid','cash_due') AND o.state IN ('matching','waiting')
    AND m.expires_at<=statement_timestamp()
    AND (f.branch_id=m.branch_id OR NOT EXISTS (
      SELECT FROM kitchen_offers other WHERE other.reference=f.reference
      AND other.status='OPEN' AND other.expires_at>statement_timestamp() AND other.id<>f.id))`;

// A hold occupies one courier until delivery, even before cooking starts.
export const occupied = `SELECT m.courier_shift_id AS shift_id,m.id AS match_id,m.promised_at+coalesce(o.delay_minutes,0)*interval '1 minute' AS promised_at,m.payload,m.branch_id,o.reference
FROM checkout_matches m LEFT JOIN checkout_quotes q ON q.match_id=m.id
LEFT JOIN orders o ON o.quote_id=q.id LEFT JOIN trips t ON t.reference=o.reference
WHERE m.courier_shift_id IS NOT NULL AND
(m.expires_at>clock_timestamp() OR (o.payment IN ('paid','cash_due') AND o.state IN ('confirmed','preparing','ready','dispatched') AND (t.status IS NULL OR t.status='OFFERED' AND NOT EXISTS(SELECT FROM kitchen_events k WHERE k.reference=o.reference AND k.action='reoffer') AND t.offer_until>clock_timestamp() AND NOT EXISTS(SELECT FROM trip_declines d WHERE d.offer_id=t.offer_id AND d.shift_id=m.courier_shift_id))))`;

export async function courierSlot(
  sql: Sql,
  branch: string,
  pizzas: number,
  start: Date,
  end: Date,
  scheduled: boolean,
  {
    exclude,
    required,
    preview,
    checkout,
    preferred,
  }: {
    exclude?: string;
    required?: string;
    preview?: boolean;
    checkout?: boolean;
    preferred?: string;
  } = {},
) {
  const {
    rows: [shift],
  } = await sql.query(
    `SELECT s.id FROM courier_shifts s
 JOIN fleets f ON f.id=s.fleet_id AND f.status='ACTIVE' AND s.branch_id=ANY(f.branch_ids)
 JOIN accounts a ON a.id=s.user_id AND a.disabled_at IS NULL AND a.phone_verified_at IS NOT NULL
 JOIN memberships r ON r.user_id=s.user_id AND r.role='RIDER' AND r.status='ACTIVE' AND r.scope_type='account'
 WHERE s.branch_id=$1 AND s.capacity>=$2 AND s.starts_at<=$3 AND s.ends_at>=$4
 AND NOT EXISTS(SELECT FROM ride_safety h WHERE h.shift_id=s.id AND h.resolved_at IS NULL)
 AND (s.decline_limit IS NULL OR (SELECT count(*) FROM trip_declines d WHERE d.shift_id=s.id)<s.decline_limit)
 AND (s.status='ACTIVE' OR ($5 AND s.status='PLANNED' AND s.starts_at>now()))
 AND ($7::uuid IS NULL OR s.id=$7)
 AND NOT EXISTS(SELECT FROM trips t WHERE t.shift_id=s.id AND t.status IN ('ACCEPTED','PICKED_UP','EXCEPTION'))
 AND NOT EXISTS(SELECT FROM (${occupied}) h WHERE h.shift_id=s.id AND h.match_id IS DISTINCT FROM $6::uuid
 AND (h.promised_at>$3 OR h.reference IS NOT NULL AND h.promised_at<=now())
 AND COALESCE((h.payload->>'scheduledAt')::timestamptz,now())<$4)
 ${
   checkout
     ? `AND NOT EXISTS (SELECT FROM (${priorityOffers}) p
    WHERE p.kitchen_id=s.branch_id AND p.courier_shift_id=s.id AND p.starts_at<$4
    AND (p.promised_at>$3 OR p.promised_at<=statement_timestamp()))`
     : ''
 }
 ORDER BY (s.id=$8::uuid) DESC,s.capacity,s.ends_at,s.id LIMIT 1` +
      (preview ? '' : ' FOR UPDATE OF s'),
    [
      branch,
      pizzas,
      start,
      end,
      scheduled,
      exclude ?? null,
      required ?? null,
      preferred ?? null,
    ],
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
