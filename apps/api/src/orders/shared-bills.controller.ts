/*
 * YEH FILE KYA KARTI HAI: Guest ke phone par bill dikhane wala route. Login nahi chahiye, sirf link.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - class SharedBillsController: bill ke link ka route
 * - open: link ka bill deta hai
 */

import { Controller, Get, Header, Param } from '@nestjs/common';
import { Public } from '../auth/decorators';
import { SharedBillsService } from './shared-bills.service';

@Public()
@Controller('bill-links')
export class SharedBillsController {
  constructor(private bills: SharedBillsService) {}

  @Get(':code')
  @Header('Cache-Control', 'no-store')
  open(@Param('code') code: string) {
    return this.bills.open(code);
  }
}
