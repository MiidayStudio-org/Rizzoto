/*
 * YEH FILE KYA KARTI HAI: QR order ke API routes: guest ke liye (bina login) aur staff ke liye
 *   (login ke saath).
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - class QrGuestController: guest ke routes
 * - menu: table ke QR code se menu deta hai
 * - order: guest ka order leta hai
 * - status: guest ke orders ka haal deta hai
 * - visit: guest ka bill aur call ka haal deta hai
 * - call: waiter bulata hai ya bill maangta hai
 * - class TableCallsController: waiter call ke routes
 * - done: staff batata hai ki call dekh li
 * - class QrStaffController: QR orders ke staff wale routes
 * - waiting: jawab ka intezaar kar rahe orders aur calls deta hai
 * - accept: guest ka order maanta hai
 * - reject: guest ka order mana karta hai
 * - class QrCodesController: QR code ke routes
 * - codes: saari tables ke QR code deta hai; jo nahi hain unhe banata hai
 * - replace: table ka purana QR band karke naya banata hai
 */

import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseArrayPipe,
  ParseUUIDPipe,
  Post,
  Query,
  UseInterceptors,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuthUser, Can, CurrentUser, Public } from '../auth/decorators';
import { MenuChangedInterceptor } from '../events/menu-changed.interceptor';
import { ReasonDto } from '../orders/dto';
import { GuestCallDto, GuestOrderDto } from './dto';
import { QrService } from './qr.service';

/**
 * Open to anyone holding a table's code. Everyone on the restaurant's Wi-Fi
 * shares one address, so the limits per address are roomy; the limits per table
 * and per phone are in the service.
 */
@Public()
@Controller('qr')
export class QrGuestController {
  constructor(private qr: QrService) {}

  @Get(':token')
  @Header('Cache-Control', 'no-store')
  menu(@Param('token') token: string) {
    return this.qr.menu(token);
  }

  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post(':token/orders')
  order(@Param('token') token: string, @Body() body: GuestOrderDto) {
    return this.qr.order(token, body);
  }

  @Get(':token/orders')
  @Header('Cache-Control', 'no-store')
  status(
    @Param('token') token: string,
    @Query('ids', new ParseArrayPipe({ items: String, separator: ',' })) ids: string[],
  ) {
    return this.qr.status(token, ids);
  }

  @Get(':token/visit')
  @Header('Cache-Control', 'no-store')
  visit(@Param('token') token: string, @Query('guestId', ParseUUIDPipe) guestId: string) {
    return this.qr.visit(token, guestId);
  }

  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post(':token/calls')
  @HttpCode(200)
  call(@Param('token') token: string, @Body() body: GuestCallDto) {
    return this.qr.call(token, body);
  }
}

@Controller('table-calls')
export class TableCallsController {
  constructor(private qr: QrService) {}

  @Can('order.take')
  @Post(':id/done')
  @HttpCode(204)
  done(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.qr.answerCall(user, id);
  }
}

@Controller('qr-orders')
export class QrStaffController {
  constructor(private qr: QrService) {}

  @Can('order.take')
  @Get()
  waiting(@CurrentUser() user: AuthUser, @Query('outletId', ParseUUIDPipe) outletId: string) {
    return this.qr.waiting(user, outletId);
  }

  @Can('order.take')
  @Post(':id/accept')
  @HttpCode(200)
  accept(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.qr.accept(user, id);
  }

  @Can('order.take')
  @Post(':id/reject')
  @HttpCode(204)
  reject(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReasonDto,
  ) {
    return this.qr.reject(user, id, body.reason);
  }
}

@UseInterceptors(MenuChangedInterceptor)
@Controller()
export class QrCodesController {
  constructor(private qr: QrService) {}

  /** Makes the codes that are missing and returns all of them for printing. */
  @Can('tables.manage')
  @Post('outlets/:outletId/qr-codes')
  @HttpCode(200)
  codes(@CurrentUser() user: AuthUser, @Param('outletId', ParseUUIDPipe) outletId: string) {
    return this.qr.codes(user, outletId);
  }

  @Can('tables.manage')
  @Post('tables/:id/qr-code/replace')
  @HttpCode(200)
  replace(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.qr.replaceCode(user, id);
  }
}
