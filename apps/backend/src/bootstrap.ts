import { ServiceUnavailableException, type INestApplication } from '@nestjs/common';
import type { Request, Response } from 'express';
import { map, mergeMap, of } from 'rxjs';
import { RideEvents } from './features/courier/ride-events.js';

export function configureApi(app: INestApplication) {
  app.setGlobalPrefix('api/v1');
  const origins = (
    process.env.WEB_ORIGINS ??
    (process.env.NODE_ENV === 'production'
      ? ''
      : 'http://localhost:7031,http://localhost:7032,http://localhost:7033')
  )
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  app.enableCors({ origin: origins, credentials: true });
  app.useGlobalInterceptors({
    intercept(context, next) {
      const req = context.switchToHttp().getRequest<Request>();
      const res = context.switchToHttp().getResponse<Response>();
      const cookieMode = req.get('X-Yespiz-Session') === 'cookie';
      res.setHeader('Cache-Control', 'no-store');
      if (process.env.YESPIZ_CATALOG_ONLY === '1') {
        const path = req.path.replace(/\/$/, '');
        const publicRead = ['GET', 'HEAD'].includes(req.method) &&
          /^\/api\/v1\/(health\/(live|ready)|resources\/locations\/cities|menu\/(recipes|items(\/[^/]+(\/reviews)?)?)|offers(\/[^/]+)?)$/.test(path);
        // These controllers still verify the invitation, password, OTP and admin session.
        const adminReady = Boolean(process.env.FIRST_ADMIN_EMAIL &&
          process.env.RESEND_API_KEY && process.env.RESEND_FROM &&
          (process.env.OTP_SECRET?.length ?? 0) >= 32);
        const adminSetup = adminReady && (
          (req.method === 'POST' &&
            /^\/api\/v1\/admin\/account\/auth\/(invitations\/accept|sign-in|otp|otp\/confirm|password\/reset|sign-out)$/.test(path)) ||
          (req.method === 'GET' &&
            /^\/api\/v1\/admin\/(account\/roles\/requests|resources\/(locations\/(countries|cities|zones)|menu\/items))$/.test(path)) ||
          (req.method === 'PUT' &&
            /^\/api\/v1\/admin\/resources\/menu\/items\/[^/]+\/(price|recipes|review)$/.test(path)) ||
          (req.method === 'POST' &&
            /^\/api\/v1\/admin\/resources\/menu\/versions(\/publish)?$/.test(path))
        );
        if (!publicRead && !adminSetup) {
          if (req.method === 'GET' && path === '/api/v1/account/auth/providers')
            return of({ providers: {} });
          throw new ServiceUnavailableException('CATALOG_ONLY');
        }
      }
      const response = next.handle();
      const push =
        process.env.YESPIZ_EXTERNAL_WORKER !== '1' &&
        process.env.VERCEL &&
        (process.env.YESRIDE_FCM_KEY || process.env.YESRIDE_APNS_KEY) &&
        ['POST', 'PUT', 'PATCH'].includes(req.method);
      const stream = push
        ? response.pipe(
            mergeMap(async (result) => {
              await app.get(RideEvents).drain();
              return result;
            }),
          )
        : response;
      return stream.pipe(
        map((result: unknown) => {
          if (!cookieMode || !req.path.startsWith('/api/v1/account/auth/'))
            return result;
          const options = {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'lax' as const,
            path: '/api/v1',
          };
          if (
            req.path.endsWith('/sign-out') ||
            req.path.endsWith('/sign-out-all')
          ) {
            res.clearCookie('yespiz_session', options);
          }
          if (
            result &&
            typeof result === 'object' &&
            'accessToken' in result &&
            'expiresAt' in result
          ) {
            const { accessToken, ...payload } = result;
            res.cookie('yespiz_session', accessToken, {
              ...options,
              expires: new Date(String(result.expiresAt)),
            });
            return payload;
          }
          return result;
        }),
      );
    },
  });
  app.enableShutdownHooks();
  return app;
}
