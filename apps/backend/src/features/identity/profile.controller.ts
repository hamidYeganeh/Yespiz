import {
  Controller,
  Post,
  HttpCode,
  UseInterceptors,
  UploadedFile,
  Get,
  Inject,
  Put,
  Req,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { Request } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { Database } from '../../database.js';
import { actor, bearer } from '../../access.js';

const profile = `jsonb_strip_nulls(jsonb_build_object('name',name,'email',email,'phone',phone,
  'gender',gender,'birth',coalesce(birth::text,''),'photo',coalesce(photo,''))) AS item`;

@Controller('account/profile')
export class ProfileController {
  constructor(@Inject(Database) private readonly db: Database) {}
  @Post('photo')
  @HttpCode(200)
  @UseInterceptors(
    FileInterceptor('photo', {
      limits: { fileSize: 71980, files: 1, fields: 0 },
    }),
  )
  upload(
    @Req() req: Request,
    @UploadedFile() file?: { buffer: Buffer; mimetype: string },
  ) {
    if (
      file?.mimetype !== 'image/jpeg' ||
      file.buffer.subarray(0, 3).toString('hex') !== 'ffd8ff' ||
      file.buffer.subarray(-2).toString('hex') !== 'ffd9'
    )
      throw new UnprocessableEntityException();
    const photo = 'data:image/jpeg;base64,' + file.buffer.toString('base64');
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), false);
      await sql.query('UPDATE accounts SET photo=$2 WHERE id=$1', [uid, photo]);
      return { photo };
    });
  }

  @Get()
  get(@Req() req: Request) {
    const token = bearer(req);
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, token, false);
      return (
        await sql.query('SELECT ' + profile + ' FROM accounts WHERE id=$1', [
          uid,
        ])
      ).rows[0].item;
    });
  }

  @Put()
  update(@Req() req: Request) {
    const token = bearer(req);
    const form = z
      .strictObject({
        name: z.string().trim().min(1).max(100),
        gender: z.enum(['male', 'female', 'unspecified']),
        birth: z.union([
          z.literal(''),
          z.iso
            .date()
            .refine(
              (day) =>
                day >= '1900-01-01' &&
                day <= new Date().toISOString().slice(0, 10),
            ),
        ]),
        photo: z
          .union([
            z.literal(''),
            z
              .string()
              .max(96000)
              .regex(/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/)
              .refine(
                (value) =>
                  Buffer.from(value.slice(23), 'base64')
                    .subarray(-2)
                    .toString('hex') === 'ffd9',
              ),
          ])
          .optional(),
      })
      .safeParse(req.body);
    if (!form.success) throw new UnprocessableEntityException();
    const { name, gender, birth, photo } = form.data;
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, token, false);
      const { rows } = await sql.query(
        `UPDATE accounts SET name=$2,gender=$3,birth=$4,photo=coalesce($5,photo)
        WHERE id=$1 RETURNING ` + profile,
        [uid, name, gender, birth || null, photo ?? null],
      );
      if (!rows.length) throw new UnprocessableEntityException();
      return rows[0].item;
    });
  }
}
