import { SmsSender } from './courier.js';

describe('Twilio SMS', () => {
  const sid = 'AC' + '1'.repeat(32);
  const send = vi.fn();

  beforeEach(() => {
    vi.stubGlobal('fetch', send);
    vi.stubEnv('TWILIO_ACCOUNT_SID', sid);
    vi.stubEnv('TWILIO_API_KEY_SID', 'SK' + '2'.repeat(32));
    vi.stubEnv('TWILIO_API_KEY_SECRET', 'local-test');
    vi.stubEnv('TWILIO_MESSAGING_SERVICE_SID', '');
    vi.stubEnv('TWILIO_FROM', '+12025550100');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    send.mockReset();
  });

  it('uses exactly one sender and accepts a queued receipt', async () => {
    send.mockImplementation(async () => Response.json({ sid: 'SM1', status: 'queued' }));
    const sms = new SmsSender();
    await sms.send('+12025550101', '123456');
    vi.stubEnv('TWILIO_MESSAGING_SERVICE_SID', 'MG' + '3'.repeat(32));
    await sms.send('+12025550101', '123456');
    for (const [url, init] of send.mock.calls) {
      expect(url).toBe('https://api.twilio.com/2010-04-01/Accounts/' + sid + '/Messages.json');
      expect(init).toMatchObject({ method: 'POST', redirect: 'error' });
      expect(init.headers.Authorization).toMatch(/^Basic /);
      expect(init.body.get('Body')).toContain('123456');
      expect(init.body.get('To')).toBe('+12025550101');
    }
    expect(send.mock.calls[0][1].body.get('From')).toBe('+12025550100');
    expect(send.mock.calls[1][1].body.has('From')).toBe(false);
    expect(send.mock.calls[1][1].body.has('MessagingServiceSid')).toBe(true);
  });

  it('rejects missing credentials, provider failures and missing receipts', async () => {
    const sms = new SmsSender();
    for (const result of [
      new Response('private', { status: 403 }),
      Response.json({ sid: 'SM1', status: 'undelivered' }),
      Response.json({}),
    ]) {
      send.mockResolvedValueOnce(result);
      await expect(sms.send('+12025550101', '123456')).rejects.toThrow('SMS delivery failed');
    }
    vi.stubEnv('TWILIO_API_KEY_SECRET', '');
    await expect(sms.send('+12025550101', '123456')).rejects.toThrow('SMS delivery not configured');
    expect(send).toHaveBeenCalledTimes(3);
  });
});
