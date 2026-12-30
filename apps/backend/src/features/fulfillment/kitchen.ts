import {
  ConflictException,
  Controller,
  Post,
  Get,
  HttpCode,
  Inject,
  Req,
  NotFoundException,
} from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { actor, bearer, command } from '../../access.js';
import { Database, type Sql } from '../../database.js';
import { validate } from '../identity/customer-auth.js';
import { business } from '../markets/markets.js';

type Line = {
  id: string;
  quantity: number;
  size?: string;
  toppings: string[];
  removed: string[];
  changes?: Record<string, number>;
};
export function kitchenInstructions(
  ingredients: string[],
  line: Pick<Line, 'changes' | 'toppings' | 'removed'>,
) {
  const values = new Map(Object.entries(line.changes ?? {}));
  for (const key of line.removed) values.set(key, -2);
  for (const key of line.toppings) if (!values.has(key)) values.set(key, 1);
  return [...new Set([...ingredients, ...values.keys()])]
    .filter((key) => ingredients.includes(key) || values.get(key))
    .map((key) => ({ key, change: values.get(key) ?? 0 }));
}
async function queue(sql: Sql, uid: string, reference?: string) {
  await business(sql, uid);
  const { rows } = await sql.query(
    `SELECT (SELECT sender='support' FROM order_contacts WHERE reference=o.reference AND channel='kitchen' AND participant=r.owner_id ORDER BY id DESC LIMIT 1) AS waiting,t.package_id,
 ARRAY(SELECT p.id FROM trip_packages p WHERE p.trip_id=t.id ORDER BY p.sequence) AS packages,
 (SELECT p.id FROM trip_packages p WHERE p.trip_id=t.id AND p.collected_at IS NULL ORDER BY p.sequence LIMIT 1) AS next_package,m.revision,t.status AS trip,t.offer_until, t.offer_until<=clock_timestamp() AS expired,(SELECT count(*)::int FROM trip_declines d WHERE d.offer_id=t.offer_id) AS declines,o.reference,o.branch_id,o.version,o.state,o.delay_minutes,o.simulated,b.data->>'name' AS name,q.snapshot,cr.items
FROM orders o LEFT JOIN trips t ON t.reference=o.reference JOIN branches b ON o.branch_id=b.id JOIN restaurants r ON b.restaurant_id=r.id
JOIN checkout_quotes q ON o.quote_id=q.id JOIN checkout_matches m ON m.id=q.match_id
JOIN catalog_releases cr ON cr.revision=m.revision
WHERE r.owner_id=$1 AND r.status='APPROVED' AND o.payment IN ('paid','cash_due') AND (o.state IN ('confirmed','preparing','ready') OR (o.state='dispatched' AND t.status='EXCEPTION' AND t.returning_at IS NOT NULL))
AND ($2::text IS NULL OR o.reference=$2) ORDER BY o.created_at` +
      (reference ? ' FOR UPDATE OF o' : ''),
    [uid, reference ?? null],
  );
  return rows.map((row) => {
    const snap = row.snapshot as {
      items: Record<string, number>;
      configuredItems: Line[];
      promisedAt: string;
      scheduledAt?: string;
    };
    const lines: Line[] = [
      ...Object.entries(snap.items).map(([id, quantity]) => ({
        id,
        quantity,
        toppings: [],
        removed: [],
      })),
      ...snap.configuredItems,
    ];
    return {
      reference: row.reference,
      menuRevision: Number(row.revision),
      packageId: row.package_id ?? undefined,
      packageIds: row.packages,
      nextPackageId: row.next_package,
      supportWaiting: row.waiting === true,
      tripStatus: row.trip,
      offerUntil: row.trip === 'OFFERED' ? row.offer_until : undefined,
      offerExpired: row.expired === true,
      declines: row.declines,
      branchId: row.branch_id,
      branchName: row.name,
      simulated: row.simulated,
      status: row.state === 'dispatched' ? 'returning' : row.state,
      version: row.version,
      scheduledAt: snap.scheduledAt,
      promisedAt: new Date(
        Date.parse(snap.promisedAt) + Number(row.delay_minutes) * 60000,
      ).toISOString(),
      lines: lines.map(({ id, quantity, size, toppings, removed, changes }) => {
        const item = (
          row.items as {
            id: string;
            name: string;
            size?: string;
            allergens: string[];
            ingredients?: string[];
            crossContact?: string;
          }[]
        ).find((p) => p.id === id);
        if (!item) throw new ConflictException('MISSING_PRODUCT');
        return {
          id,
          name: item.name,
          quantity,
          size: size || item.size,
          toppings,
          removed,
          changes,
          allergens: item.allergens,
          crossContact: item.crossContact ?? '',
          instructions: kitchenInstructions(item.ingredients ?? [], {
            toppings,
            removed,
            changes,
          }),
        };
      }),
    };
  });
}
@Controller('business/orders')
export class Kitchen {
  constructor(@Inject(Database) private readonly db: Database) {}
  @Get()
  list(@Req() req: Request) {
    return this.db.transaction(async (sql) =>
      queue(sql, await actor(sql, bearer(req), false)),
    );
  }
  @Post([
    ':reference/reoffer',
    ':reference/start',
    ':reference/delay',
    ':reference/ready',
  ])
  @HttpCode(200)
  update(@Req() req: Request) {
    const action = req.path.replace(/\/$/, '').split('/').pop()!.toLowerCase();
    const reference = String(req.params.reference);
    const input = z.strictObject({
      expectedVersion: z.number().int().nonnegative(),
    });
    const data =
      action === 'delay'
        ? validate(
            input.extend({ minutes: z.number().int().min(1).max(180) }),
            req.body,
          )
        : action === 'ready'
          ? validate(
              input.extend({
                packageCount: z.number().int().min(1).max(100).default(1),
                packedQuantities: z
                  .array(z.number().int().positive())
                  .optional(),
              }),
              req.body,
            )
          : validate(input, req.body);
    const minutes = 'minutes' in data ? Number(data.minutes) : 0;
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), false);
      await business(sql, uid);
      return command(sql, req, uid, async () => {
        const [order] = await queue(sql, uid, reference);
        if (!order) throw new NotFoundException();
        if (
          order.status === 'returning' ||
          order.version !== data.expectedVersion ||
          (order.status === 'ready' && action !== 'reoffer') ||
          (action === 'ready' && order.status !== 'preparing') ||
          (action === 'start' &&
            (order.status !== 'confirmed' ||
              (order.scheduledAt &&
                Date.parse(order.scheduledAt) > Date.now())))
        )
          throw new ConflictException();
        const packed =
          'packedQuantities' in data ? data.packedQuantities : undefined;
        if (
          action === 'ready' &&
          (!Array.isArray(packed) ||
            !packed.length ||
            packed.length !== order.lines.length ||
            order.lines.some((line, i) => packed[i] !== line.quantity))
        ) {
          throw new ConflictException('INCOMPLETE_PACKAGE');
        }
        if (action === 'ready') {
          const {rows:[check]}=await sql.query('SELECT passed FROM food_checks WHERE reference=$1 ORDER BY id DESC LIMIT 1',[reference]);
          if(check?.passed===false) throw new ConflictException('QUALITY_HOLD');
          const count = 'packageCount' in data ? Number(data.packageCount) : 1;
          if (count > order.lines.reduce((n, line) => n + line.quantity, 0))
            throw new ConflictException('TOO_MANY_PACKAGES');
          if (count > 1)
            await sql.query(
              'INSERT INTO trip_packages(id,trip_id,sequence) SELECT gen_random_uuid(),t.id,n FROM trips t CROSS JOIN generate_series(2,$2::integer) n WHERE t.reference=$1',
              [reference, count],
            );
        }
        if (action === 'reoffer') {
          const { rows } = await sql.query(
            "UPDATE trips SET offer_id=gen_random_uuid(),offer_until=clock_timestamp()+interval '2 minutes' WHERE reference=$1 AND status='OFFERED' AND offer_until<=clock_timestamp() RETURNING id",
            [reference],
          );
          if (!rows.length) throw new ConflictException();
        }
        const next =
          action === 'start'
            ? 'preparing'
            : action === 'ready'
              ? 'ready'
              : order.status;
        await sql.query(
          'UPDATE orders SET state=$2,delay_minutes=delay_minutes+$3,version=version+1 WHERE reference=$1',
          [reference, next, minutes],
        );
        await sql.query(
          'INSERT INTO kitchen_events(reference,version,action,minutes,actor_id,packed_quantities) VALUES($1,$2,$3,$4,$5,$6)',
          [
            reference,
            data.expectedVersion + 1,
            action,
            minutes,
            uid,
            packed ?? null,
          ],
        );
        if (action === 'start')
          await sql.query('INSERT INTO trips(reference) VALUES($1)', [
            reference,
          ]);
        if (action === 'ready')
          await sql.query(
            'UPDATE oven_queue SET released_at=now() WHERE reference=$1',
            [reference],
          );
        else if (minutes)
          await sql.query(
            "UPDATE oven_queue SET ends_at=GREATEST(ends_at,now())+$2*interval '1 minute' WHERE reference=$1",
            [reference, minutes],
          );
        return (await queue(sql, uid, reference))[0];
      });
    });
  }
}
