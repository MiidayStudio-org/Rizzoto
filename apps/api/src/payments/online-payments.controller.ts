import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import { AuthUser, Can, CurrentUser } from '../auth/decorators';
import { ConnectRazorpayDto } from './dto';
import { OnlinePaymentsService } from './online-payments.service';

@Controller()
export class OnlinePaymentsController {
  constructor(private payments: OnlinePaymentsService) {}

  /** The secret is never sent back. */
  @Can('outlet.manage')
  @Get('outlets/:outletId/razorpay')
  async account(@CurrentUser() user: AuthUser, @Param('outletId', ParseUUIDPipe) outletId: string) {
    return { account: await this.payments.account(user, outletId) };
  }

  @Can('outlet.manage')
  @Put('outlets/:outletId/razorpay')
  async connect(
    @CurrentUser() user: AuthUser,
    @Param('outletId', ParseUUIDPipe) outletId: string,
    @Body() body: ConnectRazorpayDto,
  ) {
    return { account: await this.payments.connect(user, outletId, body) };
  }

  @Can('outlet.manage')
  @Delete('outlets/:outletId/razorpay')
  @HttpCode(204)
  disconnect(@CurrentUser() user: AuthUser, @Param('outletId', ParseUUIDPipe) outletId: string) {
    return this.payments.disconnect(user, outletId);
  }

  @Can('order.take')
  @Post('online-payments/:id/seen')
  @HttpCode(204)
  seen(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.payments.seen(user, id);
  }

  @Can('bill.settle')
  @Post('online-payments/:id/retry')
  @HttpCode(204)
  retry(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.payments.retry(user, id);
  }

  @Can('bill.settle')
  @Post('online-payments/:id/handled')
  @HttpCode(204)
  handled(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.payments.handled(user, id);
  }
}
