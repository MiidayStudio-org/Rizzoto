/*
 * YEH FILE KYA KARTI HAI: Live updates ki service ko jodne wala module.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - class EventsModule: events ka module
 */

import { Global, Module } from '@nestjs/common';
import { EventsController } from './events.controller';
import { EventsService } from './events.service';

@Global()
@Module({
  controllers: [EventsController],
  providers: [EventsService],
  exports: [EventsService],
})
export class EventsModule {}
