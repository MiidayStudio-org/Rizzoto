/*
 * YEH FILE KYA KARTI HAI: Sales, dish aur GST ki report seedhe database se banata hai.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - num: value ko number banata hai; khaali ho to 0
 * - round2: amount ko 2 decimal tak round karta hai
 * - class ReportsService: reports ki service
 * - sales: kul sale, din ke hisaab se sale aur payment method ka hisaab deta hai
 * - items: dish ke hisaab se bikri deta hai
 * - tax: GST rate ke hisaab se tax aur invoices ki list deta hai
 * - gstReturn: CA ke liye HSN ke hisaab se GST, company wale bills aur bill numbers deta hai
 * - checks: din ki jaanch: void, discount, cancel, dobara print aur cash ka farak
 * - scope: business, outlet aur tareekh ka filter banata hai
 */

import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuthUser } from '../auth/decorators';
import { BusinessService } from '../business/business.service';
import { PrismaService } from '../prisma/prisma.service';

type Range = { outletId?: string; from: string; to: string };

const num = (v: unknown) => Number(v ?? 0);
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Food served by a restaurant is a service under GST, whatever the dish. */
const RESTAURANT_SAC = '996331';

@Injectable()
export class ReportsService {
  constructor(
    private prisma: PrismaService,
    private business: BusinessService,
  ) {}

  async sales(user: AuthUser, range: Range) {
    const scope = await this.scope(user, range);
    const paid = Prisma.sql`o."status" IN ('PAID', 'CHARGED') AND ${scope}`;

    const [summary] = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT count(*) AS orders,
             coalesce(sum(o."grandTotal"), 0) AS total,
             coalesce(sum(o."subtotal"), 0) AS subtotal,
             coalesce(sum(o."discountTotal"), 0) AS discounts,
             coalesce(sum(o."taxTotal"), 0) AS tax,
             coalesce(sum(o."serviceCharge"), 0) AS "serviceCharge",
             coalesce(sum(o."covers"), 0) AS covers
      FROM "Order" o WHERE ${paid}`;

    const [voids] = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT count(*) AS count, coalesce(sum(o."grandTotal"), 0) AS amount
      FROM "Order" o
      -- orders joined with another table end up empty; nothing was lost there
      WHERE o."status" = 'VOID' AND o."grandTotal" > 0 AND ${scope}`;

    const byDay = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT to_char(o."businessDate", 'YYYY-MM-DD') AS date, count(*) AS orders,
             sum(o."grandTotal") AS total
      FROM "Order" o WHERE ${paid}
      GROUP BY o."businessDate" ORDER BY o."businessDate"`;

    const byHour = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT extract(hour FROM o."openedAt" AT TIME ZONE 'UTC' AT TIME ZONE ot."timezone")::int AS hour,
             count(*) AS orders, sum(o."grandTotal") AS total
      FROM "Order" o JOIN "Outlet" ot ON ot."id" = o."outletId"
      WHERE ${paid}
      GROUP BY 1 ORDER BY 1`;

    const byType = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT o."type" AS type, count(*) AS orders, sum(o."grandTotal") AS total
      FROM "Order" o WHERE ${paid}
      GROUP BY o."type" ORDER BY total DESC`;

    const byPayment = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT p."method" AS method, count(*) AS count, sum(p."amount") AS amount, sum(p."tipAmount") AS tips
      FROM "Payment" p JOIN "Order" o ON o."id" = p."orderId"
      WHERE p."status" = 'SUCCESS' AND ${paid}
      GROUP BY p."method" ORDER BY amount DESC`;

    const byStaff = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT u."id" AS id, u."name" AS name, count(*) AS orders, sum(o."grandTotal") AS total
      FROM "Order" o JOIN "User" u ON u."id" = o."waiterId"
      WHERE ${paid}
      GROUP BY u."id", u."name" ORDER BY total DESC`;

    return {
      range: { from: range.from, to: range.to },
      summary: {
        orders: num(summary.orders),
        total: num(summary.total),
        subtotal: num(summary.subtotal),
        discounts: num(summary.discounts),
        tax: num(summary.tax),
        serviceCharge: num(summary.serviceCharge),
        covers: num(summary.covers),
        averageBill: num(summary.orders)
          ? Math.round((num(summary.total) / num(summary.orders)) * 100) / 100
          : 0,
        voids: num(voids.count),
        voidAmount: num(voids.amount),
      },
      byDay: byDay.map((r) => ({
        date: r.date as string,
        orders: num(r.orders),
        total: num(r.total),
      })),
      byHour: byHour.map((r) => ({
        hour: num(r.hour),
        orders: num(r.orders),
        total: num(r.total),
      })),
      byType: byType.map((r) => ({
        type: r.type as string,
        orders: num(r.orders),
        total: num(r.total),
      })),
      byPayment: byPayment.map((r) => ({
        method: r.method as string,
        count: num(r.count),
        amount: num(r.amount),
        tips: num(r.tips),
      })),
      byStaff: byStaff.map((r) => ({
        id: r.id as string,
        name: r.name as string,
        orders: num(r.orders),
        total: num(r.total),
      })),
    };
  }

  async items(user: AuthUser, range: Range) {
    const scope = await this.scope(user, range);

    const items = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT i."menuItemId" AS "menuItemId", i."itemName" AS name, i."variantName" AS variant,
             c."name" AS category, sum(i."quantity") AS quantity, sum(i."lineTotal") AS total,
             sum(i."taxableAmount") AS net
      FROM "OrderItem" i
      JOIN "Order" o ON o."id" = i."orderId"
      LEFT JOIN "MenuItem" m ON m."id" = i."menuItemId"
      LEFT JOIN "MenuCategory" c ON c."id" = m."categoryId"
      WHERE o."status" IN ('PAID', 'CHARGED') AND i."status" <> 'CANCELLED' AND ${scope}
      GROUP BY i."menuItemId", i."itemName", i."variantName", c."name"
      ORDER BY total DESC`;

    const categories = new Map<string, { category: string; quantity: number; total: number }>();
    for (const row of items) {
      const key = (row.category as string) ?? 'Uncategorised';
      const entry = categories.get(key) ?? { category: key, quantity: 0, total: 0 };
      entry.quantity += num(row.quantity);
      entry.total += num(row.total);
      categories.set(key, entry);
    }

    const cancelled = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT i."itemName" AS name, i."cancelReason" AS reason, i."quantity" AS quantity,
             i."cancelledAt" AS at, u."name" AS "by", o."orderNo" AS "orderNo"
      FROM "OrderItem" i
      JOIN "Order" o ON o."id" = i."orderId"
      LEFT JOIN "User" u ON u."id" = i."cancelledById"
      WHERE i."status" = 'CANCELLED' AND ${scope}
      ORDER BY i."cancelledAt" DESC LIMIT 100`;

    return {
      items: items.map((r) => ({
        menuItemId: r.menuItemId as string,
        name: r.name as string,
        variant: (r.variant as string) ?? null,
        category: (r.category as string) ?? null,
        quantity: num(r.quantity),
        total: num(r.total),
        net: num(r.net),
      })),
      categories: [...categories.values()].sort((a, b) => b.total - a.total),
      cancelled: cancelled.map((r) => ({ ...r, quantity: num(r.quantity) })),
    };
  }

  /** GST summary for the return, plus the invoice register. */
  async tax(user: AuthUser, range: Range) {
    const scope = await this.scope(user, range, 'inv');

    const rates = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT t."taxName" AS name, t."rate" AS rate, sum(t."taxableAmount") AS taxable, sum(t."taxAmount") AS amount
      FROM "InvoiceTaxLine" t JOIN "Invoice" inv ON inv."id" = t."invoiceId"
      WHERE inv."status" = 'ISSUED' AND ${scope}
      GROUP BY t."taxName", t."rate" ORDER BY t."rate", t."taxName"`;

    const invoices = await this.prisma.invoice.findMany({
      where: {
        tenantId: user.tenantId,
        outletId: range.outletId ?? (user.outletIds ? { in: user.outletIds } : undefined),
        businessDate: { gte: new Date(range.from), lte: new Date(range.to) },
      },
      orderBy: { issuedAt: 'asc' },
      select: {
        id: true,
        invoiceNo: true,
        issuedAt: true,
        status: true,
        customerName: true,
        customerGstin: true,
        subtotal: true,
        discountTotal: true,
        taxTotal: true,
        grandTotal: true,
        cancelReason: true,
        orderId: true,
      },
    });

    return {
      rates: rates.map((r) => ({
        name: r.name as string,
        rate: num(r.rate),
        taxable: num(r.taxable),
        amount: num(r.amount),
      })),
      invoices,
    };
  }

  /**
   * What the accountant needs for GSTR-1: sales by HSN/SAC and rate, bills to
   * businesses, and the bill numbers used. Cancelled bills only count in the last.
   */
  async gstReturn(user: AuthUser, range: Range) {
    const scope = await this.scope(user, range, 'inv');
    const issued = Prisma.sql`inv."status" = 'ISSUED' AND ${scope}`;
    const taxOf = (name: string) =>
      Prisma.sql`coalesce(sum((SELECT sum((t->>'amount')::numeric)
        FROM jsonb_array_elements(i."taxBreakup") t WHERE upper(t->>'name') = ${name})), 0)`;

    const items = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT coalesce(nullif(i."hsnCode", ''), ${RESTAURANT_SAC}) AS hsn,
             r.rate AS rate, sum(i."quantity") AS quantity, sum(i."taxableAmount") AS taxable,
             ${taxOf('CGST')} AS cgst, ${taxOf('SGST')} AS sgst, ${taxOf('IGST')} AS igst,
             sum(i."taxAmount") AS tax
      FROM "Invoice" inv
      JOIN "OrderItem" i ON i."orderId" = inv."orderId" AND i."status" <> 'CANCELLED'
      CROSS JOIN LATERAL (SELECT coalesce(sum((t->>'rate')::numeric), 0) AS rate
        FROM jsonb_array_elements(i."taxBreakup") t) r
      WHERE ${issued}
      GROUP BY 1, 2 ORDER BY 1, 2`;

    // What the bills were taxed beyond their dishes is the service charge.
    const [totals] = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT coalesce(sum(inv."serviceCharge"), 0) AS service,
             coalesce(sum(inv."taxTotal"), 0) AS tax
      FROM "Invoice" inv WHERE ${issued}`;
    const taxLines = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT upper(t."taxName") AS name, sum(t."taxAmount") AS amount
      FROM "InvoiceTaxLine" t JOIN "Invoice" inv ON inv."id" = t."invoiceId"
      WHERE ${issued} GROUP BY 1`;

    const hsn = items.map((r) => ({
      hsn: r.hsn as string,
      description: (r.hsn as string).startsWith('9963') ? 'Restaurant service' : 'Food and drinks',
      rate: num(r.rate),
      quantity: num(r.quantity),
      taxable: num(r.taxable),
      cgst: num(r.cgst),
      sgst: num(r.sgst),
      igst: num(r.igst),
      other: round2(num(r.tax) - num(r.cgst) - num(r.sgst) - num(r.igst)),
    }));
    const service = num(totals.service);
    if (service) {
      const extra = (name: 'cgst' | 'sgst' | 'igst') =>
        round2(
          num(taxLines.find((t) => t.name === name.toUpperCase())?.amount) -
            hsn.reduce((sum, r) => sum + r[name], 0),
        );
      const [cgst, sgst, igst] = [extra('cgst'), extra('sgst'), extra('igst')];
      const all = round2(num(totals.tax) - items.reduce((sum, r) => sum + num(r.tax), 0));
      hsn.push({
        hsn: RESTAURANT_SAC,
        description: 'Service charge',
        rate: Math.round((all / service) * 1000) / 10,
        quantity: 0,
        taxable: service,
        cgst,
        sgst,
        igst,
        other: round2(all - cgst - sgst - igst),
      });
    }

    const b2b = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT inv."customerGstin" AS gstin, inv."customerName" AS name, inv."invoiceNo" AS "invoiceNo",
             to_char(inv."businessDate", 'YYYY-MM-DD') AS date, inv."placeOfSupply" AS place,
             inv."grandTotal" AS total, inv."taxTotal" AS tax,
             inv."grandTotal" - inv."roundOff" - inv."taxTotal" AS taxable
      FROM "Invoice" inv
      WHERE inv."customerGstin" IS NOT NULL AND ${issued}
      ORDER BY inv."issuedAt"`;

    const documents = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT regexp_replace(inv."invoiceNo", '[0-9]+$', '') AS series,
             min(inv."invoiceNo") AS first, max(inv."invoiceNo") AS last,
             count(*) AS total, count(*) FILTER (WHERE inv."status" = 'CANCELLED') AS cancelled
      FROM "Invoice" inv WHERE ${scope} GROUP BY 1 ORDER BY 1`;

    return {
      hsn,
      b2b: b2b.map((r) => ({
        gstin: r.gstin as string,
        name: (r.name as string) ?? null,
        invoiceNo: r.invoiceNo as string,
        date: r.date as string,
        place: (r.place as string) ?? null,
        taxable: num(r.taxable),
        tax: num(r.tax),
        total: num(r.total),
      })),
      documents: documents.map((r) => ({
        first: r.first as string,
        last: r.last as string,
        total: num(r.total),
        cancelled: num(r.cancelled),
      })),
    };
  }

  /** The things an owner looks into at the end of the day. */
  async checks(user: AuthUser, range: Range) {
    const scope = await this.scope(user, range);

    const voids = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT o."id" AS id, o."orderNo" AS "orderNo", o."grandTotal" AS amount,
             o."voidReason" AS reason, o."voidedAt" AS at, u."name" AS "by"
      FROM "Order" o LEFT JOIN "User" u ON u."id" = o."voidedById"
      WHERE o."status" = 'VOID' AND o."grandTotal" > 0 AND ${scope}
      ORDER BY o."voidedAt" DESC LIMIT 200`;

    const discounts = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT d."id" AS id, o."orderNo" AS "orderNo", d."amount" AS amount, d."name" AS name,
             d."reason" AS reason, d."createdAt" AS at, u."name" AS "by"
      FROM "OrderDiscount" d
      JOIN "Order" o ON o."id" = d."orderId"
      LEFT JOIN "User" u ON u."id" = d."appliedById"
      WHERE o."status" IN ('PAID', 'CHARGED') AND d."amount" > 0 AND ${scope}
      ORDER BY d."createdAt" DESC LIMIT 200`;

    const actions = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT a."id" AS id, a."action" AS action, o."orderNo" AS "orderNo", a."before" AS before,
             a."after" AS after, a."createdAt" AS at, u."name" AS "by"
      FROM "AuditLog" a
      JOIN "Order" o ON o."id"::text = a."entityId"
      LEFT JOIN "User" u ON u."id" = a."userId"
      WHERE a."tenantId" = ${user.tenantId}::uuid AND a."entityType" = 'Order'
        AND a."action" IN ('order.reprint', 'order.item_cancel', 'invoice.cancel',
                           'order.service_charge_remove')
        AND ${scope}
      ORDER BY a."createdAt" DESC LIMIT 500`;

    const shiftScope = {
      tenantId: user.tenantId,
      outletId: range.outletId ?? (user.outletIds ? { in: user.outletIds } : undefined),
      businessDate: { gte: new Date(range.from), lte: new Date(range.to) },
    };
    const shifts = await this.prisma.shift.findMany({
      where: shiftScope,
      orderBy: { openedAt: 'desc' },
      select: {
        id: true,
        status: true,
        openedAt: true,
        closedAt: true,
        expectedCash: true,
        closingCash: true,
        difference: true,
        notes: true,
        closedById: true,
      },
    });
    const closers = await this.prisma.user.findMany({
      where: { id: { in: shifts.flatMap((s) => s.closedById ?? []) } },
      select: { id: true, name: true },
    });

    const of = (action: string) => actions.filter((a) => a.action === action);
    const field = (row: Record<string, unknown>, side: 'before' | 'after', key: string) =>
      (row[side] as Record<string, unknown> | null)?.[key];
    const common = (r: Record<string, unknown>) => ({
      id: r.id as string,
      orderNo: r.orderNo as string,
      at: r.at as Date,
      by: (r.by as string) ?? null,
    });
    return {
      voids: voids.map((r) => ({
        ...common(r),
        amount: num(r.amount),
        detail: (r.reason as string) ?? '',
      })),
      discounts: discounts.map((r) => ({
        ...common(r),
        amount: num(r.amount),
        detail: [r.name, r.reason].filter(Boolean).join(' · '),
      })),
      cancelledItems: of('order.item_cancel').map((r) => ({
        ...common(r),
        amount: null,
        detail: `${num(field(r, 'before', 'quantity'))} × ${field(r, 'before', 'item')} · ${field(r, 'after', 'reason')}`,
      })),
      reopened: of('invoice.cancel').map((r) => ({
        ...common(r),
        amount: num(field(r, 'before', 'total')),
        detail: String(field(r, 'after', 'reason') ?? ''),
      })),
      reprints: of('order.reprint').map((r) => ({
        ...common(r),
        amount: num(field(r, 'after', 'total')),
        detail: String(field(r, 'after', 'invoiceNo') ?? ''),
      })),
      serviceCharge: of('order.service_charge_remove').map((r) => ({
        ...common(r),
        amount: num(field(r, 'before', 'amount')),
        detail: '',
      })),
      shifts: shifts.map(({ closedById, ...s }) => ({
        ...s,
        expectedCash: num(s.expectedCash),
        closingCash: num(s.closingCash),
        difference: num(s.difference),
        by: closers.find((u) => u.id === closedById)?.name ?? null,
      })),
    };
  }

  /** Builds the WHERE for tenant, outlet access and date range. */
  private async scope(user: AuthUser, range: Range, alias: 'o' | 'inv' = 'o') {
    if (range.from > range.to) throw new BadRequestException('Start date is after end date');
    const days = (Date.parse(range.to) - Date.parse(range.from)) / 86_400_000;
    if (days > 366) throw new BadRequestException('Pick a range of a year or less');

    if (range.outletId) await this.business.outletFor(user, range.outletId);
    const table = Prisma.raw(`"${alias}"`);

    const outlet = range.outletId
      ? Prisma.sql`AND ${table}."outletId" = ${range.outletId}::uuid`
      : user.outletIds
        ? user.outletIds.length
          ? Prisma.sql`AND ${table}."outletId" IN (${Prisma.join(user.outletIds.map((id) => Prisma.sql`${id}::uuid`))})`
          : Prisma.sql`AND false`
        : Prisma.empty;

    return Prisma.sql`${table}."tenantId" = ${user.tenantId}::uuid ${outlet}
      AND ${table}."businessDate" BETWEEN ${range.from}::date AND ${range.to}::date`;
  }
}
