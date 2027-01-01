-- CreateEnum
CREATE TYPE "QrOrderStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REJECTED');

-- CreateTable
CREATE TABLE "TableQrCode" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "outletId" UUID NOT NULL,
    "tableId" UUID NOT NULL,
    "token" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TableQrCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QrOrder" (
    "id" UUID NOT NULL,
    "tenantId" UUID NOT NULL,
    "outletId" UUID NOT NULL,
    "tableId" UUID NOT NULL,
    "status" "QrOrderStatus" NOT NULL DEFAULT 'PENDING',
    "guestId" UUID NOT NULL,
    "guestName" TEXT,
    "items" JSONB NOT NULL,
    "orderId" UUID,
    "handledById" UUID,
    "handledAt" TIMESTAMP(3),
    "rejectReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QrOrder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TableQrCode_tableId_key" ON "TableQrCode"("tableId");

-- CreateIndex
CREATE UNIQUE INDEX "TableQrCode_token_key" ON "TableQrCode"("token");

-- CreateIndex
CREATE INDEX "TableQrCode_outletId_idx" ON "TableQrCode"("outletId");

-- CreateIndex
CREATE INDEX "QrOrder_outletId_status_createdAt_idx" ON "QrOrder"("outletId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "QrOrder_tableId_status_idx" ON "QrOrder"("tableId", "status");

-- CreateIndex
CREATE INDEX "QrOrder_createdAt_idx" ON "QrOrder"("createdAt");

-- AddForeignKey
ALTER TABLE "TableQrCode" ADD CONSTRAINT "TableQrCode_tableId_fkey" FOREIGN KEY ("tableId") REFERENCES "DiningTable"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QrOrder" ADD CONSTRAINT "QrOrder_tableId_fkey" FOREIGN KEY ("tableId") REFERENCES "DiningTable"("id") ON DELETE CASCADE ON UPDATE CASCADE;

