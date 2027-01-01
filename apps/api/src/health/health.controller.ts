/*
 * YEH FILE KYA KARTI HAI: Server theek chal raha hai ya nahi, yeh batane wala route.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - class HealthController: health ka route
 * - check: database tak pahunch dekhkar "ok" ya error deta hai
 */

import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../auth/decorators';
import { PrismaService } from '../prisma/prisma.service';

@Public()
@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(private prisma: PrismaService) {}

  @Get()
  async check() {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      throw new ServiceUnavailableException('Database is not reachable');
    }
    return { status: 'ok', time: new Date().toISOString() };
  }
}
