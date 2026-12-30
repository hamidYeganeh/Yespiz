import { expireAddressHolds, lockCheckout } from '../markets/market-lock.js';
import {
  Controller,
  HttpCode,
  Get,
  Post,
  Put,
  Delete,
  Inject,
  Req,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { Database, type Sql } from '../../database.js';
import { actor, bearer } from '../../access.js';

const required = z.string().trim().min(1).max(500);
const optional = z.string().trim().max(1000).optional();
export const input = z.strictObject({
  name: required,
  line: required,
  point: z.strictObject({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
  }),
  unit: optional,
  city: optional,
  region: optional,
  postalCode: optional,
  country: optional,
  deliveryNotes: optional,
});
const projection = `jsonb_strip_nulls(jsonb_build_object('id',id,'name',name,'line',line,'point',jsonb_build_object('lat',lat,'lng',lng),'unit',unit,'city',city,'region',region,'postalCode',postal_code,'country',country,'deliveryNotes',delivery_notes)) AS item`;
export async function book(sql: Sql, uid: string) {
  const { rows } = await sql.query(
    'SELECT id, ' +
      projection +
      ' FROM addresses WHERE user_id=$1 ORDER BY selected DESC,created_at,id',
    [uid],
  );
  return { items: rows.map((r) => r.item), selectedId: rows[0]?.id };
}
@Controller('account')
export class AddressesController {
  constructor(@Inject(Database) private readonly db: Database) {}
  @Put('preferences/delivery-address')
  select(@Req() req: Request) {
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), false);
      const parsed = z
        .strictObject({ selectedId: z.uuid() })
        .safeParse(req.body);
      if (!parsed.success) throw new UnprocessableEntityException();
      await sql.query('SELECT id FROM accounts WHERE id=$1 FOR UPDATE', [uid]);
      await sql.query(
        'UPDATE addresses SET selected=false WHERE user_id=$1 AND selected',
        [uid],
      );
      const { rows } = await sql.query(
        'UPDATE addresses SET selected=true WHERE user_id=$1 AND id=$2 RETURNING id',
        [uid, parsed.data.selectedId],
      );
      if (!rows.length) throw new NotFoundException();
      return book(sql, uid);
    });
  }
  @Get('addresses')
  list(@Req() req: Request) {
    return this.db.transaction(async (sql) =>
      book(sql, await actor(sql, bearer(req), false)),
    );
  }
  @Post('addresses')
  @HttpCode(200)
  create(@Req() req: Request) {
    return this.write(req);
  }
  @Put('addresses/:addressId')
  update(@Req() req: Request) {
    return this.write(req);
  }
  @Delete('addresses/:addressId')
  remove(@Req() req: Request) {
    return this.write(req);
  }
  private write(req: Request) {
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), false);
      const id = req.params.addressId;
      if (typeof id !== 'string' && id !== undefined) throw new NotFoundException();
      if (req.method !== 'POST' && !z.uuid().safeParse(id).success)
        throw new NotFoundException();
      await lockCheckout(sql);
      await sql.query('SELECT id FROM accounts WHERE id=$1 FOR UPDATE', [uid]);
      if (req.method === 'DELETE') {
        const { rows } = await sql.query(
          'DELETE FROM addresses WHERE user_id=$1 AND id=$2 RETURNING id',
          [uid, id],
        );
        if (!rows.length) throw new NotFoundException();
        await expireAddressHolds(sql, uid, String(id));
        return book(sql, uid);
      }
      const parsed = input.safeParse(req.body);
      if (!parsed.success) throw new UnprocessableEntityException();
      return saveAddress(sql, uid, parsed.data, id);
    });
  }
}

export async function saveAddress(
  sql: Sql,
  uid: string,
  a: z.infer<typeof input>,
  id?: string,
) {
  const values = [
    uid,
    a.name,
    a.line,
    a.point.lat,
    a.point.lng,
    a.unit ?? null,
    a.city ?? null,
    a.region ?? null,
    a.postalCode ?? null,
    a.country ?? null,
    a.deliveryNotes ?? null,
  ];
  // The account row lock serializes retries, including a lost POST response.
  // Compare the entire delivery address so units at the same pin stay distinct.
  if (!id) {
    const { rows } = await sql.query(
      `SELECT ${projection} FROM addresses WHERE user_id=$1
           AND name=$2 AND line=$3 AND lat=$4 AND lng=$5
           AND coalesce(unit,'')=coalesce($6::text,'')
           AND coalesce(city,'')=coalesce($7::text,'')
           AND coalesce(region,'')=coalesce($8::text,'')
           AND coalesce(postal_code,'')=coalesce($9::text,'')
           AND coalesce(country,'')=coalesce($10::text,'')
           AND coalesce(delivery_notes,'')=coalesce($11::text,'')
           ORDER BY selected DESC,created_at,id LIMIT 1`,
      values,
    );
    if (rows.length) return rows[0].item;
  }
  const statement = id
    ? 'UPDATE addresses SET name=$2,line=$3,lat=$4,lng=$5,unit=$6,city=$7,region=$8,postal_code=$9,country=$10,delivery_notes=$11 WHERE user_id=$1 AND id=$12'
    : 'INSERT INTO addresses(user_id,name,line,lat,lng,unit,city,region,postal_code,country,delivery_notes) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)';
  const { rows } = await sql.query(
    statement + ' RETURNING ' + projection,
    id ? [...values, id] : values,
  );
  if (!rows.length) throw new NotFoundException();
  if (id) await expireAddressHolds(sql, uid, id);
  return rows[0].item;
}
