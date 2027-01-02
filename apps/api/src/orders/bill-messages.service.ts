/*
 * YEH FILE KYA KARTI HAI: Staff ke Send dabane par bill ka message WhatsApp se bhejta hai aur uska
 *   record Activity mein rakhta hai.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - class BillMessagesService: bill ke WhatsApp message ki service
 * - send: jaanch karke message bhejna shuru karta hai aur turant jawab deta hai
 * - deliver: peeche se message bhejkar uska nateeja likhta hai
 * - latest: is bill ke aakhri message ka haal deta hai
 * - present: record ko screen ke liye taiyaar karta hai
 */

import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AuditLog } from '@prisma/client';
import { type BillMessage, formatMoney } from '@pos/shared';
import { randomUUID } from 'node:crypto';
import { AuthUser } from '../auth/decorators';
import { hmac } from '../common/crypto';
import { inBackground } from '../platform/worker-context';
import { PrismaService } from '../prisma/prisma.service';
import { WhatsappMessage, WhatsappService } from '../whatsapp/whatsapp.service';
import { OrdersService } from './orders.service';
import { SharedBillsService } from './shared-bills.service';

const ACTION = 'order.whatsapp';
/** Past this, whoever was sending it is gone: the gateway gets 60 seconds. */
const GIVEN_UP = 90_000;
/** The same bill to the same number within this time is a second click, not a second message. */
const REPEAT = 60_000;

type Saved = {
  status: BillMessage['status'];
  to: string;
  number: string;
  invoiceNo: string;
  error?: string;
};

@Injectable()
export class BillMessagesService {
  private readonly logger = new Logger(BillMessagesService.name);

  constructor(
    private prisma: PrismaService,
    private orders: OrdersService,
    private bills: SharedBillsService,
    private whatsapp: WhatsappService,
    private config: ConfigService,
  ) {}

  /**
   * Answers at once and sends after that. The gateway can take a minute, and a
   * till or the counter's hub that waits that long decides the internet is gone.
   */
  async send(user: AuthUser, orderId: string, phone: string): Promise<BillMessage> {
    const { url, whatsapp } = await this.bills.share(user, orderId);
    const order = await this.orders.get(user, orderId);
    if (!whatsapp) throw new BadRequestException('Sending bills on WhatsApp is turned off');
    const tenant = await this.prisma.tenant.findUniqueOrThrow({
      where: { id: user.tenantId },
      select: { name: true },
    });

    const number = hmac(`whatsapp:${phone}`, this.config.getOrThrow('OTP_SECRET')).slice(0, 16);
    const release = this.whatsapp.reserve();
    if (!release)
      throw new HttpException('Other bills are being sent. Try again in a minute.', 429);
    let started = false;
    try {
      const { row, fresh } = await this.prisma.$transaction(async (tx) => {
        // one at a time per order, so a double click finds the first one's record
        await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId}::uuid FOR UPDATE`;
        const last = await tx.auditLog.findFirst({
          where: {
            tenantId: user.tenantId,
            entityType: 'Order',
            entityId: orderId,
            action: ACTION,
          },
          orderBy: { createdAt: 'desc' },
        });
        if (last) {
          const { status } = present(last);
          const saved = last.after as Saved;
          // a changed bill has a new number and is worth a new message
          const same = saved.number === number && saved.invoiceNo === order.invoice!.invoiceNo;
          if (status === 'SENDING' && !same)
            throw new ConflictException('This bill is already being sent. Wait for it to finish.');
          const age = Date.now() - last.createdAt.getTime();
          if (status === 'SENDING' || (status === 'SENT' && same && age < REPEAT))
            return { row: last, fresh: false };
        }
        const after = {
          status: 'SENDING',
          to: phone.slice(-4),
          number,
          orderNo: order.orderNo,
          invoiceNo: order.invoice!.invoiceNo,
        };
        const row = await tx.auditLog.create({
          data: {
            id: randomUUID(),
            tenantId: user.tenantId,
            userId: user.userId,
            outletId: order.outletId,
            action: ACTION,
            entityType: 'Order',
            entityId: orderId,
            after,
          },
        });
        return { row, fresh: true };
      });
      if (fresh) {
        const business = tenant.name.replace(/\s+/g, ' ').slice(0, 100);
        const message = `${business}: your bill ${order.invoice!.invoiceNo} is ${formatMoney(order.grandTotal.toString())}. See it here:`;
        started = true;
        inBackground(() =>
          this.deliver(row, { phone: `91${phone}`, message, link: url }).finally(release),
        );
      }
      return present(row);
    } finally {
      if (!started) release();
    }
  }

  private async deliver(row: AuditLog, message: WhatsappMessage) {
    try {
      const result = await this.whatsapp.send(message);
      await this.prisma.auditLog.update({
        where: { id: row.id },
        data: { after: { ...(row.after as Saved), ...result } },
      });
    } catch {
      // the record stays at SENDING and is shown as UNKNOWN once it is old
      this.logger.error('Could not record the result of a WhatsApp message');
    }
  }

  async latest(user: AuthUser, orderId: string): Promise<BillMessage | null> {
    await this.orders.get(user, orderId);
    const row = await this.prisma.auditLog.findFirst({
      where: { tenantId: user.tenantId, entityType: 'Order', entityId: orderId, action: ACTION },
      orderBy: { createdAt: 'desc' },
    });
    return row && present(row);
  }
}

function present({ after, createdAt }: AuditLog): BillMessage {
  const { status, to, error } = after as Saved;
  const lost = status === 'SENDING' && Date.now() - createdAt.getTime() > GIVEN_UP;
  return {
    status: lost ? 'UNKNOWN' : status,
    to,
    error: error ?? null,
    at: createdAt.toISOString(),
  };
}
