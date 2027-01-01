/*
 * YEH FILE KYA KARTI HAI: Purana bekaar data saaf karta hai, jaise expire ho chuke code aur
 *   sessions.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - class CleanupService: safai ki service
 * - run: purani rows ko thoda-thoda karke delete karta hai
 */

import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';

/** Clears out rows that are only useful for a short while. */
@Injectable()
export class CleanupService {
  private readonly logger = new Logger(CleanupService.name);

  constructor(private prisma: PrismaService) {}

  @Cron(CronExpression.EVERY_DAY_AT_4AM)
  async run() {
    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const monthAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    // Bound each run, including catch-up after downtime. Later runs drain the rest.
    let codes = 0;
    let sessions = 0;
    for (let batch = 0; batch < 10; batch++) {
      const expired = await this.prisma.otpCode.findMany({
        where: { createdAt: { lt: dayAgo } },
        select: { id: true },
        take: 500,
      });
      if (!expired.length) break;
      codes += (
        await this.prisma.otpCode.deleteMany({
          where: { id: { in: expired.map((row) => row.id) } },
        })
      ).count;
    }
    for (let batch = 0; batch < 10; batch++) {
      const expired = await this.prisma.session.findMany({
        where: { OR: [{ expiresAt: { lt: monthAgo } }, { revokedAt: { lt: monthAgo } }] },
        select: { id: true },
        take: 500,
      });
      if (!expired.length) break;
      sessions += (
        await this.prisma.session.deleteMany({
          where: { id: { in: expired.map((row) => row.id) } },
        })
      ).count;
    }
    // Accepted ones live on in the order itself; guest names need not be kept twice.
    const requests = await this.prisma.qrOrder.deleteMany({
      where: { createdAt: { lt: monthAgo } },
    });
    await this.prisma.tableCall.deleteMany({ where: { createdAt: { lt: monthAgo } } });
    this.logger.log(
      `Removed ${codes} login codes and ${sessions} old sessions, ${requests.count} QR requests`,
    );
  }
}
