import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database.module.js';
import { Finance } from './finance.js';
import { PaymentSettings } from './payment-settings.js';
import { StripePayments } from './stripe-payments.js';

@Module({
  imports: [DatabaseModule],
  controllers: [Finance, PaymentSettings, StripePayments],
})
export class PaymentsModule {}
