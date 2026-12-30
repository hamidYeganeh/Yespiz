import { Controller, Get, Header, Inject, Req } from '@nestjs/common';
import type { Request } from 'express';
import { actor, bearer } from '../../access.js';
import { Database } from '../../database.js';

@Controller('account/invitations')
export class Invitations {
  constructor(@Inject(Database) private readonly db: Database) {}

  @Get('code')
  @Header('Cache-Control', 'private, no-store')
  code(@Req() req: Request) {
    return this.db.transaction(async (sql) => {
      const uid = await actor(sql, bearer(req), false);
      const { rows } = await sql.query(
        'SELECT invitation_code AS code FROM accounts WHERE id=$1',
        [uid],
      );
      return rows[0];
    });
  }
}
