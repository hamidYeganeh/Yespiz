import {
  Controller,
  Get,
  Post,
  Inject,
  Req,
  HttpCode,
  Header,
  ConflictException,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { actor, bearer, command, digestToken } from '../../access.js';
import { Database } from '../../database.js';
import { business } from '../markets/markets.js';
import { rider } from '../delivery/courier.js';
import { authorized } from '../delivery/fleets.js';
import { validate } from '../identity/customer-auth.js';

const routes = [
  'admin/operations/orders/:reference/contacts/:channel',
  'business/orders/:reference/support',
  'courier/orders/:reference/support',
];
const input = z.strictObject({
  text: z.string().trim().min(1).max(1000),
  context: z.string().length(64),
});
@Controller()
export class OrderContacts {
  constructor(@Inject(Database) private readonly db: Database) {}
  @Get(routes)
  @Header('Cache-Control', 'private, no-store')
  list(@Req() req: Request) {
    return this.handle(req);
  }
  @Post(routes)
  @HttpCode(200)
  send(@Req() req: Request) {
    return this.handle(req, validate(input, req.body));
  }
  private handle(req: Request, data?: z.infer<typeof input>) {
    const admin = req.params.channel !== undefined;
    const channel = admin
      ? validate(z.enum(['kitchen', 'courier']), req.params.channel)
      : req.route.path.includes('courier/orders/')
        ? 'courier'
        : 'kitchen';
    const reference = validate(z.string().max(80), req.params.reference);
    return this.db.transaction(async (sql) => {
      const uid =
        !admin && channel === 'courier'
          ? await rider(sql, req)
          : await actor(sql, bearer(req), admin);
      if (!admin)
        await (channel === 'courier'
          ? authorized(sql, uid)
          : business(sql, uid));
      const {
        rows: [order],
      } = await sql.query(
        "SELECT state FROM orders WHERE reference=$1 AND payment IN ('paid','cash_due') FOR SHARE",
        [reference],
      );
      if (!order) throw new NotFoundException();
      const {
        rows: [target],
      } = await sql.query(
        channel === 'kitchen'
          ? `SELECT r.owner_id AS participant,b.id AS assignment FROM orders o JOIN branches b ON o.branch_id=b.id JOIN restaurants r ON b.restaurant_id=r.id WHERE o.reference=$1 AND r.status='APPROVED' AND (o.state IN ('confirmed','preparing','ready') OR EXISTS(SELECT FROM trips t WHERE t.reference=o.reference AND t.status='EXCEPTION' AND t.returning_at IS NOT NULL)) FOR SHARE OF r,b`
          : `SELECT s.user_id AS participant,t.offer_id AS assignment FROM trips t JOIN courier_shifts s ON t.shift_id=s.id JOIN fleets f ON f.id=s.fleet_id JOIN orders o ON o.reference=t.reference WHERE t.reference=$1 AND t.status IN ('ACCEPTED','PICKED_UP','EXCEPTION') AND s.status='ACTIVE' AND f.status='ACTIVE' AND s.branch_id=ANY(f.branch_ids) AND s.branch_id=o.branch_id FOR SHARE OF t,s,f`,
        [reference],
      );
      if (!target?.participant || (!admin && target.participant !== uid))
        throw new NotFoundException();
      const context = digestToken(
        JSON.stringify([
          reference,
          channel,
          target.participant,
          target.assignment,
        ]),
      ).toString('hex');
      const params = [reference, channel, target.participant];
      if (!data) {
        await sql.query(
          'INSERT INTO contact_access(reference,channel,actor_id) VALUES($1,$2,$3)',
          [reference, channel, uid],
        );
        const { rows } = await sql.query(
          'SELECT id::text,sender,body AS text,sent_at AS time FROM order_contacts WHERE reference=$1 AND channel=$2 AND participant=$3 ORDER BY id',
          params,
        );
        return { context, messages: rows };
      }
      if (context !== data.context) throw new ConflictException();
      if (admin) {
        const {
          rows: [last],
        } = await sql.query(
          'SELECT actor_id,action FROM operation_events WHERE reference=$1 ORDER BY version DESC LIMIT 1',
          [reference],
        );
        if (last?.actor_id !== uid || last.action === 'release')
          throw new ForbiddenException();
      }
      return command(sql, req, uid, async () => {
        const {
          rows: [message],
        } = await sql.query(
          'INSERT INTO order_contacts(reference,channel,participant,actor_id,sender,body) VALUES($1,$2,$3,$4,$5,$6) RETURNING id::text,sender,body AS text,sent_at AS time',
          [...params, uid, admin ? 'support' : channel, data.text],
        );
        return message;
      });
    });
  }
}
