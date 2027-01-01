/*
 * YEH FILE KYA KARTI HAI: Menu aur photo ke controllers ko jodne wala module.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - class MenuModule: menu ka module
 */

import { Module } from '@nestjs/common';
import { MenuController } from './menu.controller';
import { PhotosController } from './photos.controller';
import { MenuService } from './menu.service';

@Module({
  controllers: [MenuController, PhotosController],
  providers: [MenuService],
})
export class MenuModule {}
