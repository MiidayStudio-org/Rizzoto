/*
 * YEH FILE KYA KARTI HAI: QR se guest jo bhejta hai, us data ki jaanch.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - trim: text ke aage-peeche ke space hatata hai
 * - class GuestItemDto: guest ki chuni ek dish
 * - class GuestOrderDto: guest ka poora order
 * - class GuestCallDto: waiter ya bill maangne ka data
 */

import { Transform, Type } from 'class-transformer';
import { TableCallKind } from '@prisma/client';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || undefined : value;

export class GuestItemDto {
  @IsUUID()
  menuItemId: string;

  @IsOptional()
  @IsUUID()
  variantId?: string;

  @IsInt()
  @Min(1)
  @Max(20)
  quantity: number;

  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(120)
  notes?: string;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(20)
  @IsUUID('all', { each: true })
  modifierOptionIds?: string[];
}

export class GuestOrderDto {
  @IsUUID()
  id: string;

  @IsUUID()
  guestId: string;

  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(40)
  guestName?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => GuestItemDto)
  items: GuestItemDto[];
}

export class GuestCallDto {
  @IsUUID()
  guestId: string;

  @IsEnum(TableCallKind)
  kind: TableCallKind;
}
