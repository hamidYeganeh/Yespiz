import Stripe from 'stripe';
import type { Database } from '../../database.js';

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
 RETURNING intent_id,reference,refund_id,approval_id,(SELECT amount_minor FROM refund_approvals WHERE id=approval_id) AS amount`,
          [ref ?? null],
        )
      ).rows[0],
  );
  if (!item) return;
  if (
    typeof item.intent_id !== 'string' ||
    (item.refund_id != null && typeof item.refund_id !== 'string') ||
    (item.approval_id != null && typeof item.approval_id !== 'string')
  )
    throw new Error('Invalid refund identifiers');
  const stripe = new Stripe(key, { timeout: 10000, maxNetworkRetries: 1 });
  const intent = item.intent_id;
  const refund = item.refund_id
    ? await stripe.refunds.retrieve(item.refund_id)
    : await stripe.refunds.create(
        {
          payment_intent: intent,
          ...(item.amount ? { amount: Number(item.amount) } : {}),
        },
        { idempotencyKey: 'yespiz-refund-' + (item.approval_id ?? intent) },
      );
  await db.transaction(async (sql) => {
    const {
      rows: [order],
    } = await sql.query(
      "SELECT o.refunded_minor,(q.snapshot->>'total')::int AS total FROM orders o JOIN checkout_quotes q ON q.id=o.quote_id WHERE o.reference=$1 FOR UPDATE OF o",
      [item.reference],
    );
    const current = await sql.query(
      "SELECT 1 FROM stripe_intents WHERE intent_id=$1 AND approval_id IS NOT DISTINCT FROM $2::uuid AND result IN ('refund_required','refund_submitted') AND refund_status IS DISTINCT FROM 'succeeded' FOR UPDATE",
      [intent, item.approval_id],
    );
    if (!current.rows.length) return;
    if (refund.status === 'succeeded') {
      const refunded = Number(order.refunded_minor) + refund.amount;
      await sql.query(
        `SELECT post_cash($1,coalesce(c.source,'legacy'),$2,'refund',$3,
          coalesce($5,c.currency,q.snapshot->>'currency'),coalesce(to_timestamp($4),now()))
         FROM orders o JOIN checkout_quotes q ON q.id=o.quote_id
         LEFT JOIN cash_events c ON c.reference=o.reference AND c.kind='capture' WHERE o.reference=$1`,
        [
          item.reference,
          refund.id,
          -refund.amount,
          refund.created ?? null,
          refund.currency ?? null,
        ],
      );
      if (item.approval_id) {
        if (refund.amount !== item.amount || refunded > Number(order.total))
          throw new Error('Refund amount mismatch');
        await sql.query(
          'UPDATE refund_approvals SET completed_at=now(),provider_id=$2 WHERE id=$1',
          [item.approval_id, refund.id],
        );
      }
      const partial = !!item.approval_id && refunded < Number(order.total);
      await sql.query(
        "UPDATE orders SET refunded_minor=$2,payment=CASE WHEN $3::boolean THEN payment ELSE 'refunded' END,version=version+1 WHERE reference=$1 AND state IN ('cancelled','delivered') AND payment<>'refunded'",
        [item.reference, refunded, partial],
      );
      if (partial) {
        await sql.query(
          "UPDATE stripe_intents SET result='confirmed',approval_id=NULL,refund_id=NULL,refund_status=NULL,retry_at=NULL WHERE intent_id=$1",
          [intent],
        );
        return;
      }
    }
    await sql.query(
      "UPDATE stripe_intents SET result='refund_submitted',refund_id=$2,refund_status=$3 WHERE intent_id=$1",
      [intent, refund.id, refund.status],
    );
  });
}
