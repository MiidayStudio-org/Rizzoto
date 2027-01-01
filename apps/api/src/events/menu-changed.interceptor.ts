/*
 * YEH FILE KYA KARTI HAI: Menu, daam, table ya outlet badle to khule POS ko naya menu lene ko kehta
 *   hai.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - class MenuChangedInterceptor: menu badalne ki khabar dene wala interceptor
 * - intercept: badlav safal hone ke baad outlets ko "menu" event bhejta hai
 */

import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { mergeMap } from 'rxjs';
import type { AuthUser } from '../auth/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { EventsService } from './events.service';

/**
 * Tells every open POS to reload after a change to dishes, prices, tables or
 * outlet settings. Without it tills go on selling from the old menu for a while.
 */
@Injectable()
export class MenuChangedInterceptor implements NestInterceptor {
  constructor(
    private prisma: PrismaService,
    private events: EventsService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler) {
    const req = context.switchToHttp().getRequest<{ method: string; user?: AuthUser }>();
    const user = req.user;
    if (req.method === 'GET' || !user) return next.handle();
    return next.handle().pipe(
      mergeMap(async (result) => {
        const outlets = await this.prisma.outlet.findMany({
          where: { tenantId: user.tenantId, deletedAt: null },
          select: { id: true },
        });
        for (const { id } of outlets) this.events.emit({ outletId: id, type: 'menu' });
        return result;
      }),
    );
  }
}
