import { NestFactory } from '@nestjs/core';
import { configureApi } from './bootstrap.js';
import { AppModule, ObserveInstrument } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    rawBody: true,
    instrument: ObserveInstrument,
  });
  await configureApi(app).listen(
    process.env.PORT ?? 7030,
    process.env.HOST ?? '0.0.0.0',
  );
}
await bootstrap();
