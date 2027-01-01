/*
 * YEH FILE KYA KARTI HAI: Reports ki service aur controller ko jodne wala module.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - class ReportsModule: reports ka module
 */

import { Module } from '@nestjs/common';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';

@Module({
  controllers: [ReportsController],
  providers: [ReportsService],
})
export class ReportsModule {}
