/*
 * YEH FILE KYA KARTI HAI: Orders ki services aur controller ko jodne wala module.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - class OrdersModule: orders ka module
 */

import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module';
import { PmsModule } from '../pms/pms.module';
import { BillMessagesService } from './bill-messages.service';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { PosMenuService } from './pos-menu.service';
import { SharedBillsController } from './shared-bills.controller';
import { SharedBillsService } from './shared-bills.service';

@Module({
  imports: [InventoryModule, PmsModule],
  controllers: [OrdersController, SharedBillsController],
  providers: [OrdersService, PosMenuService, SharedBillsService, BillMessagesService],
  exports: [OrdersService, PosMenuService],
})
export class OrdersModule {}
