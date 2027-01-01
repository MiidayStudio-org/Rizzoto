/*
 * YEH FILE KYA KARTI HAI: Prisma ke zariye database ka connection.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - class PrismaService: database client
 * - onModuleInit: server shuru hone par database se judta hai
 * - onModuleDestroy: server band hone par connection band karta hai
 */

import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { TRANSACTION_OPTIONS } from '../platform/transaction-options';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    super({ transactionOptions: TRANSACTION_OPTIONS });
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
