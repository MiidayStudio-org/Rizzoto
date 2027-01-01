import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { toPaise, type OnlinePaymentNotice } from '@pos/shared';
import { OnlinePayment, PaymentMethod } from '@prisma/client';
import { randomUUID } from 'crypto';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/decorators';
import { BusinessService } from '../business/business.service';
import { canAccessOutlet } from '../common/access';
import { seal, unseal } from '../common/crypto';
import { EventsService } from '../events/events.service';
import { OrdersService } from '../orders/orders.service';
import { PrismaService } from '../prisma/prisma.service';
import { ConnectRazorpayDto } from './dto';
import { razorpay, type RazorpayKeys } from './razorpay';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const METHODS: Record<string, PaymentMethod> = { upi: 'UPI', card: 'CARD', wallet: 'WALLET' };

const secretKey = () => process.env.OTP_SECRET!;
export const isTestKey = (keyId: string) => keyId.startsWith('rzp_test_');

/**
 * Guests pay a printed bill from their phone. Nothing the phone says is trusted:
 * a bill is settled only after Razorpay itself reports the money as received.
 */
@Injectable()
export class OnlinePaymentsService {
  private readonly logger = new Logger(OnlinePaymentsService.name);

  constructor(
    private prisma: PrismaService,
    private business: BusinessService,
    private orders: OrdersService,
    private events: EventsService,
    private audit: AuditService,
  ) {}

  // ---- the restaurant's account ----------------------------------------------

  async account(user: AuthUser, outletId: string) {
    await this.business.outletFor(user, outletId);
    const account = await this.prisma.onlinePaymentAccount.findUnique({ where: { outletId } });
    return account && { keyId: account.keyId, test: isTestKey(account.keyId) };
  }

  async connect(user: AuthUser, outletId: string, { keyId, keySecret }: ConnectRazorpayDto) {
    await this.business.outletFor(user, outletId);
    await this.refuseWhilePaying(outletId);
    await razorpay.check({ keyId, secret: keySecret });
    const data = {
      tenantId: user.tenantId,
      keyId,
      secret: seal(keySecret, secretKey(), outletId),
      updatedById: user.userId,
    };
    await this.prisma.onlinePaymentAccount.upsert({
      where: { outletId },
      create: { outletId, ...data },
      update: data,
    });
    await this.log(user, outletId, 'online_payments.connect', { keyId });
    return { keyId, test: isTestKey(keyId) };
  }

  async disconnect(user: AuthUser, outletId: string) {
    await this.business.outletFor(user, outletId);
    await this.refuseWhilePaying(outletId);
    await this.prisma.onlinePaymentAccount.deleteMany({ where: { outletId } });
    await this.log(user, outletId, 'online_payments.disconnect', {});
  }

  /** Without the keys we could not find out whether that guest's money arrived. */
  private async refuseWhilePaying(outletId: string) {
    const paying = await this.prisma.onlinePayment.count({
      where: {
        outletId,
        status: 'CREATED',
        createdAt: { gt: new Date(Date.now() - 30 * MINUTE) },
      },
    });
    if (paying)
      throw new ConflictException(
        'A guest may be paying right now. Please try again in 30 minutes.',
      );
  }

  // ---- guests ----------------------------------------------------------------

  async available(outletId: string) {
    return Boolean(
      await this.prisma.onlinePaymentAccount.findUnique({
        where: { outletId },
        select: { outletId: true },
      }),
    );
  }

  /** The caller has checked that this phone may see the order. */
  async start(orderId: string) {
    const { order, paise } = await this.payable(orderId);
    const account = await this.keysOf(order.outletId);
    if (!account) throw new BadRequestException('Please pay at the counter');

    let payment = await this.findOpen(orderId, paise, account.keyId);
    if (payment) {
      // another phone at the table may have paid it a moment ago
      if ((await this.check(payment)) !== 'CREATED')
        throw new ConflictException('This bill has just been paid');
    } else {
      const id = randomUUID();
      const bill = order.invoices[0]?.invoiceNo ?? `#${order.orderNo}`;
      const made = await razorpay.createOrder(account, paise, id, bill);
      payment = await this.prisma.$transaction(async (tx) => {
        // two phones tapping together must get the same one, or both could pay
        await tx.$executeRaw`SELECT 1 FROM "Order" WHERE "id" = ${orderId}::uuid FOR UPDATE`;
        return (
          (await this.findOpen(orderId, paise, account.keyId, tx)) ??
          (await tx.onlinePayment.create({
            data: {
              id,
              tenantId: order.tenantId,
              outletId: order.outletId,
              orderId,
              tableName: order.table?.name ?? '',
              keyId: account.keyId,
              providerOrderId: made.id,
              amount: paise / 100,
            },
          }))
        );
      });
    }
    return {
      keyId: account.keyId,
      orderId: payment.providerOrderId,
      amount: paise,
      currency: 'INR',
    };
  }

  /** Asks Razorpay about this order's open payments now. */
  async checkOrder(orderId: string) {
    const open = await this.prisma.onlinePayment.findMany({
      where: { orderId, status: 'CREATED' },
      orderBy: { createdAt: 'desc' },
      take: 3,
    });
    for (const payment of open) await this.check(payment);
  }

  // ---- staff -----------------------------------------------------------------

  /** What staff need to know, after looking up guests who paid and closed the page. */
  async notices(outletId: string): Promise<OnlinePaymentNotice[]> {
    await this.checkForgotten(outletId);
    const rows = await this.prisma.onlinePayment.findMany({
      where: {
        outletId,
        OR: [
          { status: 'UNAPPLIED' },
          { status: 'PAID', seenAt: null, paidAt: { gt: new Date(Date.now() - DAY / 2) } },
        ],
      },
      orderBy: { paidAt: 'asc' },
      take: 50,
    });
    return rows.map((p) => ({
      id: p.id,
      table: { name: p.tableName },
      amount: Number(p.amount),
      test: isTestKey(p.keyId),
      problem: p.status === 'UNAPPLIED' ? p.problem : null,
      reference: p.providerPaymentId,
      createdAt: (p.paidAt ?? p.createdAt).toISOString(),
    }));
  }

  async seen(user: AuthUser, id: string) {
    const payment = await this.find(user, id);
    await this.prisma.onlinePayment.updateMany({
      where: { id, status: 'PAID', seenAt: null },
      data: { seenAt: new Date(), handledById: user.userId },
    });
    this.events.emit({ outletId: payment.outletId, type: 'qr', id });
  }

  /** The bill was printed again, so the money may fit on it now. */
  async retry(user: AuthUser, id: string) {
    const payment = await this.find(user, id);
    if (payment.status !== 'UNAPPLIED')
      throw new ConflictException('Someone has already dealt with this payment');
    if ((await this.apply(payment)) !== 'PAID') {
      const { problem } = await this.prisma.onlinePayment.findUniqueOrThrow({ where: { id } });
      throw new BadRequestException(problem ?? 'This payment does not fit the bill');
    }
  }

  async handled(user: AuthUser, id: string) {
    const payment = await this.find(user, id);
    const { count } = await this.prisma.onlinePayment.updateMany({
      where: { id, status: 'UNAPPLIED' },
      data: { status: 'HANDLED', seenAt: new Date(), handledById: user.userId },
    });
    if (!count) throw new ConflictException('Someone has already dealt with this payment');
    await this.log(user, payment.outletId, 'online_payment.handled', {
      amount: Number(payment.amount),
      reference: payment.providerPaymentId,
      problem: payment.problem,
    });
    this.events.emit({ outletId: payment.outletId, type: 'qr', id });
  }

  // ---- internals -------------------------------------------------------------

  private async check(payment: OnlinePayment, patience?: number): Promise<OnlinePayment['status']> {
    await this.prisma.onlinePayment.update({
      where: { id: payment.id },
      data: { checkedAt: new Date() },
    });
    const account = await this.keysOf(payment.outletId);
    if (account?.keyId !== payment.keyId) return payment.status;
    const keys = { ...account, patience };

    const attempts = await razorpay.payments(keys, payment.providerOrderId);
    let paid = attempts.find((p) => p.status === 'captured');
    if (!paid) {
      const approved = attempts.find((p) => p.status === 'authorized');
      // not taken when the bill is gone: Razorpay then returns it to the guest by itself
      if (!approved || !(await this.stillFits(payment))) return payment.status;
      paid = await razorpay.capture(keys, approved);
      if (paid.status !== 'captured') return payment.status;
    }
    // more than the bill when the restaurant lets guests pay Razorpay's fee
    if (paid.currency !== 'INR' || paid.amount < toPaise(payment.amount.toString())) {
      this.logger.error(`Online payment ${payment.id}: unexpected amount`);
      return payment.status;
    }
    return this.apply({ ...payment, providerPaymentId: paid.id, method: paid.method });
  }

  /** Puts received money on the bill, or keeps it for staff to sort out. */
  private async apply(payment: OnlinePayment): Promise<OnlinePayment['status']> {
    const status = await this.orders.addOnlinePayment(
      {
        id: payment.id,
        orderId: payment.orderId,
        paise: toPaise(payment.amount.toString()),
        method: METHODS[payment.method ?? ''] ?? 'OTHER',
        reference: payment.providerPaymentId!,
      },
      async (tx) => {
        await tx.$executeRaw`SELECT 1 FROM "OnlinePayment" WHERE "id" = ${payment.id}::uuid FOR UPDATE`;
        const now = await tx.onlinePayment.findUniqueOrThrow({ where: { id: payment.id } });
        return now.status === 'CREATED' || now.status === 'UNAPPLIED' ? null : now.status;
      },
      async (tx, problem) => {
        const { status } = await tx.onlinePayment.update({
          where: { id: payment.id },
          data: {
            status: problem ? 'UNAPPLIED' : 'PAID',
            problem,
            providerPaymentId: payment.providerPaymentId,
            method: payment.method,
            paidAt: payment.paidAt ?? new Date(),
          },
        });
        return status;
      },
    );
    this.events.emit({ outletId: payment.outletId, type: 'qr', id: payment.id });
    return status;
  }

  private async checkForgotten(outletId: string) {
    const now = Date.now();
    const ago = (ms: number) => new Date(now - ms);
    const stale = await this.prisma.onlinePayment.findMany({
      where: {
        outletId,
        status: 'CREATED',
        OR: [
          { createdAt: { gt: ago(20 * MINUTE) }, checkedAt: { lt: ago(MINUTE / 3) } },
          { createdAt: { gt: ago(DAY) }, checkedAt: { lt: ago(15 * MINUTE) } },
        ],
      },
      orderBy: { checkedAt: 'asc' },
      take: 2,
    });
    const look = async (payment: OnlinePayment) => {
      // several screens ask at once; one of them goes to Razorpay
      const { count } = await this.prisma.onlinePayment.updateMany({
        where: { id: payment.id, checkedAt: payment.checkedAt },
        data: { checkedAt: new Date() },
      });
      if (!count) return;
      try {
        // staff are waiting for their alerts, so a slow Razorpay is asked again later
        await this.check(payment, 3_000);
      } catch (error) {
        // the screen still has orders and calls to show
        this.logger.warn(
          `Online payment ${payment.id} not checked: ${error instanceof Error ? error.message : 'error'}`,
        );
      }
    };
    await Promise.all(stale.map(look));
  }

  private async payable(orderId: string) {
    const order = await this.prisma.order.findUniqueOrThrow({
      where: { id: orderId },
      include: {
        table: { select: { name: true } },
        invoices: { where: { status: 'ISSUED' }, select: { invoiceNo: true } },
      },
    });
    const paise = toPaise(order.grandTotal.toString()) - toPaise(order.paidTotal.toString());
    if (order.status !== 'BILLED')
      throw new ConflictException(
        order.status === 'PAID'
          ? 'This bill has just been paid'
          : 'The bill changed. Please ask the staff for a new one.',
      );
    if (paise < 100) throw new BadRequestException('Please pay at the counter');
    return { order, paise };
  }

  private async stillFits(payment: OnlinePayment) {
    const order = await this.prisma.order.findUnique({ where: { id: payment.orderId } });
    return (
      order?.status === 'BILLED' &&
      toPaise(order.grandTotal.toString()) - toPaise(order.paidTotal.toString()) >=
        toPaise(payment.amount.toString())
    );
  }

  private findOpen(
    orderId: string,
    paise: number,
    keyId: string,
    db: Pick<PrismaService, 'onlinePayment'> = this.prisma,
  ) {
    return db.onlinePayment.findFirst({
      where: {
        orderId,
        keyId,
        amount: paise / 100,
        status: 'CREATED',
        createdAt: { gt: new Date(Date.now() - DAY / 2) },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  private async keysOf(outletId: string): Promise<RazorpayKeys | null> {
    const account = await this.prisma.onlinePaymentAccount.findUnique({ where: { outletId } });
    if (!account) return null;
    try {
      return { keyId: account.keyId, secret: unseal(account.secret, secretKey(), outletId) };
    } catch {
      // OTP_SECRET was changed since; the owner has to enter the keys again
      this.logger.error(`Razorpay keys of outlet ${outletId} cannot be read`);
      return null;
    }
  }

  private async find(user: AuthUser, id: string) {
    const payment = await this.prisma.onlinePayment.findFirst({
      where: { id, tenantId: user.tenantId },
    });
    if (!payment || !canAccessOutlet(user, payment.outletId))
      throw new NotFoundException('Payment not found');
    return payment;
  }

  private log(user: AuthUser, outletId: string, action: string, after: object) {
    return this.audit.log(user, {
      action,
      entityType: 'Outlet',
      entityId: outletId,
      outletId,
      after,
    });
  }
}
