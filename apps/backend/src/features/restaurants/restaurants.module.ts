import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database.module.js';
import { BranchHours } from './branch-hours.js';
import { Inventory } from './inventory.js';
import { Restaurants } from './restaurants.js';

@Module({
  imports: [DatabaseModule],
  controllers: [BranchHours, Inventory, Restaurants],
})
export class RestaurantsModule {}
