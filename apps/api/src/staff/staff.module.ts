/*
 * YEH FILE KYA KARTI HAI: Staff ki service aur controller ko jodne wala module.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - class StaffModule: staff ka module
 */

import { Module } from '@nestjs/common';
import { StaffController } from './staff.controller';
import { StaffService } from './staff.service';

@Module({
  controllers: [StaffController],
  providers: [StaffService],
})
export class StaffModule {}
