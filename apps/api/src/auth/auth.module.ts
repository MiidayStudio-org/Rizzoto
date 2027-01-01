/*
 * YEH FILE KYA KARTI HAI: Login se judi services ko jodne wala module.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - class AuthModule: auth ka module
 */

import { Global, Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { OtpService } from './otp.service';
import { SessionsService } from './sessions.service';
import { PasswordService } from './password.service';

@Global()
@Module({
  controllers: [AuthController],
  providers: [AuthService, OtpService, SessionsService, PasswordService],
  exports: [SessionsService, PasswordService],
})
export class AuthModule {}
