import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database.module.js';
import { RideOperations } from './ride-operations.js';
import { RideEvents } from './ride-events.js';
import { RideDesk } from './ride-desk.js';

@Module({
  imports: [DatabaseModule],
  controllers: [RideOperations, RideEvents, RideDesk],
})
export class CourierModule {}
