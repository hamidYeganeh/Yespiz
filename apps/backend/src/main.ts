import { NestFactory } from '@nestjs/core';
import { configureApi } from './bootstrap.js';
import { AppModule, observeEnabled, ObserveInstrument } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    rawBody: true,
    ...(observeEnabled ? { instrument: ObserveInstrument } : {}),
  });
  configureApi(app);
  if (process.env.VERCEL) {
    await app.init();
    return app.getHttpAdapter().getInstance();
  }
  await app.listen(
    process.env.PORT ?? 7030,
    process.env.HOST ?? '0.0.0.0',
  );
}
export default await bootstrap();
