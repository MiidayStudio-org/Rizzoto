/*
 * YEH FILE KYA KARTI HAI: Kitchen ki service aur controller ko jodne wala module.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - class KitchenModule: kitchen ka module
 */

import { Module } from '@nestjs/common';
import { KitchenController } from './kitchen.controller';
import { KitchenService } from './kitchen.service';

@Module({
  controllers: [KitchenController],
  providers: [KitchenService],
})
export class KitchenModule {}
