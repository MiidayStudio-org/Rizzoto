/*
 * YEH FILE KYA KARTI HAI: Activity log dekhne ka API route.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - class AuditController: audit ke routes
 * - list: kisne kya kiya, uski list deta hai (action, user aur tareekh se filter ho sakti hai)
 */

import { Controller, Get, ParseIntPipe, ParseUUIDPipe, Query } from '@nestjs/common';
import { AuthUser, Can, CurrentUser } from '../auth/decorators';
import { AuditService } from './audit.service';

@Controller('audit')
export class AuditController {
  constructor(private audit: AuditService) {}

  @Can('outlet.manage')
  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Query('action') action?: string,
    @Query('userId', new ParseUUIDPipe({ optional: true })) userId?: string,
    @Query('before') before?: string,
    @Query('limit', new ParseIntPipe({ optional: true })) limit?: number,
  ) {
    return this.audit.list(user.tenantId, {
      action,
      userId,
      before: before && !Number.isNaN(Date.parse(before)) ? before : undefined,
      limit,
    });
  }
}
