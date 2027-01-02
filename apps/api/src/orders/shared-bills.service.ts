/*
 * YEH FILE KYA KARTI HAI: Guest ko WhatsApp par bheje gaye bill ka link banana aur us link par bill
 *   dikhana.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - class SharedBillsService: bill ke link ki service
 * - share: guest ko bhejne wala link banata hai
 * - open: link ke code se bill ki details deta hai (phone number ke bina)
 * - code: order ka woh code jise koi andaaze se nahi bana sakta
 */

import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { outletSettings, type SharedBill } from '@pos/shared';
import { AuthUser } from '../auth/decorators';
import { hmac, safeEqual } from '../common/crypto';
import { PrismaService } from '../prisma/prisma.service';
import { WhatsappService } from '../whatsapp/whatsapp.service';
import { OrdersService } from './orders.service';

/** Long enough to settle a complaint or claim an expense. */
const DAYS = 90;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

@Injectable()
export class SharedBillsService {
  constructor(
    private prisma: PrismaService,
    private orders: OrdersService,
    private config: ConfigService,
    private whatsapp: WhatsappService,
  ) {}

  async share(user: AuthUser, orderId: string) {
    const order = await this.orders.get(user, orderId);
    if (!order.invoice) throw new BadRequestException('Print the bill first');
    const code = `${order.id}.${this.code(order.id)}`;
    const outlet = await this.prisma.outlet.findFirstOrThrow({
      where: { id: order.outletId, tenantId: user.tenantId },
      select: { settings: true },
    });
    return {
      url: new URL(`/bill?c=${code}`, process.env.WEB_URL || 'http://localhost:3000').href,
      /** whether staff may send it from here, not only open WhatsApp */
      whatsapp: this.whatsapp.ready && outletSettings(outlet.settings).whatsappBills,
    };
  }

  async open(link: string): Promise<SharedBill> {
    const [id = '', code = ''] = link.split('.');
    const gone = new NotFoundException('This bill link is wrong or too old');
    if (!UUID.test(id) || !safeEqual(code, this.code(id))) throw gone;

    const invoice = await this.prisma.invoice.findFirst({
      where: {
        orderId: id,
        status: 'ISSUED',
        issuedAt: { gte: new Date(Date.now() - DAYS * 86_400_000) },
      },
      include: {
        taxLines: true,
        order: {
          include: {
            outlet: { include: { tenant: { select: { name: true } } } },
            table: { select: { name: true } },
            items: {
              where: { status: { not: 'CANCELLED' } },
              orderBy: { createdAt: 'asc' },
              include: { modifiers: { select: { name: true } } },
            },
          },
        },
      },
    });
    if (!invoice) throw gone;
    const { order, taxLines } = invoice;
    const { outlet } = order;
    return {
      business: outlet.tenant.name,
      outlet: {
        name: outlet.name,
        addressLine: outlet.addressLine,
        city: outlet.city,
        phone: outlet.phone,
        gstin: outlet.gstin,
        fssaiNo: outlet.fssaiNo,
      },
      footer: outletSettings(outlet.settings).billFooter,
      invoiceNo: invoice.invoiceNo,
      issuedAt: invoice.issuedAt.toISOString(),
      customerGstin: invoice.customerGstin,
      orderNo: order.orderNo,
      type: order.type,
      table: order.table?.name ?? null,
      lines: order.items.map((i) => ({
        name: i.itemName,
        variantName: i.variantName,
        addOns: i.modifiers.map((m) => m.name),
        quantity: Number(i.quantity),
        total: (Number(i.unitPrice) + Number(i.modifiersTotal)) * Number(i.quantity),
      })),
      subtotal: Number(invoice.subtotal),
      discount: Number(invoice.discountTotal),
      serviceCharge: Number(invoice.serviceCharge),
      taxes: taxLines.map((t) => ({
        name: t.taxName,
        rate: Number(t.rate),
        amount: Number(t.taxAmount),
      })),
      roundOff: Number(invoice.roundOff),
      total: Number(invoice.grandTotal),
      paid: order.status === 'PAID',
    };
  }

  private code(orderId: string) {
    return hmac(`bill-link:${orderId}`, this.config.getOrThrow('OTP_SECRET')).slice(0, 32);
  }
}
