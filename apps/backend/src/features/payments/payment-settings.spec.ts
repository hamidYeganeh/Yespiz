import { ConflictException, NotFoundException } from '@nestjs/common';
import type { Request } from 'express';
import type { Database, Sql } from '../../database.js';
import { Orders } from '../commerce/orders.js';
import { assertMethod, PaymentSettings } from './payment-settings.js';

const sql: Sql = {
  query: async () => ({
    rows: [{ version: 1, methods: {
      card: true, cash: true, klarna: true, googlePay: true, applePay: true,
    } }],
  }),
};
const db = { transaction: (work) => work(sql) } as Database;

describe('production order methods', () => {
  beforeEach(() => {
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('STRIPE_SECRET_KEY', '');
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', '');
    vi.stubEnv('YESRIDE_DELIVERY_CENTS', '420');
    vi.stubEnv('CRON_SECRET', 'fixture-dispatch-only');
    for (const name of ['ACCOUNT_SID', 'API_KEY_SID', 'API_KEY_SECRET', 'FROM'])
      vi.stubEnv('TWILIO_' + name, 'fixture');
  });
  afterEach(() => { vi.unstubAllEnvs(); });

  it('admits cash without online payments and never offers test cards', async () => {
    const settings = new PaymentSettings(db);
    expect(await settings.list()).toEqual({ methods: ['Cash'] });
    await assertMethod(sql, 'Cash');
    expect(() => new Orders(db).simulate({} as Request)).toThrow(NotFoundException);
    vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_fixture');
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', 'fixture');
    await expect(assertMethod(sql, 'card')).rejects.toThrow(ConflictException);
    expect(await settings.list()).toEqual({ methods: ['Cash'] });
  });

  it('refuses an unconfigured rider fee before placing the order', async () => {
    vi.stubEnv('YESRIDE_DELIVERY_CENTS', '');
    expect(await new PaymentSettings(db).list()).toEqual({ methods: [] });
    await expect(assertMethod(sql, 'Cash')).rejects.toThrow(ConflictException);
  });
});
