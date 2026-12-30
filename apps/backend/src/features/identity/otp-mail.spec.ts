import { OtpMail } from './otp-mail.js';
describe('Resend delivery', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  it('restricts onboarding mail to the configured administrator', async () => {
    vi.stubEnv('RESEND_API_KEY', 'fake');
    vi.stubEnv('RESEND_FROM', 'onboarding@resend.dev');
    vi.stubEnv('FIRST_ADMIN_EMAIL', 'owner@example.org');
    const send = vi.fn().mockImplementation(async () => Response.json({ id: 'mock' }));
    vi.stubGlobal('fetch', send);
    const mail = new OtpMail();
    await expect(mail.send('other@example.org', '123456')).rejects.toThrow('restricted');
    await mail.invite('owner@example.org', 'https://example.org/admin/invite');
    vi.stubEnv('YESPIZ_CATALOG_ONLY', '1');
    vi.stubEnv('RESEND_FROM', 'sender@example.org');
    await expect(mail.invite('other@example.org', 'https://example.org')).rejects.toThrow('restricted');
    vi.stubEnv('FIRST_ADMIN_EMAIL', '');
    await expect(mail.send('owner@example.org', '123456')).rejects.toThrow('restricted');
    expect(send).toHaveBeenCalledTimes(1);
  });
  it('uses the server key for OTP and invitations', async () => {
    vi.stubEnv('RESEND_API_KEY', 'fake');
    vi.stubEnv('RESEND_FROM', 'sender@example.org');
    const send = vi
      .fn()
      .mockImplementation(async () => Response.json({ id: 'local' }));
    vi.stubGlobal('fetch', send);
    const mail = new OtpMail();
    await mail.send('test@example.org', '12345');
    await mail.invite(
      'test@example.org',
      'https://example.org/admin/invite#invite=fake',
    );
    expect(send).toHaveBeenCalledTimes(2);
    for (const [url, opts] of send.mock.calls) {
      expect(url).toBe('https://api.resend.com/emails');
      expect(opts.headers.Authorization).toBe('Bearer fake');
      expect(JSON.parse(opts.body)).toMatchObject({
        from: 'sender@example.org',
        to: ['test@example.org'],
      });
    }
    expect(send.mock.calls[0][1].body).toContain('12345');
    expect(send.mock.calls[1][1].body).toContain('#invite=fake');
    send.mockResolvedValueOnce(new Response('private', { status: 403 }));
    await expect(mail.send('test@example.org', '12345')).rejects.toThrow(
      'Email delivery failed',
    );
  });
});
