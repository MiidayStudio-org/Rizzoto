/*
 * YEH FILE KYA KARTI HAI: Orders ki services aur controller ko jodne wala module.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - class OrdersModule: orders ka module
 */

import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module';
import { PmsModule } from '../pms/pms.module';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { PosMenuService } from './pos-menu.service';

@Module({
  imports: [InventoryModule, PmsModule],
  controllers: [OrdersController],
  providers: [OrdersService, PosMenuService],
  exports: [OrdersService, PosMenuService],
})
export class OrdersModule {}
