import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database.module.js';
import { AccountBasket } from './account-basket.js';
import { ReferralRules } from './referral-rules.js';
import { Orders } from './orders.js';
import { Quotes } from './quotes.js';
import { Catalog } from './catalog.js';

@Module({
  imports: [DatabaseModule],
  controllers: [AccountBasket, ReferralRules, Orders, Quotes, Catalog],
})
export class CommerceModule {}
