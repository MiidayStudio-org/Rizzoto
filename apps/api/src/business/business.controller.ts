/*
 * YEH FILE KYA KARTI HAI: Business aur outlets ki settings ke API routes.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - class BusinessController: business ke routes
 * - get: business ki details deta hai
 * - update: business ki details badalta hai
 * - outlets: user ke outlets ki list deta hai
 * - createOutlet: naya outlet banata hai
 * - updateOutlet: outlet ki details aur settings badalta hai
 */

import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseInterceptors,
} from '@nestjs/common';
import { MenuChangedInterceptor } from '../events/menu-changed.interceptor';
import { AuthUser, Can, CurrentUser } from '../auth/decorators';
import { BusinessService } from './business.service';
import { CreateOutletDto, UpdateBusinessDto, UpdateOutletDto } from './dto';

@UseInterceptors(MenuChangedInterceptor)
@Controller()
export class BusinessController {
  constructor(private business: BusinessService) {}

  @Get('business')
  get(@CurrentUser() user: AuthUser) {
    return this.business.getBusiness(user.tenantId);
  }

  @Can('outlet.manage')
  @Patch('business')
  update(@CurrentUser() user: AuthUser, @Body() body: UpdateBusinessDto) {
    return this.business.updateBusiness(user.tenantId, body);
  }

  @Get('outlets')
  outlets(@CurrentUser() user: AuthUser) {
    return this.business.listOutlets(user);
  }

  @Can('outlet.manage')
  @Post('outlets')
  createOutlet(@CurrentUser() user: AuthUser, @Body() body: CreateOutletDto) {
    return this.business.createOutlet(user.tenantId, body);
  }

  @Can('outlet.manage')
  @Patch('outlets/:id')
  updateOutlet(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateOutletDto,
  ) {
    return this.business.updateOutlet(user, id, body);
  }
}
