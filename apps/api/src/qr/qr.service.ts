/*
 * YEH FILE KYA KARTI HAI: QR order ka asli kaam: guest menu dekhe aur order kare, staff Accept ya
 *   Reject kare, waiter call aur bill. Staff ke Accept karne se pehle kuch bhi kitchen nahi jaata.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - newToken: QR code ke liye random token banata hai
 * - freshSince: batata hai ki kab se pehle ki request purani maani jaayegi
 * - class QrService: QR order ki service
 * - menu: table ke QR se guest ka menu deta hai
 * - order: guest ka order save karke staff ko alert bhejta hai; limit bhi dekhta hai
 * - status: guest ko uske orders ka haal deta hai
 * - call: waiter call ya bill ki request banata hai
 * - visit: guest ko uski calls aur bill dikhata hai
 * - waiting: staff ke jawab ka intezaar kar rahi requests deta hai
 * - answerCall: call ko "ho gaya" karta hai
 * - accept: order ko table ke bill mein jodta hai aur KOT banata hai
 * - reject: order mana karta hai, wajah ke saath
 * - codes: tables ke QR code banata aur deta hai
 * - replaceCode: purana code hatakar naya deta hai
 * - findTable: QR token se table aur outlet dhoondhta hai
 * - visitAt: is guest ki calls aur bill ek saath deta hai
 * - billFor: bill sirf usi phone ko dikhata hai jo isi order ka hissa hai
 * - findRequest: QR order dhoondhta hai aur access dekhta hai
 * - lockWaiting: request ko pakadta hai; koi aur jawab de chuka ho to error
 * - states: orders ka haal guest ke samajhne layak banata hai
 * - linesOf: saved order ki lines deta hai
 * - codeUrl: QR ke andar jaane wala link banata hai
 */

import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  outletSettings,
  type QrLine,
  type QrOrderState,
  type QrRequest,
  type QrVisit,
  type TableCallNotice,
} from '@pos/shared';
import { Prisma } from '@prisma/client';
import { isUUID } from 'class-validator';
import { randomBytes, randomUUID } from 'crypto';
import { AuthUser } from '../auth/decorators';
import { BusinessService } from '../business/business.service';
import { canAccessOutlet } from '../common/access';
import { EventsService } from '../events/events.service';
import { OrdersService } from '../orders/orders.service';
import { PosMenuService } from '../orders/pos-menu.service';
import { PrismaService } from '../prisma/prisma.service';
import { GuestCallDto, GuestOrderDto } from './dto';

/** After this nobody is coming; the guest is told to call someone. */
const EXPIRES_AFTER = 30 * 60_000;
const MAX_WAITING_PER_TABLE = 5;
const MAX_WAITING_PER_GUEST = 2;
/** Per table in ten minutes, so a bored guest cannot keep the bell ringing. */
const MAX_CALLS = 8;
/** How long a phone keeps seeing the table's bill, also after it is paid. */
const VISIT = 6 * 60 * 60_000;
const PAID_SHOWN = 30 * 60_000;
/** A full restaurant scanning at once reads the menu from here, not the database. */
const MENU_CACHE = 20_000;

type Menu = Awaited<ReturnType<PosMenuService['build']>>;
type Tx = Prisma.TransactionClient;

const newToken = () => randomBytes(16).toString('base64url');
const freshSince = () => new Date(Date.now() - EXPIRES_AFTER);

@Injectable()
export class QrService {
  private readonly menus = new Map<string, { menu: Menu; until: number }>();

  constructor(
    private prisma: PrismaService,
    private business: BusinessService,
    private orders: OrdersService,
    private posMenu: PosMenuService,
    private events: EventsService,
  ) {}

  // ---- guests ----------------------------------------------------------------

  async menu(token: string) {
    const { table, outlet, accepting } = await this.findTable(token);
    const settings = outletSettings(outlet.settings);

    const cached = this.menus.get(outlet.id);
    let menu = cached && cached.until > Date.now() ? cached.menu : undefined;
    if (!menu) {
      menu = await this.posMenu.build(outlet);
      if (this.menus.size >= 200) this.menus.clear();
      this.menus.set(outlet.id, { menu, until: Date.now() + MENU_CACHE });
    }

    // only what a printed menu would show
    return {
      outlet: {
        name: outlet.name,
        priceIncludesTax: outlet.priceIncludesTax,
        serviceChargePercent: settings.serviceChargePercent,
        serviceChargeTaxed: settings.serviceChargeTaxed,
      },
      table: { name: table.name },
      accepting,
      categories: menu.categories,
      items: menu.items.map((item) => ({
        ...item,
        shortCode: null,
        prices: item.prices.filter((p) => p.orderType === 'DINE_IN'),
      })),
    };
  }

  async order(token: string, dto: GuestOrderDto): Promise<QrOrderState> {
    const { table, outlet, accepting } = await this.findTable(token);

    // the phone sends again when it did not hear back
    const sent = await this.prisma.qrOrder.findUnique({ where: { id: dto.id } });
    if (sent) {
      if (sent.tableId !== table.id) throw new ConflictException('Please send the order again');
      return (await this.states([sent]))[0];
    }
    if (!accepting)
      throw new BadRequestException('QR orders are paused right now. Please ask the staff.');

    const rows = await this.orders.priceItems(
      { tenantId: outlet.tenantId, outletId: outlet.id, type: 'DINE_IN' },
      dto.items,
    );
    const items: QrLine[] = rows.map((row, i) => ({
      id: randomUUID(),
      menuItemId: row.menuItemId,
      variantId: row.variantId,
      modifierOptionIds: dto.items[i].modifierOptionIds ?? [],
      quantity: dto.items[i].quantity,
      notes: row.notes,
      name: row.itemName,
      variantName: row.variantName,
      addOns: row.options.map((o) => o.name),
      foodType: row.foodType,
      price: row.unitPrice + row.modifiersTotal,
    }));

    const created = await this.prisma.$transaction(async (tx) => {
      // one at a time per table, so the limits below cannot be raced past
      await tx.$executeRaw`SELECT 1 FROM "DiningTable" WHERE "id" = ${table.id}::uuid FOR UPDATE`;
      const waiting = await tx.qrOrder.findMany({
        where: { tableId: table.id, status: 'PENDING', createdAt: { gt: freshSince() } },
        select: { guestId: true },
      });
      if (
        waiting.length >= MAX_WAITING_PER_TABLE ||
        waiting.filter((w) => w.guestId === dto.guestId).length >= MAX_WAITING_PER_GUEST
      ) {
        throw new HttpException(
          'Your earlier order is still waiting for the staff. Please wait a moment.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      return tx.qrOrder.create({
        data: {
          id: dto.id,
          tenantId: outlet.tenantId,
          outletId: outlet.id,
          tableId: table.id,
          guestId: dto.guestId,
          guestName: dto.guestName,
          items,
        },
      });
    });

    this.events.emit({ outletId: outlet.id, type: 'qr', id: created.id });
    return (await this.states([created]))[0];
  }

  async status(token: string, ids: string[]) {
    const { table } = await this.findTable(token);
    const wanted = ids.filter((id) => isUUID(id)).slice(0, 10);
    if (!wanted.length) return [];
    // ids are random and only the phone that sent the order knows them
    return this.states(
      await this.prisma.qrOrder.findMany({
        where: { id: { in: wanted }, tableId: table.id },
        orderBy: { createdAt: 'desc' },
      }),
    );
  }

  async call(token: string, dto: GuestCallDto): Promise<QrVisit> {
    const { table, outlet } = await this.findTable(token);
    const made = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM "DiningTable" WHERE "id" = ${table.id}::uuid FOR UPDATE`;
      const recent = await tx.tableCall.findMany({
        where: { tableId: table.id, createdAt: { gt: new Date(Date.now() - 10 * 60_000) } },
        select: { kind: true, guestId: true, handledAt: true },
      });
      // tapping again while it still rings changes nothing
      if (recent.some((c) => !c.handledAt && c.kind === dto.kind && c.guestId === dto.guestId))
        return false;
      if (recent.length >= MAX_CALLS)
        throw new HttpException(
          'The staff have been called already. Please wait a moment.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      await tx.tableCall.create({
        data: {
          tenantId: outlet.tenantId,
          outletId: outlet.id,
          tableId: table.id,
          guestId: dto.guestId,
          kind: dto.kind,
        },
      });
      return true;
    });
    if (made) this.events.emit({ outletId: outlet.id, type: 'qr' });
    return this.visitAt(table.id, dto.guestId);
  }

  async visit(token: string, guestId: string): Promise<QrVisit> {
    const { table } = await this.findTable(token);
    return this.visitAt(table.id, guestId);
  }

  // ---- staff -----------------------------------------------------------------

  async waiting(user: AuthUser, outletId: string) {
    await this.business.outletFor(user, outletId);
    const [codes, rows, calls] = await Promise.all([
      this.prisma.tableQrCode.count({ where: { outletId } }),
      this.prisma.qrOrder.findMany({
        where: { outletId, status: 'PENDING', createdAt: { gt: freshSince() } },
        orderBy: { createdAt: 'asc' },
        include: { table: { select: { id: true, name: true } } },
      }),
      this.prisma.tableCall.findMany({
        where: { outletId, handledAt: null, createdAt: { gt: freshSince() } },
        orderBy: { createdAt: 'asc' },
        include: { table: { select: { id: true, name: true } } },
      }),
    ]);
    return {
      /** false until codes are made, so tills need not ask often */
      enabled: codes > 0,
      requests: rows.map((row): QrRequest => ({
        id: row.id,
        table: row.table,
        guestName: row.guestName,
        lines: linesOf(row),
        createdAt: row.createdAt.toISOString(),
      })),
      // several phones at one table asking for the same is one errand
      calls: calls
        .filter(
          (c, i) => calls.findIndex((o) => o.tableId === c.tableId && o.kind === c.kind) === i,
        )
        .map((c): TableCallNotice => ({
          id: c.id,
          kind: c.kind,
          table: c.table,
          createdAt: c.createdAt.toISOString(),
        })),
    };
  }

  async answerCall(user: AuthUser, id: string) {
    const call = await this.prisma.tableCall.findFirst({ where: { id, tenantId: user.tenantId } });
    if (!call || !canAccessOutlet(user, call.outletId))
      throw new NotFoundException('Call not found');
    const order = await this.prisma.order.findFirst({
      where: { tableId: call.tableId, status: { in: ['OPEN', 'BILLED'] } },
      select: { id: true },
    });
    await this.prisma.tableCall.updateMany({
      where: {
        tableId: call.tableId,
        kind: call.kind,
        handledAt: null,
        createdAt: { gt: freshSince() },
      },
      data: { handledAt: new Date(), handledById: user.userId, orderId: order?.id },
    });
    this.events.emit({ outletId: call.outletId, type: 'qr', id });
  }

  async accept(user: AuthUser, id: string) {
    const request = await this.findRequest(user, id);
    const result = await this.orders.addGuestItems(
      user,
      {
        outletId: request.outletId,
        tableId: request.tableId,
        guestName: request.guestName,
        items: linesOf(request).map((line) => ({
          id: line.id,
          menuItemId: line.menuItemId,
          variantId: line.variantId,
          modifierOptionIds: line.modifierOptionIds,
          quantity: line.quantity,
          notes: line.notes,
        })),
      },
      async (tx) => {
        await this.lockWaiting(tx, id);
        await tx.qrOrder.update({
          where: { id },
          data: { status: 'ACCEPTED', handledById: user.userId, handledAt: new Date() },
        });
      },
      (tx, orderId) => tx.qrOrder.update({ where: { id }, data: { orderId } }),
    );
    this.events.emit({ outletId: request.outletId, type: 'qr', id });
    const { settings } = await this.business.outletFor(user, request.outletId);
    return { ...result, printKot: outletSettings(settings).printKot };
  }

  async reject(user: AuthUser, id: string, reason: string) {
    const request = await this.findRequest(user, id);
    await this.prisma.$transaction(async (tx) => {
      await this.lockWaiting(tx, id);
      await tx.qrOrder.update({
        where: { id },
        data: {
          status: 'REJECTED',
          rejectReason: reason,
          handledById: user.userId,
          handledAt: new Date(),
        },
      });
    });
    this.events.emit({ outletId: request.outletId, type: 'qr', id });
  }

  // ---- codes -----------------------------------------------------------------

  async codes(user: AuthUser, outletId: string) {
    await this.business.outletFor(user, outletId);
    const tables = await this.prisma.diningTable.findMany({
      where: { outletId, isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      select: { id: true, qrCode: { select: { id: true } } },
    });
    const made = await this.prisma.tableQrCode.createMany({
      data: tables
        .filter((t) => !t.qrCode)
        .map((t) => ({ tenantId: user.tenantId, outletId, tableId: t.id, token: newToken() })),
      // two managers pressing the button together
      skipDuplicates: true,
    });
    // screens opened before the first code start watching for orders
    if (made.count) this.events.emit({ outletId, type: 'qr' });
    const codes = await this.prisma.tableQrCode.findMany({
      where: { outletId, table: { isActive: true } },
      select: { token: true, table: { select: { id: true, name: true, areaId: true } } },
    });
    const order = new Map(tables.map((t, i) => [t.id, i]));
    return codes
      .sort((a, b) => order.get(a.table.id)! - order.get(b.table.id)!)
      .map(({ token, table }) => ({ table, url: codeUrl(token) }));
  }

  async replaceCode(user: AuthUser, tableId: string) {
    const code = await this.prisma.tableQrCode.findFirst({
      where: { tableId, tenantId: user.tenantId },
    });
    if (!code || !canAccessOutlet(user, code.outletId))
      throw new NotFoundException('This table has no QR code yet');
    const { token } = await this.prisma.tableQrCode.update({
      where: { id: code.id },
      data: { token: newToken() },
    });
    return { url: codeUrl(token) };
  }

  // ---- internals -------------------------------------------------------------

  private async findTable(token: string) {
    const code = /^[\w-]{22}$/.test(token)
      ? await this.prisma.tableQrCode.findUnique({
          where: { token },
          include: { table: { include: { outlet: { include: { tenant: true } } } } },
        })
      : null;
    const table = code?.table;
    const outlet = table?.outlet;
    if (
      !table?.isActive ||
      !outlet?.isActive ||
      outlet.deletedAt ||
      outlet.tenant.deletedAt ||
      ['SUSPENDED', 'CANCELLED'].includes(outlet.tenant.status)
    ) {
      throw new NotFoundException('This QR code is no longer in use. Please ask the staff.');
    }
    return { table, outlet, accepting: outletSettings(outlet.settings).qrOrders };
  }

  private async visitAt(tableId: string, guestId: string): Promise<QrVisit> {
    const [calls, order] = await Promise.all([
      this.prisma.tableCall.findMany({
        where: { tableId, guestId, createdAt: { gt: freshSince() } },
        orderBy: { createdAt: 'asc' },
        select: { kind: true, handledAt: true },
      }),
      this.billFor(tableId, guestId),
    ]);
    const justNow = Date.now() - 5 * 60_000;
    const visit: QrVisit = { calls: {}, bill: null };
    for (const { kind, handledAt } of calls) {
      if (!handledAt) visit.calls[kind] = 'WAITING';
      else if (handledAt.getTime() > justNow) visit.calls[kind] = 'SEEN';
      else delete visit.calls[kind];
    }
    if (order) {
      visit.bill = {
        number: order.invoices[0]?.invoiceNo ?? `#${order.orderNo}`,
        lines: order.items.map((i) => ({
          name: i.itemName,
          variantName: i.variantName,
          quantity: Number(i.quantity),
          // before tax, as on the printed bill
          total: (Number(i.unitPrice) + Number(i.modifiersTotal)) * Number(i.quantity),
        })),
        subtotal: Number(order.subtotal),
        discount: Number(order.discountTotal),
        serviceCharge: Number(order.serviceCharge),
        tax: Number(order.taxTotal),
        roundOff: Number(order.roundOff),
        total: Number(order.grandTotal),
        paid: order.status === 'PAID',
      };
    }
    return visit;
  }

  /**
   * The code stays on the table, so an earlier guest still has it. A phone sees
   * the bill only when staff accepted an order from it, or answered its request
   * for the bill, during this same order.
   */
  private async billFor(tableId: string, guestId: string) {
    const since = new Date(Date.now() - VISIT);
    const where = { tableId, guestId, orderId: { not: null }, createdAt: { gt: since } };
    const [asked, called] = await Promise.all([
      this.prisma.qrOrder.findMany({
        where: { ...where, status: 'ACCEPTED' },
        select: { orderId: true },
      }),
      this.prisma.tableCall.findMany({
        where: { ...where, kind: 'BILL', handledAt: { not: null } },
        select: { orderId: true },
      }),
    ]);
    const ids = [...new Set([...asked, ...called].map((r) => r.orderId!))];
    if (!ids.length) return null;
    return this.prisma.order.findFirst({
      where: {
        id: { in: ids },
        OR: [
          { status: 'BILLED' },
          { status: 'PAID', closedAt: { gt: new Date(Date.now() - PAID_SHOWN) } },
        ],
      },
      orderBy: { openedAt: 'desc' },
      include: {
        items: { where: { status: { not: 'CANCELLED' } }, orderBy: { createdAt: 'asc' } },
        invoices: { where: { status: 'ISSUED' }, select: { invoiceNo: true } },
      },
    });
  }

  private async findRequest(user: AuthUser, id: string) {
    const request = await this.prisma.qrOrder.findFirst({ where: { id, tenantId: user.tenantId } });
    if (!request || !canAccessOutlet(user, request.outletId))
      throw new NotFoundException('QR order not found');
    return request;
  }

  /** Holds the request, and refuses when someone else has already answered it. */
  private async lockWaiting(tx: Tx, id: string) {
    await tx.$executeRaw`SELECT 1 FROM "QrOrder" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const { status, createdAt } = await tx.qrOrder.findUniqueOrThrow({ where: { id } });
    if (status !== 'PENDING')
      throw new ConflictException(
        `Someone has already ${status === 'ACCEPTED' ? 'accepted' : 'rejected'} this order`,
      );
    if (createdAt <= freshSince())
      throw new ConflictException('This order is too old. Please ask the guest again.');
  }

  private async states(
    rows: {
      id: string;
      status: 'PENDING' | 'ACCEPTED' | 'REJECTED';
      items: Prisma.JsonValue;
      orderId: string | null;
      rejectReason: string | null;
      createdAt: Date;
    }[],
  ): Promise<QrOrderState[]> {
    const orderIds = rows.flatMap((r) => r.orderId ?? []);
    const orders = orderIds.length
      ? await this.prisma.order.findMany({
          where: { id: { in: orderIds } },
          select: { id: true, status: true, items: { select: { id: true, status: true } } },
        })
      : [];
    return rows.map((row) => {
      const order = orders.find((o) => o.id === row.orderId);
      return {
        id: row.id,
        status: row.status === 'PENDING' && row.createdAt <= freshSince() ? 'EXPIRED' : row.status,
        reason: row.rejectReason,
        createdAt: row.createdAt.toISOString(),
        closed: Boolean(order && !['OPEN', 'BILLED'].includes(order.status)),
        lines: linesOf(row).map((line) => ({
          name: line.name,
          variantName: line.variantName,
          quantity: line.quantity,
          status: order?.items.find((i) => i.id === line.id)?.status ?? 'PENDING',
        })),
      };
    });
  }
}

const linesOf = (row: { items: Prisma.JsonValue }) => row.items as unknown as QrLine[];

// a page with the code in the query stays one static file, whatever the code is
const codeUrl = (token: string) =>
  new URL(`/t?c=${token}`, process.env.WEB_URL || 'http://localhost:3000').href;
