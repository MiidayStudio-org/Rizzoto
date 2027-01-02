/*
 * YEH FILE KYA KARTI HAI: Settings page ko batata hai ki WhatsApp se bill bhejna chalu kiya ja sakta
 *   hai ya nahi.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - status: batata hai ki server par gateway ki settings bhari hain ya nahi
 */

import { Controller, Get } from '@nestjs/common';
import { Can } from '../auth/decorators';
import { WhatsappService } from './whatsapp.service';

@Controller('whatsapp')
export class WhatsappController {
  constructor(private whatsapp: WhatsappService) {}

  @Can('outlet.manage')
  @Get()
  status() {
    return { ready: this.whatsapp.ready };
  }
}
