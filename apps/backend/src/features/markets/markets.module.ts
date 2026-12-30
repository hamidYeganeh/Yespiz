import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database.module.js';
import { Markets } from './markets.js';

@Module({
  imports: [DatabaseModule],
  controllers: [Markets],
})
export class MarketsModule {}
