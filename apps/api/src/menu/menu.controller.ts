/*
 * YEH FILE KYA KARTI HAI: Menu ke API routes: category, dish, add-on aur tax.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - class UpdateCategoryDto: category badalne ka data
 * - class MenuController: menu ke routes
 * - categories: categories ki list deta hai
 * - createCategory: category banata hai
 * - reorder: categories ka kram badalta hai
 * - updateCategory: category badalta hai
 * - removeCategory: category hatata hai
 * - items: dishes ki list deta hai
 * - createItem: nayi dish jodta hai
 * - importItems: Excel se dishes jodta hai
 * - updateItem: dish badalta hai
 * - removeItem: dish hatata hai
 * - modifierGroups: add-on groups deta hai
 * - createModifierGroup: add-on group banata hai
 * - updateModifierGroup: add-on group badalta hai
 * - removeModifierGroup: add-on group hatata hai
 * - taxGroups: GST ke groups deta hai
 */

import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseArrayPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  UseInterceptors,
} from '@nestjs/common';
import { MenuChangedInterceptor } from '../events/menu-changed.interceptor';
import { PartialType } from '@nestjs/mapped-types';
import { AuthUser, Can, CurrentUser } from '../auth/decorators';
import { CategoryDto, CreateItemDto, ImportMenuDto, ModifierGroupDto, UpdateItemDto } from './dto';
import { MenuService } from './menu.service';

class UpdateCategoryDto extends PartialType(CategoryDto) {}

@UseInterceptors(MenuChangedInterceptor)
@Controller('menu')
export class MenuController {
  constructor(private menu: MenuService) {}

  @Get('categories')
  categories(@CurrentUser() user: AuthUser) {
    return this.menu.listCategories(user.tenantId);
  }

  @Can('menu.manage')
  @Post('categories')
  createCategory(@CurrentUser() user: AuthUser, @Body() body: CategoryDto) {
    return this.menu.createCategory(user.tenantId, body);
  }

  @Can('menu.manage')
  @Put('categories/order')
  @HttpCode(204)
  reorder(
    @CurrentUser() user: AuthUser,
    @Body('ids', new ParseArrayPipe({ items: String })) ids: string[],
  ) {
    return this.menu.reorderCategories(user.tenantId, ids);
  }

  @Can('menu.manage')
  @Patch('categories/:id')
  updateCategory(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateCategoryDto,
  ) {
    return this.menu.updateCategory(user.tenantId, id, body);
  }

  @Can('menu.manage')
  @Delete('categories/:id')
  @HttpCode(204)
  removeCategory(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.menu.removeCategory(user.tenantId, id);
  }

  @Get('items')
  items(
    @CurrentUser() user: AuthUser,
    @Query('categoryId', new ParseUUIDPipe({ optional: true })) categoryId?: string,
    @Query('search') search?: string,
  ) {
    return this.menu.listItems(user.tenantId, {
      categoryId,
      search: search?.trim() || undefined,
    });
  }

  @Can('menu.manage')
  @Post('items')
  createItem(@CurrentUser() user: AuthUser, @Body() body: CreateItemDto) {
    return this.menu.createItem(user.tenantId, body);
  }

  @Can('menu.manage')
  @Post('import')
  @HttpCode(200)
  importItems(@CurrentUser() user: AuthUser, @Body() body: ImportMenuDto) {
    return this.menu.importItems(user, body.rows);
  }

  @Can('menu.manage')
  @Patch('items/:id')
  updateItem(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateItemDto,
  ) {
    return this.menu.updateItem(user, id, body);
  }

  @Can('menu.manage')
  @Delete('items/:id')
  @HttpCode(204)
  removeItem(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.menu.removeItem(user.tenantId, id);
  }

  @Get('modifier-groups')
  modifierGroups(@CurrentUser() user: AuthUser) {
    return this.menu.listModifierGroups(user.tenantId);
  }

  @Can('menu.manage')
  @Post('modifier-groups')
  createModifierGroup(@CurrentUser() user: AuthUser, @Body() body: ModifierGroupDto) {
    return this.menu.createModifierGroup(user.tenantId, body);
  }

  @Can('menu.manage')
  @Put('modifier-groups/:id')
  updateModifierGroup(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ModifierGroupDto,
  ) {
    return this.menu.updateModifierGroup(user.tenantId, id, body);
  }

  @Can('menu.manage')
  @Delete('modifier-groups/:id')
  @HttpCode(204)
  removeModifierGroup(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.menu.removeModifierGroup(user.tenantId, id);
  }

  @Get('tax-groups')
  taxGroups(@CurrentUser() user: AuthUser) {
    return this.menu.listTaxGroups(user.tenantId);
  }
}
