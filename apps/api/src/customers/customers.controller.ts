/*
 * YEH FILE KYA KARTI HAI: Customers ke API routes aur unke data ki jaanch.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - trim: text ke aage-peeche ke space hatata hai
 * - class CustomerDto: naye customer ka data
 * - class UpdateCustomerDto: customer badalne ka data
 * - class SettleDto: udhaar chukane ka data
 * - class CustomersController: customers ke routes
 * - list: customers ki list, search aur udhaar ke filter ke saath
 * - lookup: phone number se customer dhoondhta hai
 * - get: ek customer aur uske orders deta hai
 * - create: naya customer jodta hai
 * - update: customer ki details badalta hai
 * - export: customer ka saara data deta hai, jab woh maange
 * - remove: customer ka data mitata hai, jab woh kahe
 * - settle: udhaar ki payment likhta hai
 */

import {
  Body,
  Controller,
  DefaultValuePipe,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseBoolPipe,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { PartialType } from '@nestjs/mapped-types';
import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsEmail,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { PaymentMethod } from '@prisma/client';
import { AuthUser, Can, CurrentUser } from '../auth/decorators';
import { CustomersService } from './customers.service';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || undefined : value;
const PHONE = /^[6-9]\d{9}$/;

class CustomerDto {
  @Transform(trim)
  @Matches(PHONE, { message: 'Enter a 10 digit mobile number' })
  phone: string;

  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(80)
  name?: string | null;

  @Transform(trim)
  @IsOptional()
  @IsEmail()
  email?: string | null;

  @IsOptional()
  @IsDateString()
  birthday?: string | null;

  @IsOptional()
  @IsDateString()
  anniversary?: string | null;

  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toUpperCase() || undefined : value,
  )
  @IsOptional()
  @Matches(/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, { message: 'GSTIN looks wrong' })
  gstin?: string | null;

  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(200)
  address?: string | null;

  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(300)
  notes?: string | null;
}

class UpdateCustomerDto extends PartialType(CustomerDto) {}

class SettleDto {
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(10_000_000)
  amount: number;

  // paying dues with more credit would only wipe the debt
  @IsIn(Object.values(PaymentMethod).filter((m) => m !== 'CREDIT'))
  method: PaymentMethod;

  /** where the money was taken; cash is added to that outlet's open shift */
  @IsOptional()
  @IsUUID()
  outletId?: string;

  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(80)
  reference?: string;
}

@Can('order.take')
@Controller('customers')
export class CustomersController {
  constructor(private customers: CustomersService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query('search') search?: string,
    @Query('dues', new DefaultValuePipe(false), ParseBoolPipe) dues = false,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page = 1,
  ) {
    return this.customers.list(user.tenantId, { search, dues, page: Math.max(page, 1) });
  }

  @Get('lookup')
  lookup(@CurrentUser() user: AuthUser, @Query('phone') phone = '') {
    return PHONE.test(phone) ? this.customers.lookup(user.tenantId, phone) : null;
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.customers.get(user, id);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() body: CustomerDto) {
    return this.customers.create(user.tenantId, body);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateCustomerDto,
  ) {
    return this.customers.update(user.tenantId, id, body);
  }

  /** Everything kept about one person, for when they ask for it. */
  @Can('outlet.manage')
  @Get(':id/export')
  export(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.customers.export(user, id);
  }

  @Can('outlet.manage')
  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.customers.remove(user, id);
  }

  @Can('bill.settle')
  @Post(':id/settle')
  @HttpCode(200)
  settle(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SettleDto,
  ) {
    return this.customers.settleDues(user, id, body);
  }
}
