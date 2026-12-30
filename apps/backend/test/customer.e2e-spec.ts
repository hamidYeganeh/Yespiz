import { codeHash } from '../src/features/identity/customer-auth.js';
import { inviteFirst } from '../src/features/identity/first-admin.js';
import { SmsSender } from '../src/features/delivery/courier.js';
import { PGlite } from '@electric-sql/pglite';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { resolve } from 'node:path';
import { AppModule } from '../src/app.module.js';
import { configureApi } from '../src/bootstrap.js';
import { Database } from '../src/database.js';
import { OtpMail } from '../src/features/identity/otp-mail.js';
import { migrate } from '../src/migrations.js';

it('binds challenges to the correct account, consumes grants once and invalidates sessions', async () => {
  vi.stubEnv('OTP_SECRET', 'test-only-secret-for-challenge-signatures');
  const db = new PGlite();
  let code = '';
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(SmsSender)
    .useValue({
      send: (_phone: string, value: string) => {
        code = value;
      },
    })
    .overrideProvider(OtpMail)
    .useValue({
      send: (_email: string, value: string) => {
        code = value;
      },
    })
    .overrideProvider(Database)
    .useValue({
      transaction: (fn: Parameters<typeof db.transaction>[0]) =>
        db.transaction(fn),
    })
    .compile();
  const app = configureApi(module.createNestApplication());
  try {
    await migrate(
      { query: (q, args) => db.query(q, args), script: (q) => db.exec(q) },
      resolve(import.meta.dirname, '../migrations'),
    );
    await app.init();
    const http = request(app.getHttpServer());
    const email = 'person@example.org';
    const post = (path: string) => http.post('/api/v1/account/auth/' + path);
    const issue = () => post('otp').send({ email, purpose: 'continue' });
    const { body } = await issue().expect(200);
    expect(code).toMatch(/^\d{5}$/);
    expect(body.otp).toBeUndefined();
    await issue().expect(429);
    const confirm = (otp: string) =>
      post('otp/confirm').send({ email, challengeId: body.challengeId, otp });
    await confirm(code === '00000' ? '11111' : '00000').expect(401);
    expect(
      (await db.query('SELECT attempts FROM auth_challenges')).rows[0],
    ).toEqual({ attempts: 1 });
    const { body: proof } = await confirm(code).expect(200);
    await confirm(code).expect(401);
    const form = {
      email,
      name: 'Test',
      street: 'Street 1',
      point: { lat: 48.2, lng: 16.4 },
      verificationToken: proof.verificationToken,
    };
    await post('sign-up')
      .send({ ...form, email: 'other@example.org' })
      .expect(401);
    const { body: session } = await post('sign-up').send(form).expect(200);
    await post('sign-up').send(form).expect(401);
    expect(session.passwordPending).toBe(true);
    expect(
      (await db.query('SELECT line FROM addresses WHERE selected')).rows,
    ).toEqual([{ line: 'Street 1' }]);
    const roles = () =>
      http
        .get('/api/v1/account/roles')
        .set('Authorization', 'Bearer ' + session.accessToken);
    expect((await roles().expect(200)).body.memberships[0].role).toBe(
      'CUSTOMER',
    );
    await db.exec(
      "UPDATE auth_challenges SET issued_at=now()-interval '2 minutes'",
    );
    const again = await issue().expect(200);
    const leadingZero = {
      email,
      challengeId: again.body.challengeId,
      otp: '00123',
    };
    await db.query('UPDATE auth_challenges SET code_digest=$2 WHERE id=$1', [
      leadingZero.challengeId,
      codeHash(leadingZero.challengeId, leadingZero.otp),
    ]);
    await post('otp/confirm')
      .send({ ...leadingZero, otp: 123 })
      .expect(422);
    const reentry = await post('otp/confirm').send(leadingZero).expect(200);
    expect(reentry.body.account.email).toBe(email);
    expect(reentry.body.accessToken).toBeTruthy();
    await db.exec(
      "UPDATE auth_challenges SET issued_at=now()-interval '2 minutes'",
    );
    const reset = await post('otp')
      .send({ email, purpose: 'password-reset' })
      .expect(200);
    const grant = await post('otp/confirm')
      .send({ email, otp: code, challengeId: reset.body.challengeId })
      .expect(200);
    const password = 'Example1234';
    await post('password/reset')
      .send({ verificationToken: grant.body.verificationToken, password })
      .expect(200);
    await roles().expect(401);
    await post('sign-in').send({ email, password: 'wrong' }).expect(401);
    const login = await post('sign-in').send({ email, password }).expect(200);
    const browser = request.agent(app.getHttpServer());
    const header = { 'X-Yespiz-Session': 'cookie' };
    const path = '/api/v1/account/addresses';
    const profile = '/api/v1/account/profile';
    const signed = await browser
      .post('/api/v1/account/auth/sign-in')
      .set(header)
      .send({ email, password })
      .expect(200);
    const home = await browser.get(path).set(header).expect(200);
    const deletion = '/api/v1/account/deletion';
    const deletionBody = { confirmDeletion: true };
    await request(app.getHttpServer()).post(deletion).send(deletionBody).expect(401);
    await browser.get(deletion).set(header).expect(200, { request: null });
    await browser.post(deletion).set(header).send({ ...deletionBody, userId: 'other' }).expect(422);
    await browser.post(deletion).set(header).send({ confirmDeletion: false }).expect(422);
    const receipt = await browser.post(deletion).set(header).send(deletionBody).expect(202);
    expect(receipt.body.request).toEqual({ id: expect.any(String), state: 'open' });
    await browser.post(deletion).set(header).send(deletionBody).expect(202, receipt.body);
    await browser.get(deletion).set(header).expect(200, receipt.body);
    const renewed = await browser
      .post('/api/v1/account/auth/refresh')
      .set(header)
      .expect(200);
    expect(renewed.body.accessToken).toBeUndefined();
    expect(renewed.headers['set-cookie'][0]).toContain('HttpOnly');
    await post('refresh')
      .set(header)
      .set('Cookie', signed.headers['set-cookie'][0].split(';')[0])
      .expect(401);
    await browser.get(profile).set(header).expect(200);
    expect(home.body.items[0].point).toEqual(form.point);
    const address = {
      name: 'Office',
      line: 'Street 2',
      point: form.point,
      postalCode: '1010',
      unit: '2',
    };
    await browser
      .post(path)
      .set(header)
      .send({ ...address, userId: 'other' })
      .expect(422);
    const added = await browser
      .post(path)
      .set(header)
      .send(address)
      .expect(200);
    const repeat = await browser
      .post(path)
      .set(header)
      .send({ ...address, deliveryNotes: '' })
      .expect(200);
    expect(repeat.body).toEqual(added.body);
    expect((await browser.get(path).set(header)).body.items).toHaveLength(2);
    const neighbor = await browser
      .post(path)
      .set(header)
      .send({ ...address, unit: '4' })
      .expect(200);
    expect(neighbor.body.id).not.toBe(added.body.id);
    await browser
      .delete(path + '/' + neighbor.body.id)
      .set(header)
      .expect(200);
    for (const endpoint of [
      '/api/v1/orders',
      '/api/v1/checkout/match-requests',
    ]) {
      await request(app.getHttpServer())
        .post(endpoint)
        .set('Idempotency-Key', 'guest')
        .send(
          endpoint.endsWith('orders')
            ? { quoteId: added.body.id }
            : {
                addressId: added.body.id,
                items: { '2': 1 },
                configuredItems: [],
              },
        )
        .expect(401);
    }
    const url = path + '/' + added.body.id;
    expect(
      (
        await browser
          .put(url)
          .set(header)
          .send({ ...address, unit: '3' })
          .expect(200)
      ).body.unit,
    ).toBe('3');
    expect((await browser.delete(url).set(header).expect(200)).body).toEqual(
      home.body,
    );
    await browser.delete(url).set(header).expect(404);
    expect(signed.body.accessToken).toBeUndefined();
    expect(signed.headers['set-cookie'][0]).toContain('HttpOnly');
    await browser.get(profile).expect(401);
    await browser
      .put(profile)
      .set(header)
      .send({ name: 'Edited', gender: 'unspecified', birth: '' })
      .expect(200);
    expect((await browser.get(profile).set(header).expect(200)).body.name).toBe(
      'Edited',
    );
    await browser.post('/api/v1/account/auth/sign-out').set(header).expect(200);
    await browser.get(profile).set(header).expect(401);
    const link = '/api/v1/account/phone/otp';
    const contact = { phone: '+436640000123' };
    const authorization = 'Bearer ' + login.body.accessToken;
    const referralCode = (
      await http
        .get('/api/v1/account/invitations/code')
        .set('Authorization', authorization)
        .expect(200)
    ).body.code;
    const friend = 'friend@example.org';
    const challenge = (
      await post('otp').send({ email: friend, purpose: 'continue' }).expect(200)
    ).body;
    const verified = (
      await post('otp/confirm')
        .send({ email: friend, challengeId: challenge.challengeId, otp: code })
        .expect(200)
    ).body;
    const invited = {
      ...form,
      email: friend,
      verificationToken: verified.verificationToken,
    };
    await post('sign-up')
      .send({ ...invited, invitationCode: 'BAD' })
      .expect(422);
    await post('sign-up')
      .send({ ...invited, invitationCode: referralCode.toLowerCase() })
      .expect(200);
    expect(
      (
        await db.query(
          'SELECT c.email AS friend,i.email AS inviter FROM referrals r JOIN accounts c ON c.id=r.customer JOIN accounts i ON i.id=r.inviter',
        )
      ).rows,
    ).toEqual([{ friend, inviter: email }]);
    const linkOtp = await http
      .post(link)
      .set('Authorization', authorization)
      .send(contact)
      .expect(200);
    const linkBody = {
      ...contact,
      otp: code,
      challengeId: linkOtp.body.challengeId,
    };
    await http
      .post('/api/v1/courier/auth/otp/confirm')
      .send(linkBody)
      .expect(401);
    await http
      .post(link + '/confirm')
      .set('Authorization', authorization)
      .send(linkBody)
      .expect(200);
    expect(
      (await http.get(profile).set('Authorization', authorization).expect(200))
        .body.phone,
    ).toBe(contact.phone);
    const panel = (name: string, action: string) =>
      http.post('/api/v1/' + name + '/account/auth/' + action);
    await panel('admin', 'sign-in').send({ email, password }).expect(401);
    let token = '';
    const invite = () =>
      inviteFirst(
        app.get(Database),
        email,
        'https://panel.example.org',
        async (_to, url) => {
          token = new URLSearchParams(new URL(url).hash.slice(1)).get(
            'invite',
          )!;
        },
      );
    await invite();
    const accept = () =>
      http.post('/api/v1/admin/account/auth/invitations/accept');
    const invitation = { email, name: 'Test', password, token };
    await accept()
      .send({ ...invitation, email: 'other@example.org' })
      .expect(401);
    await accept().send(invitation).expect(200);
    await accept().send(invitation).expect(409);
    await expect(invite()).rejects.toThrow();
    await panel('admin', 'otp').send({ email, purpose: 'sign-in' }).expect(401);
    for (const name of ['admin', 'business']) {
      await db.exec(
        "UPDATE auth_challenges SET issued_at=now()-interval '2 minutes'",
      );
      const start = await panel(name, 'sign-in')
        .send({ email, password })
        .expect(200);
      expect(start.body.token).toBeUndefined();
      expect(code).toMatch(/^\d{6}$/);
      const data = { challengeId: start.body.challengeId, otp: code };
      await panel(name === 'admin' ? 'business' : 'admin', 'otp/confirm')
        .send(data)
        .expect(401);
      const confirmed = await panel(name, 'otp/confirm').send(data).expect(200);
      expect(confirmed.body.user.authority).toEqual([
        name === 'admin' ? 'ADMIN' : 'CUSTOMER',
      ]);
      await panel(name, 'otp/confirm').send(data).expect(401);
      if (name === 'admin') {
        const courier = (action: string) =>
          http.post('/api/v1/courier/auth/' + action);
        const phone = '+436641234567';
        const unverified = await db.query<{ id: string }>(
          "INSERT INTO accounts(name,email,email_verified_at,phone) VALUES('Other','other-login@example.org',now(),$1) RETURNING id",
          [phone],
        );
        await db.query(
          "INSERT INTO memberships(user_id,role,scope_type) VALUES($1,'RIDER','account')",
          [unverified.rows[0].id],
        );
        const issue = await courier('otp').send({ phone }).expect(200);
        const sms = { phone, challengeId: issue.body.challengeId, otp: code };
        await courier('otp/confirm')
          .send({ ...sms, phone: '+436641234568' })
          .expect(401);
        const verification = await courier('otp/confirm').send(sms).expect(200);
        const credentials = {
          phone,
          verificationToken: verification.body.verificationToken,
        };
        const rider = await courier('sign-in').send(credentials).expect(200);
        expect(rider.body.state).toBe('APPLY');
        expect(rider.body.accountId).not.toBe(unverified.rows[0].id);
        await courier('sign-in').send(credentials).expect(401);
        const headers = {
          Authorization: 'Bearer ' + rider.body.token,
          'Idempotency-Key': 'rider-1',
        };
        await courier('sign-up')
          .set(headers)
          .send({ name: 'Sam', vehicleType: 'unlisted' })
          .expect(422);
        const application = await courier('sign-up')
          .set(headers)
          .send({ name: 'Sam', vehicleType: 'bicycle' })
          .expect(200);
        await http.get('/api/v1/courier/trips').set(headers).expect(403);
        await http.get('/api/v1/courier/invitations').set(headers).expect(403);
        const url =
          '/api/v1/admin/resources/couriers/applications/' +
          application.body.id +
          '/approve';
        await http
          .post(url)
          .set(headers)
          .send({ expectedVersion: 1 })
          .expect(403);
        await http
          .post(url)
          .set({ ...headers, Authorization: 'Bearer ' + confirmed.body.token })
          .send({ expectedVersion: 1 })
          .expect(200);
        expect(
          (
            await http
              .get('/api/v1/courier/account/application')
              .set(headers)
              .expect(200)
          ).body.status,
        ).toBe('APPROVED');
        expect(
          (await http.get('/api/v1/courier/trips').set(headers).expect(200))
            .body,
        ).toEqual([]);
        expect(
          (
            await http
              .get('/api/v1/courier/invitations')
              .set(headers)
              .expect(200)
          ).body,
        ).toEqual([]);

        // Reuse the customer's verified mobile, then grant the pending application directly.
        await db.query(
          "UPDATE auth_challenges SET issued_at=now()-interval '2 minutes' WHERE target=$1",
          [contact.phone],
        );
        const challenge = await courier('otp').send(contact).expect(200);
        const proof = await courier('otp/confirm')
          .send({
            ...contact,
            challengeId: challenge.body.challengeId,
            otp: code,
          })
          .expect(200);
        const linked = await courier('sign-in')
          .send({ ...contact, verificationToken: proof.body.verificationToken })
          .expect(200);
        const subject = linked.body.accountId;
        expect(
          (await db.query('SELECT id FROM accounts WHERE email=$1', [email]))
            .rows,
        ).toEqual([{ id: subject }]);
        const auth = 'Bearer ' + linked.body.token;
        const form = {
          name: 'Verified rider',
          vehicleType: 'ebike',
          model: 'Model X',
        };
        await courier('sign-up')
          .set({ ...headers, Authorization: auth })
          .send(form)
          .expect(200);
        const assign = () =>
          http
            .post('/api/v1/admin/account/users/' + subject + '/roles')
            .set({
              Authorization: 'Bearer ' + confirmed.body.token,
              'Idempotency-Key': 'grant-verified',
            })
            .send({ role: 'RIDER', reason: 'Verified in person' })
            .expect(200);
        await assign();
        await assign();
        expect(
          (
            await http
              .get('/api/v1/courier/profile')
              .set('Authorization', auth)
              .expect(200)
          ).body,
        ).toMatchObject({ ...form, complete: true });
        expect(
          (
            await db.query(
              "SELECT reason FROM access_history WHERE subject_id=$1 AND role='RIDER' AND action='GRANT'",
              [subject],
            )
          ).rows,
        ).toEqual([{ reason: 'Verified in person' }]);
        expect(
          (
            await http
              .get('/api/v1/courier/trips')
              .set('Authorization', auth)
              .expect(200)
          ).body,
        ).toEqual([]);
      }
      await panel(name, 'sign-out')
        .set('Authorization', 'Bearer ' + confirmed.body.token)
        .expect(200);
    }
    const auth = 'Bearer ' + login.body.accessToken;
    await post('sign-out').set('Authorization', auth).expect(200);
    await http
      .get('/api/v1/account/roles')
      .set('Authorization', auth)
      .expect(401);
  } finally {
    vi.unstubAllEnvs();
    await app.close();
    await db.close();
  }
}, 30000);
