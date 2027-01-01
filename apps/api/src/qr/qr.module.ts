import { Module } from '@nestjs/common';
import { OrdersModule } from '../orders/orders.module';
import { QrCodesController, QrGuestController, QrStaffController } from './qr.controller';
import { QrService } from './qr.service';

@Module({
  imports: [OrdersModule],
  controllers: [QrGuestController, QrStaffController, QrCodesController],
  providers: [QrService],
})
export class QrModule {}
