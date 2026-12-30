import {
  BadRequestException,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
  Req,
  ServiceUnavailableException,
  type RawBodyRequest,
} from '@nestjs/common';
import type { Request } from 'express';
import Stripe from 'stripe';
import { processRefund } from './refunds.js';
import { actor, bearer, command } from '../../access.js';
import { validate } from '../identity/customer-auth.js';
import { z } from 'zod';
import { Database } from '../../database.js';
import { lockCheckout } from '../markets/market-lock.js';
import { one, fulfillPaid, release } from '../commerce/orders.js';
import { assertMethod } from './payment-settings.js';

function provider() {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key || !process.env.STRIPE_WEBHOOK_SECRET)
    throw new ServiceUnavailableException('Stripe not configured');
  return new Stripe(key, { timeout: 10000, maxNetworkRetries: 1 });
}
export function matchesMethod(selected: unknown, charge: Stripe.Charge) {
  const details = charge.payment_method_details;
  if (selected === 'Klarna') return details?.type === 'klarna';
  if (details?.type !== 'card') return false;
  const wallet = details.card?.wallet?.type;
  if (selected === 'Google Pay') return wallet === 'google_pay';
  if (selected === 'Apple Pay') return wallet === 'apple_pay';
  return (selected === 'Stripe' || selected === 'card') && !wallet;
}

@Controller()
export class StripePayments {
  constructor(@Inject(Database) private db: Database) {}
  private async customer(uid: string, create: boolean) {
    const saved = await this.db.transaction(
      async (sql) =>
        (
          await sql.query(
            'SELECT customer_id FROM stripe_customers WHERE user_id=$1',
            [uid],
          )
        ).rows[0],
    );
    if (saved) return String(saved.customer_id);
    if (!create) return;
    const customer = await provider().customers.create(
      { metadata: { account: uid } },
      { idempotencyKey: 'yespiz-customer-' + uid },
    );
    return this.db.transaction(async (sql) => {
      await sql.query(
        'INSERT INTO stripe_customers(user_id,customer_id) VALUES($1,$2) ON CONFLICT(user_id) DO NOTHING',
        [uid, customer.id],
      );
      return String(
        (
          await sql.query(
            'SELECT customer_id FROM stripe_customers WHERE user_id=$1',
            [uid],
          )
        ).rows[0].customer_id,
      );
    });
  }
  @Get('account/payment-methods')
  async methods(@Req() req: Request) {
    const uid = await this.db.transaction(async (sql) => {
      const id = await actor(sql, bearer(req), false);
      await assertMethod(sql, 'card');
      return id;
    });
    const customer = await this.customer(uid, false);
    if (!customer) return { cards: [] };
    const cards = await provider().customers.listPaymentMethods(customer, {
      type: 'card',
      limit: 100,
    });
    return {
      cards: cards.data
        .filter(
          (c) => c.card && !c.card.wallet && c.allow_redisplay === 'always',
        )
        .map((c) => ({
          id: c.id,
          brand: c.card!.brand,
          lastFour: c.card!.last4,
          expiryMonth: c.card!.exp_month,
          expiryYear: c.card!.exp_year,
        })),
    };
  }
  @Post('account/payment-methods/cards')
  @HttpCode(200)
  async setupCard(@Req() req: Request) {
    validate(z.strictObject({ consent: z.literal(true) }), req.body);
    const key = validate(z.uuid(), req.get('Idempotency-Key'));
    const uid = await this.db.transaction(async (sql) => {
      const id = await actor(sql, bearer(req), false);
      await assertMethod(sql, 'card');
      return id;
    });
    const customer = await this.customer(uid, true);
    const setup = await provider().setupIntents.create(
      { customer, usage: 'on_session', allowed_payment_method_types: ['card'] },
      { idempotencyKey: 'yespiz-setup-' + uid + '-' + key },
    );
    return { clientSecret: setup.client_secret };
  }
  @Post('admin/orders/:reference/refunds')
  @HttpCode(200)
  async refund(@Req() req: Request) {
    const data = validate(
      z.strictObject({
        amountMinor: z.number().int().positive().max(2147483647),
        expectedRefundedMinor: z.number().int().nonnegative().optional(),
        reason: z.string().trim().min(3).max(500),
      }),
      req.body,
    );
    const ref = String(req.params.reference);
    const result = await this.db.transaction(async (sql) => {
      const admin = await actor(sql, bearer(req), true);
      return command(sql, req, admin, async () => {
        const {
          rows: [row],
        } = await sql.query(
          `SELECT o.state,o.simulated,o.refunded_minor,(q.snapshot->>'total')::int AS total FROM orders o JOIN checkout_quotes q ON o.quote_id=q.id
        WHERE o.reference=$1 AND o.payment='paid' AND o.state IN ('matching','waiting','delivered','cancelled')
        FOR UPDATE OF o`,
          [ref],
        );
        const remaining = Number(row?.total) - Number(row?.refunded_minor);
        if (
          !row ||
          (data.expectedRefundedMinor ?? 0) !== row.refunded_minor ||
          data.amountMinor > remaining ||
          (data.amountMinor !== remaining && row.state !== 'delivered')
        )
          throw new ConflictException('REFUND_UNAVAILABLE');
        const approval = await sql.query(
          'INSERT INTO refund_approvals(reference,actor_id,amount_minor,reason,completed_at) VALUES($1,$2,$3,$4,CASE WHEN $5::boolean THEN now() END) RETURNING id',
          [ref, admin, data.amountMinor, data.reason, row.simulated],
        );
        if (!row.simulated) {
          const queued = await sql.query(
            "UPDATE stripe_intents SET result='refund_required',approval_id=$2,retry_at=NULL WHERE reference=$1 AND result='confirmed' RETURNING reference",
            [ref, approval.rows[0].id],
          );
          if (!queued.rows.length) throw new ConflictException();
        }
        await sql.query(
          "UPDATE kitchen_offers SET status='CLOSED',version=version+1 WHERE reference=$1 AND status='OPEN'",
          [ref],
        );
        await sql.query(
          "UPDATE orders SET state=CASE WHEN state='delivered' THEN state ELSE 'cancelled' END,payment=CASE WHEN simulated AND $2::int=$3::int THEN 'refunded' ELSE payment END,refunded_minor=refunded_minor+CASE WHEN simulated THEN $2::int ELSE 0 END,version=version+1,next_dispatch=NULL WHERE reference=$1",
          [ref, data.amountMinor, remaining],
        );
        return { ok: true };
      });
    });
    await processRefund(this.db, ref).catch(() => undefined);
    return result;
  }
  @Post('orders/:reference/stripe-intent')
  @HttpCode(200)
  async intent(@Req() req: Request) {
    const ref = String(req.params.reference);
    const data = await this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), false);
      const row = await one(sql, uid, ref);
      if (row.effective !== 'pending') throw new ConflictException();
      const snap = row.snapshot as Record<string, unknown>;
      await assertMethod(sql, snap.paymentMethod);
      return {
        amount: Number(snap.total),
        currency: String(snap.currency).toLowerCase(),
        method: String(snap.paymentMethod),
        uid,
      };
    });
    const stripe = provider();
    const card = data.method === 'Stripe' || data.method === 'card';
    const customer = card ? await this.customer(data.uid, true) : undefined;
    const customerSession = customer
      ? await stripe.customerSessions.create({
          customer,
          components: {
            payment_element: {
              enabled: true,
              features: {
                payment_method_save: 'enabled',
                payment_method_save_usage: 'on_session',
                payment_method_redisplay: 'enabled',
                payment_method_remove: 'enabled',
              },
            },
          },
        })
      : undefined;
    const intent = await stripe.paymentIntents.create(
      {
        customer,
        amount: data.amount,
        currency: data.currency,
        allowed_payment_method_types: [
          data.method === 'Klarna' ? 'klarna' : 'card',
        ],
        metadata: { reference: ref },
        description: 'Yespiz ' + ref,
      },
      { idempotencyKey: 'yespiz-order-' + ref },
    );
    await this.db.transaction(async (sql) => {
      const row = await one(sql, data.uid, ref, true);
      if (row.effective !== 'pending') throw new ConflictException();
      const saved = await sql.query(
        `INSERT INTO stripe_intents(reference,intent_id) VALUES($1,$2)
    ON CONFLICT(reference) DO UPDATE SET intent_id=excluded.intent_id
    WHERE stripe_intents.intent_id=excluded.intent_id AND stripe_intents.result IS NULL RETURNING reference`,
        [ref, intent.id],
      );
      if (!saved.rows.length) throw new ConflictException();
    });
    return {
      clientSecret: intent.client_secret,
      method: data.method,
      customerSessionClientSecret: customerSession?.client_secret,
    };
  }

  @Post('webhooks/stripe')
  @HttpCode(200)
  async webhook(@Req() req: RawBodyRequest<Request>) {
    const stripe = provider();
    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(
        req.rawBody!,
        req.get('stripe-signature')!,
        process.env.STRIPE_WEBHOOK_SECRET!,
      );
    } catch {
      throw new BadRequestException('Invalid Stripe signature');
    }
    if (
      event.type === 'payment_intent.payment_failed' ||
      event.type === 'payment_intent.canceled'
    ) {
      const intent = event.data.object;
      const ref = intent.metadata.reference;
      if (!ref) return { received: true };
      await this.db.transaction(async (sql) => {
        const {
          rows: [order],
        } = await sql.query(
          "SELECT q.match_id FROM orders o JOIN checkout_quotes q ON q.id=o.quote_id WHERE o.reference=$1 AND o.state='pending' FOR UPDATE OF o",
          [ref],
        );
        if (!order) return;
        const canceled = event.type === 'payment_intent.canceled';
        const updated = await sql.query(
          'UPDATE stripe_intents SET last_failure=$3 WHERE intent_id=$1 AND reference=$2 AND result IS NULL RETURNING reference',
          [
            intent.id,
            ref,
            canceled
              ? 'canceled'
              : (intent.last_payment_error?.code ?? 'failed'),
          ],
        );
        if (!updated.rows.length) return;
        await sql.query(
          "INSERT INTO payment_attempts(reference,request_key,provider,amount,currency,status,finished_at) VALUES($1,$2,'stripe',$3,$4,'failed',now()) ON CONFLICT(reference,request_key) DO NOTHING",
          [ref, event.id, intent.amount, intent.currency],
        );
        // A decline is retryable on the same PaymentIntent.
        if (canceled) {
          await release(sql, order.match_id);
          await sql.query(
            "UPDATE orders SET state='cancelled',payment='failed',version=version+1 WHERE reference=$1",
            [ref],
          );
        }
      });
      return { received: true };
    }
    if (event.type !== 'payment_intent.succeeded') return { received: true };
    const intent = event.data.object;
    const ref = intent.metadata.reference;
    if (!ref) return { received: true };
    const found = await this.db.transaction(
      async (sql) =>
        (
          await sql.query(
            'SELECT o.user_id,i.result FROM stripe_intents i JOIN orders o USING(reference) WHERE i.intent_id=$1 AND i.reference=$2',
            [intent.id, ref],
          )
        ).rows[0],
    );
    if (
      !found ||
      found.result === 'confirmed' ||
      found.result === 'refund_submitted'
    )
      return { received: true };
    const charge =
      typeof intent.latest_charge === 'string'
        ? await stripe.charges.retrieve(intent.latest_charge)
        : intent.latest_charge;
    if (!charge || charge.payment_intent !== intent.id)
      throw new ConflictException();
    const refund = await this.db.transaction(async (sql) => {
      await lockCheckout(sql);
      await sql.query('SELECT id FROM accounts WHERE id=$1 FOR UPDATE', [
        found.user_id,
      ]);
      const row = await one(sql, String(found.user_id), ref, true);
      const {
        rows: [current],
      } = await sql.query(
        'SELECT result FROM stripe_intents WHERE intent_id=$1 FOR UPDATE',
        [intent.id],
      );
      if (current.result) return current.result === 'refund_required';
      // Even an expired reservation has a real charge and a subsequent reversal.
      await sql.query(
        "SELECT post_cash($1,$6,$2,'capture',$3,$4,coalesce(to_timestamp($5),now()))",
        [
          ref,
          intent.id,
          intent.amount_received,
          intent.currency,
          event.created ?? null,
          intent.livemode ? 'stripe' : 'stripe_test',
        ],
      );
      const snap = row.snapshot as Record<string, unknown>;
      let accepted =
        row.effective === 'pending' &&
        intent.amount_received === snap.total &&
        intent.currency === String(snap.currency).toLowerCase() &&
        matchesMethod(snap.paymentMethod, charge);
      if (accepted) {
        await sql.query('SAVEPOINT fulfillment');
        try {
          await fulfillPaid(sql, String(found.user_id), ref, row);
        } catch (e) {
          if (!(e instanceof ConflictException)) throw e;
          await sql.query('ROLLBACK TO SAVEPOINT fulfillment');
          accepted = false;
        }
      }
      if (accepted) {
        await sql.query(
          "INSERT INTO payment_attempts(reference,request_key,provider,amount,currency,status,finished_at) VALUES($1,$2,'stripe',$3,$4,'paid',now())",
          [ref, intent.id, snap.total, snap.currency],
        );
      } else if (row.state === 'pending') {
        await release(sql, row.match_id);
        await sql.query(
          "UPDATE orders SET state='cancelled',payment='failed',version=version+1 WHERE reference=$1",
          [ref],
        );
      }
      await sql.query(
        'UPDATE stripe_intents SET result=$2,last_failure=NULL WHERE intent_id=$1',
        [intent.id, accepted ? 'confirmed' : 'refund_required'],
      );
      return !accepted;
    });
    if (refund) await processRefund(this.db, ref);
    return { received: true };
  }
}
