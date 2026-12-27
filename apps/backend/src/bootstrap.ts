import type { INestApplication } from '@nestjs/common';
import type { Request, Response } from 'express';
import { map } from 'rxjs';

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
      return next.handle().pipe(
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
