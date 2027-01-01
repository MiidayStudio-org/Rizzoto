/*
 * YEH FILE KYA KARTI HAI: Live updates ke API routes, jinse screens apne aap refresh hoti hain.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - class EventsController: live updates ke routes
 * - transport: batata hai ki updates stream se aayenge ya poll karke
 * - poll: outlet mein kya badla, uske nishaan deta hai
 * - checkOutlet: outlet ki ijazat jaanchta hai; database se kabhi-kabhi hi puchhta hai
 * - legacy: purane app ke liye stream ka shuruaati jawab deta hai
 * - stream: live updates ka lagataar connection deta hai
 */

import { Controller, Get, Header, ParseUUIDPipe, Query, Sse } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { AuthUser, CurrentUser } from '../auth/decorators';
import { canAccessOutlet } from '../common/access';
import { BusinessService } from '../business/business.service';
import { EventsService } from './events.service';
import { isWorker } from '../platform/worker-context';
import { outletEvents } from '../platform/outlet-events';

// outlets known to belong to their business, and until when to trust that
const seen = new Map<string, number>();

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
    await this.checkOutlet(user, outletId);
    return outletEvents(outletId);
  }

  /** Every open screen asks every few seconds, so the database is asked once in a while. */
  private async checkOutlet(user: AuthUser, outletId: string) {
    const key = `${user.tenantId}:${outletId}`;
    if (canAccessOutlet(user, outletId) && (seen.get(key) ?? 0) > Date.now()) return;
    await this.business.outletFor(user, outletId);
    if (seen.size > 5000) seen.clear();
    seen.set(key, Date.now() + 5 * 60_000);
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
