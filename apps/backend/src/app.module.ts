import { DatabaseModule } from './database.module.js';
import { ManagementModule } from './features/management/management.module.js';
import { CourierModule } from './features/courier/courier.module.js';
import { PaymentsModule } from './features/payments/payments.module.js';
import { IdentityModule } from './features/identity/identity.module.js';
import { FulfillmentModule } from './features/fulfillment/fulfillment.module.js';
import { CommerceModule } from './features/commerce/commerce.module.js';
import { SupportModule } from './features/support/support.module.js';
import { DeliveryModule } from './features/delivery/delivery.module.js';
import { RestaurantsModule } from './features/restaurants/restaurants.module.js';
import { MarketsModule } from './features/markets/markets.module.js';
import { Module } from '@nestjs/common';
import { createObserveModule } from '@nestjs/observe';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';

const { OBSERVE_APP_KEY, OBSERVE_APP_SECRET } = process.env;
export const observeEnabled = Boolean(OBSERVE_APP_KEY && OBSERVE_APP_SECRET);
export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [
    DatabaseModule,
    ManagementModule,
    CourierModule,
    PaymentsModule,
    IdentityModule,
    FulfillmentModule,
    CommerceModule,
    SupportModule,
    DeliveryModule,
    RestaurantsModule,
    MarketsModule,
    ...(OBSERVE_APP_KEY && OBSERVE_APP_SECRET
      ? [
          ObserveModule.forRoot({
            appKey: OBSERVE_APP_KEY,
            appSecret: OBSERVE_APP_SECRET,
            serviceId: 'backend',
          }),
        ]
      : []),
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
