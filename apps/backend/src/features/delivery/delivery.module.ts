import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database.module.js';
import { PositionCleanup } from './position-cleanup.js';
import { Trips } from './trips.js';
import { Shifts } from './shifts.js';
import { Fleets } from './fleets.js';
import { CourierController, SmsSender } from './courier.js';

@Module({
  imports: [DatabaseModule],
  controllers: [Trips, Shifts, Fleets, CourierController],
  providers: [PositionCleanup, SmsSender],
  exports: [PositionCleanup],
})
export class DeliveryModule {}
