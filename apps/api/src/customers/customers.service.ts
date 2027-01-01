/*
 * YEH FILE KYA KARTI HAI: Customers ka data, unki order history aur udhaar.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - class CustomersService: customers ki service
 * - list: customers dhoondhkar page ke hisaab se deta hai
 * - lookup: phone se customer deta hai
 * - get: customer ki details aur sirf allowed outlets ke orders deta hai
 * - create: customer save karta hai
 * - update: customer badalta hai
 * - settleDues: customer ka udhaar kam karta hai aur cash ho to drawer mein jodta hai
 * - export: customer ke baare mein rakha saara data ek saath deta hai
 * - remove: customer ka naam aur number mitata hai; sale ka hisaab bina naam ke rehta hai
 * - toData: form ki tareekhon ko database ke format mein badalta hai
 * - find: customer dhoondhta hai; na mile to error deta hai
 */

import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PaymentMethod, Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/decorators';
import { BusinessService } from '../business/business.service';
import { EventsService } from '../events/events.service';
import { PrismaService } from '../prisma/prisma.service';

export type CustomerInput = {
  phone: string;
  name?: string | null;
  email?: string | null;
  birthday?: string | null;
  anniversary?: string | null;
  gstin?: string | null;
  address?: string | null;
  notes?: string | null;
};

@Injectable()
export class CustomersService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private business: BusinessService,
    private events: EventsService,
  ) {}

  async list(tenantId: string, q: { search?: string; dues?: boolean; page: number }) {
    const search = q.search?.trim();
    const where: Prisma.CustomerWhereInput = {
      tenantId,
      ...(q.dues && { creditBalance: { gt: 0 } }),
      ...(search && {
        OR: [{ phone: { contains: search } }, { name: { contains: search, mode: 'insensitive' } }],
      }),
    };
    const pageSize = 30;
    const [rows, total] = await Promise.all([
      this.prisma.customer.findMany({
        where,
        orderBy: [{ lastVisitAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
        skip: (q.page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.customer.count({ where }),
    ]);
    return { rows, total, pageSize };
  }

  lookup(tenantId: string, phone: string) {
    return this.prisma.customer.findUnique({ where: { tenantId_phone: { tenantId, phone } } });
  }

  async get(user: AuthUser, id: string) {
    const customer = await this.find(user.tenantId, id);
    const orders = await this.prisma.order.findMany({
      where: {
        customerId: id,
        tenantId: user.tenantId,
        ...(user.outletIds !== null && { outletId: { in: user.outletIds } }),
      },
      orderBy: { openedAt: 'desc' },
      take: 20,
      select: {
        id: true,
        orderNo: true,
        type: true,
        status: true,
        grandTotal: true,
        openedAt: true,
        outletId: true,
      },
    });
    return { ...customer, orders };
  }

  create(tenantId: string, input: CustomerInput) {
    return this.prisma.customer.create({
      data: { ...this.toData(input), phone: input.phone, tenantId },
    });
  }

  async update(tenantId: string, id: string, input: Partial<CustomerInput>) {
    await this.find(tenantId, id);
    return this.prisma.customer.update({ where: { id }, data: this.toData(input) });
  }

  /** Customer pays off what they owe on credit. */
  async settleDues(
    user: AuthUser,
    id: string,
    input: { amount: number; method: PaymentMethod; reference?: string; outletId?: string },
  ) {
    if (input.outletId) await this.business.outletFor(user, input.outletId);
    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT id FROM "Customer" WHERE id = ${id}::uuid AND "tenantId" = ${user.tenantId}::uuid FOR UPDATE
      `;
      const customer = await tx.customer.findFirst({ where: { id, tenantId: user.tenantId } });
      if (!customer) throw new NotFoundException('Customer not found');
      const owed = Number(customer.creditBalance);
      if (input.amount > owed) throw new BadRequestException(`They only owe ₹${owed}`);

      const row = await tx.customer.update({
        where: { id },
        data: { creditBalance: { decrement: input.amount } },
      });
      // cash goes into the drawer, so the shift has to expect it
      const shift =
        input.method === 'CASH' && input.outletId
          ? await tx.shift.findFirst({ where: { outletId: input.outletId, status: 'OPEN' } })
          : null;
      if (shift) {
        await tx.cashMovement.create({
          data: {
            tenantId: user.tenantId,
            shiftId: shift.id,
            type: 'PAY_IN',
            amount: input.amount,
            reason: `Dues from ${customer.name ?? customer.phone}`,
            createdById: user.userId,
          },
        });
      }
      await this.audit.log(
        user,
        {
          action: 'customer.dues_settled',
          entityType: 'Customer',
          entityId: id,
          before: { creditBalance: owed },
          after: { ...input, creditBalance: row.creditBalance },
        },
        tx,
      );
      return row;
    });
    if (input.outletId) this.events.emit({ outletId: input.outletId, type: 'shift' });
    return updated;
  }

  /** A copy of everything kept about one person (DPDP Act: right to access). */
  async export(user: AuthUser, id: string) {
    const { tenantId: _, ...customer } = await this.find(user.tenantId, id);
    const orders = await this.prisma.order.findMany({
      where: { customerId: id, tenantId: user.tenantId },
      orderBy: { openedAt: 'asc' },
      select: {
        orderNo: true,
        openedAt: true,
        type: true,
        status: true,
        customerName: true,
        customerPhone: true,
        notes: true,
        grandTotal: true,
        outlet: { select: { name: true } },
        items: { select: { itemName: true, variantName: true, quantity: true, notes: true } },
        invoices: { select: { invoiceNo: true, issuedAt: true, customerGstin: true } },
        payments: { select: { method: true, amount: true, paidAt: true } },
      },
    });
    await this.audit.log(user, {
      action: 'customer.export',
      entityType: 'Customer',
      entityId: id,
    });
    return { exportedAt: new Date().toISOString(), customer, orders };
  }

  /**
   * Removes a person on request. Sales stay, without a name on them. Bills made
   * out to a GSTIN are tax records and keep the buyer's details.
   */
  async remove(user: AuthUser, id: string) {
    const { tenantId } = user;
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT id FROM "Customer" WHERE id = ${id}::uuid AND "tenantId" = ${tenantId}::uuid FOR UPDATE
      `;
      const customer = await tx.customer.findFirst({ where: { id, tenantId } });
      if (!customer) throw new NotFoundException('Customer not found');
      if (Number(customer.creditBalance) !== 0)
        throw new BadRequestException('Settle their dues first');
      const orders = { customerId: id, tenantId };
      if (await tx.order.count({ where: { ...orders, status: { in: ['OPEN', 'BILLED'] } } }))
        throw new BadRequestException('They have an order running. Close it first.');

      const rows = await tx.order.findMany({ where: orders, select: { id: true } });
      const orderId = { in: rows.map((o) => o.id) };
      await tx.invoice.updateMany({
        where: { orderId, tenantId, customerGstin: null },
        data: { customerName: null, customerPhone: null },
      });
      await tx.qrOrder.updateMany({ where: { orderId, tenantId }, data: { guestName: null } });
      await tx.cashMovement.updateMany({
        where: {
          tenantId,
          reason: {
            in: [customer.name, customer.phone].filter(Boolean).map((who) => `Dues from ${who}`),
          },
        },
        data: { reason: 'Dues from a customer since removed' },
      });
      await tx.order.updateMany({
        where: orders,
        data: { customerId: null, customerName: null, customerPhone: null },
      });
      await tx.loyaltyTransaction.deleteMany({ where: { customerId: id, tenantId } });
      await tx.customer.delete({ where: { id } });
      // who was removed must not live on in the record of removing them
      await this.audit.log(
        user,
        { action: 'customer.delete', entityType: 'Customer', entityId: id },
        tx,
      );
    });
  }

  private toData(input: Partial<CustomerInput>) {
    return {
      ...input,
      birthday: input.birthday ? new Date(input.birthday) : input.birthday,
      anniversary: input.anniversary ? new Date(input.anniversary) : input.anniversary,
    };
  }

  private async find(tenantId: string, id: string) {
    const customer = await this.prisma.customer.findFirst({ where: { id, tenantId } });
    if (!customer) throw new NotFoundException('Customer not found');
    return customer;
  }
}
