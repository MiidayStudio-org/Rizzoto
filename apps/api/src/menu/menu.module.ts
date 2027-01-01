import { Module } from '@nestjs/common';
import { MenuController } from './menu.controller';
import { PhotosController } from './photos.controller';
import { MenuService } from './menu.service';

@Module({
  controllers: [MenuController, PhotosController],
  providers: [MenuService],
})
export class MenuModule {}
