/*
 * YEH FILE KYA KARTI HAI: Database service ko poori API ke liye uplabdh karta hai; Cloudflare par
 *   alag wala deta hai.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - class PrismaModule: database ka module
 */

import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { isWorker, workerDatabase } from '../platform/worker-context';

@Global()
@Module({
  providers: [
    {
      provide: PrismaService,
      useFactory: () =>
        isWorker() ? workerDatabase(PrismaService.prototype) : new PrismaService(),
    },
  ],
  exports: [PrismaService],
})
export class PrismaModule {}
