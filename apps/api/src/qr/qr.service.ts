import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { outletSettings, type QrLine, type QrOrderState, type QrRequest } from '@pos/shared';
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
import { GuestOrderDto } from './dto';

/** After this nobody is coming; the guest is told to call someone. */
const EXPIRES_AFTER = 30 * 60_000;
const MAX_WAITING_PER_TABLE = 5;
const MAX_WAITING_PER_GUEST = 2;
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

  // ---- staff -----------------------------------------------------------------

  async waiting(user: AuthUser, outletId: string) {
    await this.business.outletFor(user, outletId);
    const [codes, rows] = await Promise.all([
      this.prisma.tableQrCode.count({ where: { outletId } }),
      this.prisma.qrOrder.findMany({
        where: { outletId, status: 'PENDING', createdAt: { gt: freshSince() } },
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
    };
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
