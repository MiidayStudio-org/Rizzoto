/*
 * YEH FILE KYA KARTI HAI: Tables ki service aur controller ko jodne wala module.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - class TablesModule: tables ka module
 */

import { Module } from '@nestjs/common';
import { TablesController } from './tables.controller';
import { TablesService } from './tables.service';

@Module({
  controllers: [TablesController],
  providers: [TablesService],
})
export class TablesModule {}
