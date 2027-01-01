/*
 * YEH FILE KYA KARTI HAI: Business ki service aur controller ko jodne wala module.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - class BusinessModule: business ka module
 */

import { Global, Module } from '@nestjs/common';
import { BusinessController } from './business.controller';
import { BusinessService } from './business.service';

@Global()
@Module({
  controllers: [BusinessController],
  providers: [BusinessService],
  exports: [BusinessService],
})
export class BusinessModule {}
