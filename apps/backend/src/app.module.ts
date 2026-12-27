import { Social } from './social.js';
import { KitchenOffers } from './kitchen-offers.js';
import { AccountBasket } from './account-basket.js';
import { OrderContacts } from './order-contacts.js';
import { Operations } from './operations.js';
import { Support, SupportGuard } from './support.js';
import { PositionCleanup } from './position-cleanup.js';
import { Notices, SoundPreferences } from './notices.js';
import { LanguagePreferences } from './language.js';
import { Invitations } from './invitations.js';
import { ReferralRules } from './referral-rules.js';
import { PaymentSettings } from './payment-settings.js';
import { StripePayments } from './stripe-payments.js';
import { Trips } from './trips.js';
import { Shifts } from './shifts.js';
import { Kitchen } from './kitchen.js';
import { Orders } from './orders.js';
import { Quotes } from './quotes.js';
import { BranchHours } from './branch-hours.js';
import { Inventory } from './inventory.js';
import { Catalog } from './catalog.js';
import { FirstAdmin } from './first-admin.js';
import { Restaurants } from './restaurants.js';
import { Fleets } from './fleets.js';
import { Markets } from './markets.js';
import { CourierController, SmsSender } from './courier.js';
import { PanelAuth } from './panel-auth.js';
import { AddressesController } from './addresses.controller.js';
import { Module } from '@nestjs/common';
import { createObserveModule } from '@nestjs/observe';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { Database } from './database.js';
import { RolesController } from './roles.controller.js';
import { CustomerAuth } from './customer-auth.js';
import { OtpMail } from './otp-mail.js';
import { ProfileController } from './profile.controller.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [
    // Distributed tracing, auto-correlated logs, request/job metrics, error
    // telemetry, alarms, and more — out of the box. Sign up at https://observe.nestjs.com,
    // then run `npx @nestjs/observe link` to write your key pair into .env.
    ObserveModule.forRoot({
      appKey: process.env.OBSERVE_APP_KEY ?? 'YOUR_APP_KEY',
      appSecret: process.env.OBSERVE_APP_SECRET ?? 'YOUR_APP_SECRET',
      serviceId: 'backend',
    }),
  ],
  controllers: [
    OrderContacts,
    Operations,
    Support,
    Notices,
    SoundPreferences,
    LanguagePreferences,
    Invitations,
    ReferralRules,
    PaymentSettings,
    StripePayments,
    Trips,
    Shifts,
    Kitchen,
    Orders,
    Quotes,
    BranchHours,
    Inventory,
    Catalog,
    FirstAdmin,
    Restaurants,
    Fleets,
    Markets,
    CourierController,
    PanelAuth,
    AppController,
    RolesController,
    CustomerAuth,
    ProfileController,
    AddressesController,
    AccountBasket,
    Social,
    KitchenOffers,
  ],
  providers: [
    SupportGuard,
    PositionCleanup,
    SmsSender,
    AppService,
    Database,
    OtpMail,
  ],
})
export class AppModule {}
