import { Module } from '@nestjs/common';
import { OrdersModule } from '../orders/orders.module';
import { PaymentsModule } from '../payments/payments.module';
import {
  QrCodesController,
  QrGuestController,
  QrStaffController,
  TableCallsController,
} from './qr.controller';
import { QrService } from './qr.service';

@Module({
  imports: [OrdersModule, PaymentsModule],
  controllers: [QrGuestController, QrStaffController, TableCallsController, QrCodesController],
  providers: [QrService],
})
export class QrModule {}
