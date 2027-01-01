/*
 * YEH FILE KYA KARTI HAI: QR order ki service aur controllers ko jodne wala module.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - class QrModule: QR ka module
 */

import { Module } from '@nestjs/common';
import { OrdersModule } from '../orders/orders.module';
import {
  QrCodesController,
  QrGuestController,
  QrStaffController,
  TableCallsController,
} from './qr.controller';
import { QrService } from './qr.service';

@Module({
  imports: [OrdersModule],
  controllers: [QrGuestController, QrStaffController, TableCallsController, QrCodesController],
  providers: [QrService],
})
export class QrModule {}
