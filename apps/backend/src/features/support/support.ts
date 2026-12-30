import {
  Controller,
  Get,
  Post,
  Inject,
  Req,
  Param,
  UseInterceptors,
  UploadedFile,
  StreamableFile,
  NotFoundException,
  UnprocessableEntityException,
  ConflictException,
  HttpCode,
  UseGuards,
  Injectable,
  type ExecutionContext,
  Header,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { actor, bearer, command } from '../../access.js';
import { Database, type Sql } from '../../database.js';
import { validate } from '../identity/customer-auth.js';
const inbox = 'support/chat/messages',
  desk = 'admin/support/threads';
async function orderContext(sql: Sql, req: Request, uid: string) {
  const { reference } = validate(
    z.strictObject({
      reference: z
        .string()
        .regex(/^YP[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/)
        .optional(),
    }),
    req.query,
  );
  if (
    reference &&
    !(
      await sql.query(
        'SELECT 1 FROM orders WHERE reference=$1 AND user_id=$2',
        [reference, uid],
      )
    ).rows.length
  )
    throw new NotFoundException();
  return reference ?? null;
}
const body = z.strictObject({
  text: z.string().trim().min(1).max(4000),
  kind: z.enum(['text', 'audio', 'image', 'video', 'file']),
});
type Upload = { buffer: Buffer; mimetype: string };
function media(file: Upload, kind: string) {
  const buf = file.buffer,
    mime = file.mimetype.toLowerCase().split(';')[0];
  const starts = (hex: string) =>
    buf.subarray(0, hex.length / 2).toString('hex') === hex;
  const mp4 = buf.toString('ascii', 4, 8) === 'ftyp';
  const formats: Record<string, boolean> = {
    'image/png': starts('89504e470d0a1a0a'),
    'image/jpeg': starts('ffd8ff'),
    'image/webp': starts('52494646') && buf.toString('ascii', 8, 12) === 'WEBP',
    'audio/webm': starts('1a45dfa3'),
    'video/webm': starts('1a45dfa3'),
    'audio/ogg': starts('4f676753'),
    'audio/mp4': mp4,
    'video/mp4': mp4,
    'audio/mpeg': starts('494433') || starts('fffb') || starts('fff3'),
    'application/pdf': starts('255044462d'),
  };
  if (
    !formats[mime] ||
    (kind === 'file'
      ? mime !== 'application/pdf'
      : !mime.startsWith(kind + '/'))
  )
    throw new UnprocessableEntityException('UNSUPPORTED_ATTACHMENT');
  return mime;
}
const fields = `m.id,m.content AS text,m.kind,m.sent_at AS time,CASE WHEN m.author=t.customer THEN 'customer' ELSE 'support' END AS sender,CASE WHEN m.kind<>'text' THEN 'support/chat/messages/'||m.id||'/attachment' END AS url`;
async function audit(sql: Sql, uid: string, id: string, action: string) {
  await sql.query(
    'INSERT INTO support_access(thread_id,actor_id,action) VALUES($1,$2,$3)',
    [id, uid, action],
  );
}
@Injectable()
export class SupportGuard {
  constructor(@Inject(Database) private readonly db: Database) {}
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<Request>();
    await this.db.transaction((sql) => actor(sql, bearer(req), false));
    return true;
  }
}
@Controller()
export class Support {
  constructor(@Inject(Database) private readonly db: Database) {}
  @Get(desk)
  threads(@Req() req: Request) {
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), true);
      return (
        await sql.query(
          `SELECT t.id,t.reference,m.zone_id AS "zoneId",z.data->>'name' AS zone,c.data->>'name' AS city,t.version,t.state,t.updated_at AS "updatedAt",a.name AS customer,staff.name AS assignee,t.assigned_to=$1 AS mine FROM support_threads t JOIN accounts a ON t.customer=a.id LEFT JOIN accounts staff ON staff.id=t.assigned_to LEFT JOIN orders o ON o.reference=t.reference LEFT JOIN checkout_quotes q ON q.id=o.quote_id LEFT JOIN checkout_matches m ON m.id=q.match_id LEFT JOIN markets z ON z.id=m.zone_id LEFT JOIN markets c ON c.id=z.parent_id ORDER BY (t.state='OPEN') DESC,t.updated_at DESC`,
          [uid],
        )
      ).rows;
    });
  }
  @Get([inbox, desk + '/:thread/messages'])
  messages(@Req() req: Request) {
    const thread = req.params.thread
      ? validate(z.uuid(), req.params.thread)
      : null;
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), !!thread);
      const { rows } = await sql.query(
        `SELECT ${fields} FROM support_messages m JOIN support_threads t ON m.thread_id=t.id WHERE ` +
          (thread
            ? 't.id=$1'
            : 't.customer=$1 AND t.reference IS NOT DISTINCT FROM $2::text') +
          ' ORDER BY m.sent_at,m.id',
        thread ? [thread] : [uid, await orderContext(sql, req, uid)],
      );
      if (thread) {
        if (!rows.length) throw new NotFoundException();
        await audit(sql, uid, thread, 'READ');
      }
      return rows.map(({ url, ...row }) =>
        typeof url === 'string' && url ? { ...row, url: thread ? 'admin/' + url : url } : row,
      );
    });
  }
  @Post(inbox)
  @HttpCode(200)
  @UseGuards(SupportGuard)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 8388608, files: 1, fields: 2, fieldSize: 16384 },
    }),
  )
  send(@Req() req: Request, @UploadedFile() file?: Upload) {
    const data = validate(body, req.body);
    if ((data.kind === 'text') === !!file)
      throw new UnprocessableEntityException();
    const mime = file ? media(file, data.kind) : null;
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), false);
      const reference = await orderContext(sql, req, uid);
      return command(
        sql,
        req,
        uid,
        async () => {
          const {
            rows: [t],
          } = await sql.query(
            `INSERT INTO support_threads(customer,version,reference) VALUES($1,1,$2) ON CONFLICT(customer,(coalesce(reference,''))) DO UPDATE SET version=support_threads.version+1,assigned_to=CASE WHEN support_threads.state='CLOSED' THEN NULL ELSE support_threads.assigned_to END,state='OPEN',updated_at=clock_timestamp() RETURNING id`,
            [uid, reference],
          );
          const {
            rows: [m],
          } = await sql.query(
            'INSERT INTO support_messages(thread_id,author,kind,content,media_type,attachment) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,sent_at AS time',
            [t.id, uid, data.kind, data.text, mime, file?.buffer ?? null],
          );
          return {
            ...m,
            ...data,
            sender: 'customer',
            ...(file ? { url: inbox + '/' + m.id + '/attachment' } : {}),
          };
        },
        {
          ...data,
          reference,
          mime,
          checksum: file
            ? createHash('sha256').update(file.buffer).digest('hex')
            : null,
        },
      );
    });
  }
  @Post([
    desk + '/:thread/reply',
    desk + '/:thread/close',
    desk + '/:thread/claim',
  ])
  @HttpCode(200)
  action(@Req() req: Request) {
    const id = validate(z.uuid(), req.params.thread);
    const action = req.path.replace(/\/$/, '').split('/').pop()!.toLowerCase();
    const schema = z.strictObject({
      expectedVersion: z.number().int().positive(),
    });
    const data = validate(
      action === 'reply' ? schema.extend({ text: body.shape.text }) : schema,
      req.body,
    );
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), true);
      return command(sql, req, uid, async () => {
        const {
          rows: [t],
        } = await sql.query(
          `UPDATE support_threads SET assigned_to=$1,version=version+1,updated_at=clock_timestamp(),state=CASE WHEN $4='reply' THEN 'ANSWERED' WHEN $4='close' THEN 'CLOSED' ELSE state END WHERE id=$2 AND version=$3 AND state<>'CLOSED' AND (assigned_to IS NULL OR assigned_to=$1) RETURNING version`,
          [uid, id, data.expectedVersion, action],
        );
        if (!t) throw new ConflictException();
        await audit(sql, uid, id, action);
        if ('text' in data) {
          await sql.query(
            "INSERT INTO support_messages(thread_id,author,kind,content) VALUES($1,$2,'text',$3)",
            [id, uid, data.text],
          );
          await sql.query(
            "INSERT INTO account_notices(user_id,event_key,event_version,support_reference) SELECT customer,'support-reply',version,reference FROM support_threads WHERE id=$1",
            [id],
          );
        }
        return { version: t.version };
      });
    });
  }
  @Get([inbox + '/:id/attachment', 'admin/' + inbox + '/:id/attachment'])
  @Header('X-Content-Type-Options', 'nosniff')
  attachment(@Req() req: Request, @Param('id') raw: string) {
    const id = validate(z.uuid(), raw),
      admin = req.path.includes('/admin/');
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), admin);
      const {
        rows: [row],
      } = await sql.query(
        `SELECT m.thread_id,m.media_type,m.attachment FROM support_messages m JOIN support_threads t ON t.id=m.thread_id WHERE m.id=$1 AND m.attachment IS NOT NULL AND ($2 OR t.customer=$3)`,
        [id, admin, uid],
      );
      if (!row) throw new NotFoundException();
      if (admin) await audit(sql, uid, String(row.thread_id), 'ATTACHMENT');
      return new StreamableFile(Buffer.from(row.attachment as Uint8Array), {
        type: String(row.media_type),
        disposition: 'attachment',
      });
    });
  }
}
