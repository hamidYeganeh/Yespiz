import type { Sql } from '../../database.js';

// Checkout readers can run concurrently. Acquire before order or capacity locks,
// so an administrative pause cannot race the creation or use of a hold.
export async function lockCheckout(sql: Sql) {
  await sql.query('SELECT pg_advisory_xact_lock_shared(777403)');
}
export async function lockMarketChange(sql: Sql) {
  await sql.query('SELECT pg_advisory_xact_lock(777403)');
}
export async function expireMarketHolds(sql: Sql, market: string) {
  return expireHolds(sql, market, null, null);
}
export async function expireAddressHolds(
  sql: Sql,
  uid: string,
  addressId: string,
) {
  return expireHolds(sql, null, uid, addressId);
}
export async function expireBranchHolds(
  sql: Sql,
  branchId: string,
  zoneIds: string[],
) {
  if (zoneIds.length)
    await expireHolds(sql, null, null, null, branchId, zoneIds);
}
async function expireHolds(
  sql: Sql,
  market: string | null,
  uid: string | null,
  addressId: string | null,
  branchId: string | null = null,
  zoneIds: string[] = [],
) {
  await sql.query(
    `WITH RECURSIVE tree AS (
 SELECT id FROM markets WHERE id=$1
 UNION ALL SELECT m.id FROM markets m JOIN tree t ON t.id=m.parent_id
 ), expired AS (
 UPDATE checkout_matches m SET expires_at=clock_timestamp()
 WHERE (m.zone_id IN (SELECT id FROM tree) OR (m.user_id=$2 AND m.payload->>'addressId'=$3) OR (m.branch_id=$5 AND m.zone_id=ANY($6::uuid[]))) AND m.expires_at>clock_timestamp()
 AND NOT EXISTS (SELECT FROM checkout_quotes q JOIN orders o ON o.quote_id=q.id
 WHERE q.match_id=m.id AND (o.payment IN ('paid','cash_due') OR EXISTS(SELECT FROM payment_attempts p WHERE p.reference=o.reference AND p.status='pending')))
 RETURNING m.id
 ), released AS (
 UPDATE oven_queue SET released_at=clock_timestamp() WHERE reference IN (SELECT id::text FROM expired) AND released_at IS NULL
 )
 UPDATE orders o SET state='cancelled',payment='failed',version=o.version+1,cancellation=jsonb_build_object('reason',$4::text)
 FROM checkout_quotes q WHERE q.match_id IN (SELECT id FROM expired) AND o.quote_id=q.id AND o.state='pending' AND o.payment='pending'`,
    [
      market,
      uid,
      addressId,
      branchId
        ? 'BRANCH_COVERAGE_CHANGED'
        : market
          ? 'AREA_PAUSED'
          : 'ADDRESS_CHANGED',
      branchId,
      zoneIds,
    ],
  );
}
