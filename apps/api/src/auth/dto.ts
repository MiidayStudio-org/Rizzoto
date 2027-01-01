/*
 * YEH FILE KYA KARTI HAI: Login ke forms mein aane wale data ki jaanch.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - lowerTrim: text ke space hatakar chhote akshar karta hai
 * - upperTrim: text ke space hatakar bade akshar karta hai
 * - class RequestCodeDto: login code maangne ka data
 * - class VerifyCodeDto: email aur code ka data
 * - class StaffLoginDto: staff login ka data
 */

import { Transform } from 'class-transformer';
import { IsEmail, IsString, Matches, MaxLength, MinLength } from 'class-validator';

const lowerTrim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

const upperTrim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;

export class RequestCodeDto {
  @Transform(lowerTrim)
  @IsEmail({}, { message: 'Enter a valid email' })
  email: string;
}

export class VerifyCodeDto extends RequestCodeDto {
  @Matches(/^\d{6}$/, { message: 'Code should be 6 digits' })
  code: string;
}

export class StaffLoginDto {
  @Transform(upperTrim)
  @IsString()
  @MinLength(3)
  businessCode: string;

  @Transform(upperTrim)
  @IsString()
  @MinLength(1)
  employeeCode: string;

  @IsString()
  @MinLength(1)
  @MaxLength(100)
  password: string;
}
