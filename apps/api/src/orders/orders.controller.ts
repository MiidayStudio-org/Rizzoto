/*
 * YEH FILE KYA KARTI HAI: Orders aur POS menu ke API routes. Kaam OrdersService karti hai, yahan
 *   permission check hoti hai.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - class OrdersController: orders ke routes
 * - menu: POS ka menu deta hai
 * - setStock: dish ko "khatam" ya "available" karta hai
 * - active: chal rahe orders deta hai
 * - history: purane orders deta hai
 * - get: ek order deta hai
 * - create: naya order kholta hai
 * - update: order ki table, guest ya note badalta hai
 * - addItems: order mein dishes jodta hai
 * - updateItem: item ki quantity ya note badalta hai
 * - cancelItem: item cancel karta hai
 * - sendKot: naye items kitchen bhejta hai
 * - setDiscount: discount lagata hai
 * - removeDiscount: discount hatata hai
 * - setServiceCharge: service charge hatata ya lagata hai
 * - reprint: dobara print ka record rakhta hai
 * - split: order ke do bill banata hai
 * - merge: do orders ko jodta hai
 * - share: guest ko bhejne wale bill ka link deta hai
 * - sendOnWhatsapp: bill ka link guest ke WhatsApp par bhejna shuru karta hai
 * - whatsappStatus: batata hai ki bill ka message gaya ya nahi
 * - bill: final bill banata hai
 * - reopen: bill wapas kholta hai
 * - pay: payment leta hai
 * - chargeRoom: bill hotel ke room mein jodta hai
 * - void: order radd karta hai
 */

import {
  BadRequestException,
  Body,
  Controller,
  DefaultValuePipe,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Param,
  ParseBoolPipe,
  ParseEnumPipe,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { OrderStatus } from '@prisma/client';
import { ChargeRoomDto } from '../pms/dto';
import { AuthUser, Can, CurrentUser } from '../auth/decorators';
import { hasPermission } from '../common/permissions';
import {
  AddItemsDto,
  BillDto,
  CreateOrderDto,
  DiscountDto,
  MergeDto,
  OptionalReasonDto,
  PayDto,
  PhoneDto,
  ReasonDto,
  ServiceChargeDto,
  SplitDto,
  UpdateItemDto,
  UpdateOrderDto,
} from './dto';
import { isDay } from '../common/dates';
import { BillMessagesService } from './bill-messages.service';
import { OrdersService } from './orders.service';
import { SharedBillsService } from './shared-bills.service';
import { PosMenuService } from './pos-menu.service';

@Controller()
export class OrdersController {
  constructor(
    private orders: OrdersService,
    private posMenu: PosMenuService,
    private bills: SharedBillsService,
    private messages: BillMessagesService,
  ) {}

  @Get('pos/menu')
  menu(@CurrentUser() user: AuthUser, @Query('outletId', ParseUUIDPipe) outletId: string) {
    return this.posMenu.menu(user, outletId);
  }

  @Put('pos/menu/:menuItemId/stock')
  @HttpCode(204)
  setStock(
    @CurrentUser() user: AuthUser,
    @Param('menuItemId', ParseUUIDPipe) menuItemId: string,
    @Body('outletId', ParseUUIDPipe) outletId: string,
    @Body('outOfStock', ParseBoolPipe) outOfStock: boolean,
  ) {
    // the kitchen usually knows first when something runs out
    if (!hasPermission(user, 'menu.manage') && !hasPermission(user, 'kitchen.view')) {
      throw new ForbiddenException("You don't have access to this");
    }
    return this.posMenu.setOutOfStock(user, outletId, menuItemId, outOfStock);
  }

  @Get('orders/active')
  active(@CurrentUser() user: AuthUser, @Query('outletId', ParseUUIDPipe) outletId: string) {
    return this.orders.active(user, outletId);
  }

  @Can('reports.view')
  @Get('orders')
  history(
    @CurrentUser() user: AuthUser,
    @Query('outletId', new ParseUUIDPipe({ optional: true })) outletId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('status', new ParseEnumPipe(OrderStatus, { optional: true })) status?: OrderStatus,
    @Query('search') search?: string,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page = 1,
  ) {
    if ((from && !isDay(from)) || (to && !isDay(to)))
      throw new BadRequestException('from and to should be dates like 2026-10-01');
    return this.orders.history(user, {
      outletId,
      from: from || undefined,
      to: to || undefined,
      status,
      search,
      page: Math.max(page, 1),
    });
  }

  @Get('orders/:id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.get(user, id);
  }

  @Can('order.take')
  @Post('orders')
  create(@CurrentUser() user: AuthUser, @Body() body: CreateOrderDto) {
    return this.orders.create(user, body);
  }

  @Can('order.take')
  @Patch('orders/:id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateOrderDto,
  ) {
    return this.orders.update(user, id, body);
  }

  @Can('order.take')
  @Post('orders/:id/items')
  addItems(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: AddItemsDto,
  ) {
    return this.orders.addItems(user, id, body);
  }

  @Can('order.take')
  @Patch('orders/:id/items/:itemId')
  updateItem(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body() body: UpdateItemDto,
  ) {
    return this.orders.updateItem(user, id, itemId, body);
  }

  @Can('order.take')
  @Post('orders/:id/items/:itemId/cancel')
  @HttpCode(200)
  cancelItem(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body() body: OptionalReasonDto,
  ) {
    return this.orders.cancelItem(user, id, itemId, body.reason);
  }

  @Can('order.take')
  @Post('orders/:id/kot')
  sendKot(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.sendKot(user, id);
  }

  @Can('bill.discount')
  @Put('orders/:id/discount')
  setDiscount(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: DiscountDto,
  ) {
    return this.orders.setDiscount(user, id, body);
  }

  @Can('bill.discount')
  @Delete('orders/:id/discount')
  removeDiscount(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.removeDiscount(user, id);
  }

  @Can('bill.settle')
  @Put('orders/:id/service-charge')
  setServiceCharge(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ServiceChargeDto,
  ) {
    return this.orders.setServiceCharge(user, id, body.removed);
  }

  @Post('orders/:id/reprint')
  @HttpCode(204)
  reprint(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.logReprint(user, id);
  }

  @Can('bill.settle')
  @Post('orders/:id/split')
  split(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SplitDto,
  ) {
    return this.orders.split(user, id, body);
  }

  @Can('order.take')
  @Post('orders/:id/merge')
  @HttpCode(200)
  merge(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: MergeDto,
  ) {
    return this.orders.merge(user, id, body.fromId);
  }

  /** The link that shows this bill on the guest's phone. */
  @Can('bill.settle')
  @Get('orders/:id/share')
  share(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.bills.share(user, id);
  }

  /** Starts sending and answers at once; the GET below says how it went. */
  @Can('bill.settle')
  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @Post('orders/:id/share/whatsapp')
  @HttpCode(202)
  sendOnWhatsapp(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: PhoneDto,
  ) {
    return this.messages.send(user, id, body.phone);
  }

  @Can('bill.settle')
  @Get('orders/:id/share/whatsapp')
  whatsappStatus(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.messages.latest(user, id);
  }

  @Can('bill.settle')
  @Post('orders/:id/bill')
  @HttpCode(200)
  bill(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: BillDto,
  ) {
    return this.orders.bill(user, id, body);
  }

  @Can('bill.void')
  @Post('orders/:id/reopen')
  @HttpCode(200)
  reopen(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReasonDto,
  ) {
    return this.orders.reopen(user, id, body.reason);
  }

  @Can('bill.settle')
  @Post('orders/:id/payments')
  @HttpCode(200)
  pay(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() body: PayDto) {
    return this.orders.pay(user, id, body);
  }

  // empty orders can be dropped by the waiter, the service checks the rest
  @Can('bill.settle', 'hotel.billing')
  @Post('orders/:id/charge-room')
  @HttpCode(200)
  chargeRoom(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ChargeRoomDto,
  ) {
    return this.orders.chargeRoom(user, id, body.reservationId);
  }

  @Can('order.take')
  @Post('orders/:id/void')
  @HttpCode(200)
  void(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReasonDto,
  ) {
    return this.orders.void(user, id, body.reason);
  }
}
