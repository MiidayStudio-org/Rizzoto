/*
 * YEH FILE KYA KARTI HAI: Reports ke API routes.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - range: from aur to tareekh sahi hain ya nahi dekhta hai
 * - class ReportsController: reports ke routes
 * - sales: sales ki report deta hai
 * - items: kaunsi dish kitni biki, woh report deta hai
 * - tax: GST ki report deta hai
 * - gstReturn: CA ke liye GST ki file ka data deta hai
 * - checks: void, discount aur cash ke farak ki report deta hai
 */

import { BadRequestException, Controller, Get, ParseUUIDPipe, Query } from '@nestjs/common';
import { AuthUser, Can, CurrentUser } from '../auth/decorators';
import { isDay } from '../common/dates';
import { ReportsService } from './reports.service';

function range(from?: string, to?: string) {
  if (!isDay(from) || !isDay(to)) {
    throw new BadRequestException('from and to should be dates like 2026-10-01');
  }
  return { from, to };
}

@Can('reports.view')
@Controller('reports')
export class ReportsController {
  constructor(private reports: ReportsService) {}

  @Get('sales')
  sales(
    @CurrentUser() user: AuthUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('outletId', new ParseUUIDPipe({ optional: true })) outletId?: string,
  ) {
    return this.reports.sales(user, { ...range(from, to), outletId });
  }

  @Get('items')
  items(
    @CurrentUser() user: AuthUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('outletId', new ParseUUIDPipe({ optional: true })) outletId?: string,
  ) {
    return this.reports.items(user, { ...range(from, to), outletId });
  }

  @Get('tax')
  tax(
    @CurrentUser() user: AuthUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('outletId', new ParseUUIDPipe({ optional: true })) outletId?: string,
  ) {
    return this.reports.tax(user, { ...range(from, to), outletId });
  }

  @Get('gst-return')
  gstReturn(
    @CurrentUser() user: AuthUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('outletId', new ParseUUIDPipe({ optional: true })) outletId?: string,
  ) {
    return this.reports.gstReturn(user, { ...range(from, to), outletId });
  }

  @Get('checks')
  checks(
    @CurrentUser() user: AuthUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('outletId', new ParseUUIDPipe({ optional: true })) outletId?: string,
  ) {
    return this.reports.checks(user, { ...range(from, to), outletId });
  }
}
