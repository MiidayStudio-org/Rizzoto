-- YEH FILE KYA KARTI HAI: Order mein ek naya khaana jodta hai: guest ne service charge se mana kiya ya
-- nahi. Purana data nahi badalta.

-- A guest may decline the service charge on their bill.
ALTER TABLE "Order" ADD COLUMN "serviceChargeWaived" BOOLEAN NOT NULL DEFAULT false;
