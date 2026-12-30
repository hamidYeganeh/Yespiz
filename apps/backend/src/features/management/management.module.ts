import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database.module.js';
import { Cases } from './cases.js';
import { DeletionRequests } from './deletion.js';
import { Insights } from './insights.js';
import { Experience } from './experience.js';

@Module({
  imports: [DatabaseModule],
  controllers: [Cases, Insights, Experience, DeletionRequests],
})
export class ManagementModule {}
