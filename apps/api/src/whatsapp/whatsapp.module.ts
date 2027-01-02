/*
 * YEH FILE KYA KARTI HAI: WhatsApp par message bhejne wali service ka module.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - class WhatsappModule: WhatsApp ka module
 */

import { Global, Module } from '@nestjs/common';
import { WhatsappController } from './whatsapp.controller';
import { WhatsappService } from './whatsapp.service';

@Global()
@Module({
  controllers: [WhatsappController],
  providers: [WhatsappService],
  exports: [WhatsappService],
})
export class WhatsappModule {}
