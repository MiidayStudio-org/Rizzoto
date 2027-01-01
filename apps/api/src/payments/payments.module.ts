import { Module } from '@nestjs/common';
import { OrdersModule } from '../orders/orders.module';
import { OnlinePaymentsController } from './online-payments.controller';
import { OnlinePaymentsService } from './online-payments.service';

@Module({
  imports: [OrdersModule],
  controllers: [OnlinePaymentsController],
  providers: [OnlinePaymentsService],
  exports: [OnlinePaymentsService],
})
export class PaymentsModule {}
