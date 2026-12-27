import { SmsSender } from './courier.js';
it('sends an OTP through Twilio and reports rejected delivery without exposing the response', async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ sid: 'SM-test', status: 'queued' }))
    .mockResolvedValueOnce(new Response('provider detail', { status: 400 }));
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('TWILIO_ACCOUNT_SID', 'AC' + 'a'.repeat(32));
  vi.stubEnv('TWILIO_API_KEY_SID', 'key');
  vi.stubEnv('TWILIO_API_KEY_SECRET', 'secret');
  vi.stubEnv('TWILIO_MESSAGING_SERVICE_SID', 'MG-test');
  try {
    const sms = new SmsSender();
    await sms.send('+436640000123', '123456');
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe(
      'https://api.twilio.com/2010-04-01/Accounts/AC' +
        'a'.repeat(32) +
        '/Messages.json',
    );
    expect(options.body.get('To')).toBe('+436640000123');
    expect(options.body.get('MessagingServiceSid')).toBe('MG-test');
    expect(options.body.get('Body')).toContain('123456');
    await expect(sms.send('+436640000123', '123456')).rejects.toThrow(
      'SMS delivery failed',
    );
  } finally {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  }
});
