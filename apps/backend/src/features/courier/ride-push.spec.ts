import { EventEmitter } from 'node:events';
import { generateKeyPairSync } from 'node:crypto';
import { connect } from 'node:http2';
import { sendPush } from './ride-push.js';

vi.mock('node:http2', () => ({ connect: vi.fn() }));

describe('courier push transport with local test keys', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it('sends a generic offer to FCM and refreshes expired credentials', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(Response.json({ access_token: 'first' }))
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ access_token: 'second' }))
      .mockResolvedValueOnce(Response.json({ name: 'test' }));
    vi.stubGlobal('fetch', fetcher);
    const key = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
    vi.stubEnv('YESRIDE_FCM_KEY', key.export({ type: 'pkcs8', format: 'pem' }).toString());
    vi.stubEnv('YESRIDE_FCM_EMAIL', 'test@example.org');
    vi.stubEnv('YESRIDE_FCM_PROJECT', 'local-test');
    await expect(sendPush('android', 'device', true)).rejects.toThrow('Push delivery failed');
    await sendPush('android', 'device', true);
    expect(fetcher).toHaveBeenCalledTimes(4);
    const [url, options] = fetcher.mock.calls[3];
    expect(url).toBe('https://fcm.googleapis.com/v1/projects/local-test/messages:send');
    expect(options.headers.Authorization).toBe('Bearer second');
    expect(JSON.parse(options.body).message).toMatchObject({
      token: 'device', data: { target: 'Home' }, android: { ttl: '60s' },
    });
  });

  it('selects the configured iOS topic, inbox and sandbox without network calls', async () => {
    const key = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey;
    vi.stubEnv('YESRIDE_APNS_KEY', key.export({ type: 'pkcs8', format: 'pem' }).toString());
    vi.stubEnv('YESRIDE_APNS_TEAM', 'EXAMPLE');
    vi.stubEnv('YESRIDE_APNS_KEY_ID', 'TEST');
    vi.stubEnv('YESRIDE_APNS_SANDBOX', '1');
    vi.stubEnv('YESRIDE_IOS_BUNDLE_ID', 'org.example.ride');
    const stream = Object.assign(new EventEmitter(), {
      resume: vi.fn(),
      end: vi.fn((_body: string) => stream.emit('response', { ':status': 200 })),
    });
    const request = vi.fn(() => stream);
    const session = Object.assign(new EventEmitter(), { request, close: vi.fn(), setTimeout: vi.fn() });
    vi.mocked(connect).mockReturnValue(session as unknown as ReturnType<typeof connect>);
    await sendPush('ios', 'sample', false);
    expect(connect).toHaveBeenCalledWith('https://api.sandbox.push.apple.com');
    expect(request).toHaveBeenCalledWith(expect.objectContaining({
      ':path': '/3/device/sample', 'apns-topic': 'org.example.ride',
    }));
    expect(JSON.parse(stream.end.mock.calls[0][0]).target).toBe('Alerts');
    expect(session.close).toHaveBeenCalledOnce();
  });
});
