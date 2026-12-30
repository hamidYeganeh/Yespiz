import { SignJWT, importPKCS8 } from 'jose';
import { connect, type ClientHttp2Session } from 'node:http2';

let authorization: Promise<string> | undefined;
let refreshAt = 0;
async function google() {
  const email = process.env.YESRIDE_FCM_EMAIL!;
  const key = await importPKCS8(
    process.env.YESRIDE_FCM_KEY!.replaceAll('\\n', '\n'),
    'RS256',
  );
  const url = 'https://oauth2.googleapis.com/token';
  const assertion = await new SignJWT({
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
  })
    .setProtectedHeader({ alg: 'RS256' })
    .setIssuer(email)
    .setAudience(url)
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(key);
  const response = await fetch(url, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(6000),
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!response.ok) throw Error('FCM authorization failed');
  const data = (await response.json()) as { access_token: string };
  return data.access_token;
}
function apple(
  session: ClientHttp2Session,
  token: string,
  jwt: string,
  body: string,
  offer: boolean,
) {
  return new Promise<void>((resolve, reject) => {
    const fail = () => reject(Error('APNs delivery failed'));
    session.on('error', fail);
    session.setTimeout(6500, () => {
      session.destroy();
      fail();
    });
    const req = session.request({
      ':method': 'POST',
      ':path': '/3/device/' + token,
      authorization: 'bearer ' + jwt,
      'apns-topic': process.env.YESRIDE_IOS_BUNDLE_ID || 'com.yespiz.yesride',
      'apns-push-type': 'alert',
      'apns-expiration': '0',
    });
    req.on('error', fail);
    req.on('response', (headers) => {
      if (headers[':status'] === 200) resolve();
      else fail();
    });
    req.resume();
    req.end(
      JSON.stringify({
        aps: { alert: { title: 'YesRide', body }, sound: 'default' },
        target: offer ? 'Home' : 'Alerts',
      }),
    );
  });
}
export async function sendPush(
  platform: string,
  token: string,
  offer: boolean,
) {
  const body = offer
    ? 'New activity at your branch. Check available deliveries.'
    : 'You have a new update in Alerts.';
  if (platform === 'ios') {
    if (!process.env.YESRIDE_APNS_KEY) return;
    const key = await importPKCS8(
      process.env.YESRIDE_APNS_KEY.replaceAll('\\n', '\n'),
      'ES256',
    );
    const jwt = await new SignJWT({})
      .setProtectedHeader({
        alg: 'ES256',
        kid: process.env.YESRIDE_APNS_KEY_ID,
      })
      .setIssuer(process.env.YESRIDE_APNS_TEAM!)
      .setIssuedAt()
      .sign(key);
    const session = connect(
      process.env.YESRIDE_APNS_SANDBOX === '1'
        ? 'https://api.sandbox.push.apple.com'
        : 'https://api.push.apple.com',
    );
    try {
      await apple(session, token, jwt, body, offer);
    } finally {
      session.close();
    }
    return;
  }
  if (!process.env.YESRIDE_FCM_KEY) return;
  if (!authorization || Date.now() > refreshAt) {
    refreshAt = Date.now() + 3000000;
    authorization = google().catch((e) => {
      authorization = undefined;
      throw e;
    });
  }
  const auth = await authorization;
  const url =
    'https://fcm.googleapis.com/v1/projects/' +
    encodeURIComponent(process.env.YESRIDE_FCM_PROJECT!) +
    '/messages:send';
  const res = await fetch(url, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(6000),
    headers: {
      Authorization: 'Bearer ' + auth,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      message: {
        token,
        notification: { title: 'YesRide', body },
        data: { target: offer ? 'Home' : 'Alerts' },
        android: { ttl: '60s', priority: 'high' },
      },
    }),
  });
  if (res.status === 401) authorization = undefined;
  if (!res.ok) throw Error('Push delivery failed');
}
