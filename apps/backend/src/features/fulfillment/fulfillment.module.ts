import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database.module.js';
import { KitchenOffers } from './kitchen-offers.js';
import { OrderContacts } from './order-contacts.js';
import { Operations } from './operations.js';
import { Kitchen } from './kitchen.js';
import { IdentityModule } from '../identity/identity.module.js';
import { DeliveryModule } from '../delivery/delivery.module.js';

@Module({
  imports: [DatabaseModule, IdentityModule, DeliveryModule],
  controllers: [KitchenOffers, OrderContacts, Operations, Kitchen],
})
export class FulfillmentModule {}
