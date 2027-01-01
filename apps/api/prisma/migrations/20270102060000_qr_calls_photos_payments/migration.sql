-- CreateEnum
CREATE TYPE "TableCallKind" AS ENUM ('WAITER', 'BILL');

-- CreateEnum
CREATE TYPE "OnlinePaymentStatus" AS ENUM ('CREATED', 'PAID', 'UNAPPLIED', 'HANDLED');

-- CreateTable
CREATE TABLE "TableCall" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "outletId" UUID NOT NULL,
    "tableId" UUID NOT NULL,
    "guestId" UUID NOT NULL,
    "kind" "TableCallKind" NOT NULL,
    "orderId" UUID,
    "handledById" UUID,
    "handledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TableCall_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MenuPhoto" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "menuItemId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MenuPhoto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OnlinePaymentAccount" (
    "outletId" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "keyId" TEXT NOT NULL,
    "secret" TEXT NOT NULL,
    "updatedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OnlinePaymentAccount_pkey" PRIMARY KEY ("outletId")
);

-- CreateTable
CREATE TABLE "OnlinePayment" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "outletId" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "tableName" TEXT NOT NULL,
    "keyId" TEXT NOT NULL,
    "providerOrderId" TEXT NOT NULL,
    "providerPaymentId" TEXT,
    "method" TEXT,
    "amount" DECIMAL(12,2) NOT NULL,
    "status" "OnlinePaymentStatus" NOT NULL DEFAULT 'CREATED',
    "problem" TEXT,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paidAt" TIMESTAMP(3),
    "seenAt" TIMESTAMP(3),
    "handledById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OnlinePayment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TableCall_outletId_handledAt_createdAt_idx" ON "TableCall"("outletId", "handledAt", "createdAt");

-- CreateIndex
CREATE INDEX "TableCall_tableId_createdAt_idx" ON "TableCall"("tableId", "createdAt");

-- CreateIndex
CREATE INDEX "TableCall_createdAt_idx" ON "TableCall"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "MenuPhoto_menuItemId_key" ON "MenuPhoto"("menuItemId");

-- CreateIndex
CREATE UNIQUE INDEX "OnlinePayment_providerOrderId_key" ON "OnlinePayment"("providerOrderId");

-- CreateIndex
CREATE INDEX "OnlinePayment_outletId_status_createdAt_idx" ON "OnlinePayment"("outletId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "OnlinePayment_orderId_idx" ON "OnlinePayment"("orderId");

-- AddForeignKey
ALTER TABLE "TableCall" ADD CONSTRAINT "TableCall_tableId_fkey" FOREIGN KEY ("tableId") REFERENCES "DiningTable"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MenuPhoto" ADD CONSTRAINT "MenuPhoto_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "MenuItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

