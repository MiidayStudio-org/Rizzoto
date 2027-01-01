/*
 * YEH FILE KYA KARTI HAI: Dish ki photo save karne, hatane aur dikhane ke API routes.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - class PhotoDto: photo ka data
 * - pictureType: file ko dekhkar batata hai ki woh sach mein JPG, PNG ya WebP hai
 * - class PhotosController: photo ke routes
 * - save: dish ki nayi photo save karta hai
 * - remove: dish ki photo hatata hai
 * - photo: photo dikhata hai; guest menu ke liye sabko khula hai
 * - findItem: dekhta hai ki dish isi business ki hai
 */

import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Put,
  Res,
  UseInterceptors,
} from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { IsBase64, MaxLength } from 'class-validator';
import type { Response } from 'express';
import { AuthUser, Can, CurrentUser, Public } from '../auth/decorators';
import { MenuChangedInterceptor } from '../events/menu-changed.interceptor';
import { PrismaService } from '../prisma/prisma.service';

/** The browser shrinks photos first, so a normal one is far below this. */
const MAX_BYTES = 120_000;

class PhotoDto {
  @IsBase64()
  @MaxLength(Math.ceil(MAX_BYTES / 3) * 4, { message: 'This photo is too large' })
  data: string;
}

/** Only real pictures: the type comes from the file itself, never from the sender. */
function pictureType(data: Buffer) {
  if (data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP')
    return 'image/webp';
  return null;
}

@Controller()
export class PhotosController {
  constructor(private prisma: PrismaService) {}

  @Can('menu.manage')
  @UseInterceptors(MenuChangedInterceptor)
  @Put('menu/items/:id/photo')
  async save(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: PhotoDto,
  ) {
    const data = Buffer.from(body.data, 'base64');
    const type = pictureType(data);
    if (!type) throw new BadRequestException('Please choose a JPG, PNG or WebP photo');
    await this.findItem(user, id);
    return this.prisma.$transaction(async (tx) => {
      await tx.menuPhoto.deleteMany({ where: { menuItemId: id } });
      const photo = await tx.menuPhoto.create({
        data: { tenantId: user.tenantId, menuItemId: id, type, data },
        select: { id: true },
      });
      const imageUrl = `/api/photos/${photo.id}`;
      await tx.menuItem.update({ where: { id }, data: { imageUrl } });
      return { imageUrl };
    });
  }

  @Can('menu.manage')
  @UseInterceptors(MenuChangedInterceptor)
  @Delete('menu/items/:id/photo')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.findItem(user, id);
    await this.prisma.$transaction([
      this.prisma.menuPhoto.deleteMany({ where: { menuItemId: id } }),
      this.prisma.menuItem.update({ where: { id }, data: { imageUrl: null } }),
    ]);
  }

  /** On the guest's menu, so open to all. A changed photo has a new address. */
  @Public()
  @SkipThrottle()
  @Get('photos/:id')
  async photo(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const photo = await this.prisma.menuPhoto.findUnique({ where: { id } });
    if (!photo) throw new NotFoundException('Photo not found');
    res
      .set('Cache-Control', 'public, max-age=31536000, immutable')
      .type(photo.type)
      .send(Buffer.from(photo.data));
  }

  private async findItem(user: AuthUser, id: string) {
    const item = await this.prisma.menuItem.findFirst({
      where: { id, tenantId: user.tenantId, deletedAt: null },
      select: { id: true },
    });
    if (!item) throw new NotFoundException('Item not found');
  }
}
