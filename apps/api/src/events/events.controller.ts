/*
 * YEH FILE KYA KARTI HAI: Live updates ke API routes, jinse screens apne aap refresh hoti hain.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - class EventsController: live updates ke routes
 * - transport: batata hai ki updates stream se aayenge ya poll karke
 * - poll: outlet mein kya badla, uske nishaan deta hai
 * - legacy: purane app ke liye stream ka shuruaati jawab deta hai
 * - stream: live updates ka lagataar connection deta hai
 */

import { Controller, Get, Header, ParseUUIDPipe, Query, Sse } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { AuthUser, CurrentUser } from '../auth/decorators';
import { BusinessService } from '../business/business.service';
import { EventsService } from './events.service';
import { isWorker } from '../platform/worker-context';
import { outletEvents } from '../platform/outlet-events';

@SkipThrottle()
@Controller('events')
export class EventsController {
  constructor(
    private events: EventsService,
    private business: BusinessService,
  ) {}

  @Get('transport')
  @Header('Cache-Control', 'no-store')
  transport() {
    return { transport: isWorker() ? 'poll' : 'sse', interval: 5000 };
  }

  @Get('poll')
  @Header('Cache-Control', 'no-store')
  async poll(@CurrentUser() user: AuthUser, @Query('outletId', ParseUUIDPipe) outletId: string) {
    await this.business.outletFor(user, outletId);
    return outletEvents(outletId);
  }

  // The Worker converts this authenticated response into one native SSE frame.
  // Nest's SSE adapter expects TCP socket methods absent from the HTTP bridge.
  @Get('legacy')
  @Header('Cache-Control', 'no-store')
  async legacy(@CurrentUser() user: AuthUser, @Query('outletId', ParseUUIDPipe) outletId: string) {
    await this.business.outletFor(user, outletId);
    return { type: 'ping' };
  }

  // no-transform stops proxies (and Next's gzip) from buffering the stream
  @Sse()
  @Header('Cache-Control', 'no-cache, no-transform')
  @Header('X-Accel-Buffering', 'no')
  async stream(@CurrentUser() user: AuthUser, @Query('outletId', ParseUUIDPipe) outletId: string) {
    await this.business.outletFor(user, outletId);
    return this.events.stream(user, outletId);
  }
}
