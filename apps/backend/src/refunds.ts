import Stripe from 'stripe';
import type { Database } from './database.js';

export async function processRefund(db: Database, ref?: string) {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return;
  const item = await db.transaction(
    async (sql) =>
      (
        await sql.query(
          `
 UPDATE stripe_intents SET retry_at=now()+interval '60 seconds'
 WHERE reference=(SELECT reference FROM stripe_intents WHERE result IN ('refund_required','refund_submitted')
 AND coalesce(refund_status,'pending') NOT IN ('succeeded','failed','canceled')
 AND ($1::text IS NULL OR reference=$1) AND (retry_at IS NULL OR retry_at<=now())
 ORDER BY retry_at NULLS FIRST,created_at LIMIT 1 FOR UPDATE SKIP LOCKED)
 RETURNING intent_id,reference,refund_id`,
          [ref ?? null],
        )
      ).rows[0],
  );
  if (!item) return;
  const stripe = new Stripe(key, { timeout: 10000, maxNetworkRetries: 1 });
  const intent = String(item.intent_id);
  const refund = item.refund_id
    ? await stripe.refunds.retrieve(String(item.refund_id))
    : await stripe.refunds.create(
        { payment_intent: intent },
        { idempotencyKey: 'yespiz-refund-' + intent },
      );
  await db.transaction(async (sql) => {
    if (refund.status === 'succeeded')
      await sql.query(
        "UPDATE orders SET payment='refunded',version=version+1 WHERE reference=$1 AND state IN ('cancelled','delivered') AND payment<>'refunded'",
        [item.reference],
      );
    await sql.query(
      "UPDATE stripe_intents SET result='refund_submitted',refund_id=$2,refund_status=$3 WHERE intent_id=$1",
      [intent, refund.id, refund.status],
    );
  });
}
