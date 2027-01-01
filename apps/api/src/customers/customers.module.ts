/*
 * YEH FILE KYA KARTI HAI: Customers ki service aur controller ko jodne wala module.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - class CustomersModule: customers ka module
 */

import { Module } from '@nestjs/common';
import { CustomersController } from './customers.controller';
import { CustomersService } from './customers.service';

@Module({
  controllers: [CustomersController],
  providers: [CustomersService],
})
export class CustomersModule {}
