/*
 * YEH FILE KYA KARTI HAI: Health check aur safai ko jodne wala module.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - class HealthModule: health ka module
 */

import { Module } from '@nestjs/common';
import { CleanupService } from './cleanup.service';
import { HealthController } from './health.controller';

@Module({
  controllers: [HealthController],
  providers: [CleanupService],
})
export class HealthModule {}
