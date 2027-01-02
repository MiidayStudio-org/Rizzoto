/*
 * YEH FILE KYA KARTI HAI: API ka main module. Saare modules (orders, menu, staff, hotel...) ko jodta
 *   hai aur login guard, rate limit aur error filter poori API par lagata hai.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - class AppModule: poori API ko ek saath baandhta hai
 */

import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuditModule } from './audit/audit.module';
import { AuthGuard } from './auth/auth.guard';
import { AuthModule } from './auth/auth.module';
import { BusinessModule } from './business/business.module';
import { validateEnv } from './config';
import { CustomersModule } from './customers/customers.module';
import { DevicesModule } from './devices/devices.module';
import { EventsModule } from './events/events.module';
import { HealthModule } from './health/health.module';
import { InventoryModule } from './inventory/inventory.module';
import { KitchenModule } from './kitchen/kitchen.module';
import { MailModule } from './mail/mail.module';
import { MenuModule } from './menu/menu.module';
import { OnboardingModule } from './onboarding/onboarding.module';
import { OrdersModule } from './orders/orders.module';
import { PrismaModule } from './prisma/prisma.module';
import { PmsModule } from './pms/pms.module';
import { QrModule } from './qr/qr.module';
import { ReportsModule } from './reports/reports.module';
import { ShiftsModule } from './shifts/shifts.module';
import { StaffModule } from './staff/staff.module';
import { TablesModule } from './tables/tables.module';
import { WhatsappModule } from './whatsapp/whatsapp.module';
import { WorkerRateLimitStorage } from './platform/rate-limit';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnv,
      ignoreEnvFile: process.env.RIZZOTO_RUNTIME === 'workers',
    }),
    ThrottlerModule.forRoot({
      throttlers: [{ ttl: 60_000, limit: 600 }],
      ...(process.env.RIZZOTO_RUNTIME === 'workers' && { storage: new WorkerRateLimitStorage() }),
    }),
    ...(process.env.RIZZOTO_RUNTIME === 'workers' ? [] : [ScheduleModule.forRoot()]),
    PrismaModule,
    PmsModule,
    MailModule,
    WhatsappModule,
    EventsModule,
    AuditModule,
    AuthModule,
    OnboardingModule,
    BusinessModule,
    StaffModule,
    MenuModule,
    TablesModule,
    InventoryModule,
    OrdersModule,
    QrModule,
    KitchenModule,
    ShiftsModule,
    CustomersModule,
    ReportsModule,
    DevicesModule,
    HealthModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
})
export class AppModule {}
