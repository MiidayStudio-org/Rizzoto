/*
 * YEH FILE KYA KARTI HAI: Email bhejne wali service ka module.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - class MailModule: mail ka module
 */

import { Global, Module } from '@nestjs/common';
import { MailService } from './mail.service';

@Global()
@Module({
  providers: [MailService],
  exports: [MailService],
})
export class MailModule {}
