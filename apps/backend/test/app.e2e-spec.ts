import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApi } from '../src/bootstrap.js';

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await configureApi(app).init();
  });

  it('exposes liveness under the versioned API', () => {
    return request(app.getHttpServer())
      .get('/api/v1/health/live')
      .expect(200)
      .expect({ status: 'ok' });
  });

  it('does not expose unversioned endpoints', () => {
    return request(app.getHttpServer()).get('/health/live').expect(404);
  });

  it('keeps health visible and refuses writes in catalog-only mode', async () => {
    vi.stubEnv('YESPIZ_CATALOG_ONLY', '1');
    try {
      const api = request(app.getHttpServer());
      await api.get('/api/v1/health/live').expect(200);
      await api.get('/api/v1/account/auth/providers').expect({ providers: {} });
      await api.post('/api/v1/checkout/match-requests').expect(503, /CATALOG_ONLY/);
      await api.get('/api/v1/internal/dispatch').expect(503, /CATALOG_ONLY/);
      const accept = '/api/v1/admin/account/auth/invitations/accept';
      await api.post(accept).send({}).expect(503);
      vi.stubEnv('FIRST_ADMIN_EMAIL', 'owner@example.org');
      vi.stubEnv('RESEND_FROM', 'onboarding@resend.dev');
      vi.stubEnv('RESEND_API_KEY', 'fake');
      vi.stubEnv('OTP_SECRET', 'test-only-secret-for-challenge-signatures');
      await api.post(accept).send({}).expect(422);
      await api.post('/api/v1/admin/account/auth/sign-in').send({}).expect(422);
      await api.post('/api/v1/business/account/auth/sign-in').send({}).expect(503);
      await api.post('/api/v1/checkout/match-requests').expect(503, /CATALOG_ONLY/);
      await api.get('/api/v1/internal/dispatch').expect(503, /CATALOG_ONLY/);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  afterEach(async () => {
    await app.close();
  });
});
