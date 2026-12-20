-- EMRD's monthly fuel-price memos as the Pi reads them, for the CMS fuel card.
--
-- "confirmed": a memo that keeps the prices already held unchanged for its
-- month, every figure restated and equal. "held": a fuel-price notice, or a
-- change on BPC's page, that a person must read; the card says it is waiting.
-- "cleared": a held row that no longer applies.
--
-- Additive: a new table, nothing existing is touched. Written by the Pi
-- (scripts/ingest-emrd-fuel.ts); read by the card's server action. Row level
-- security is on with no policy: only the server's own connection reads it.

CREATE TABLE IF NOT EXISTS "FuelPriceNotice" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "month" TEXT,
    "memoNo" TEXT,
    "issuedOn" DATE NOT NULL,
    "effectiveFrom" DATE NOT NULL,
    "diesel" DECIMAL(8,2),
    "octane" DECIMAL(8,2),
    "petrol" DECIMAL(8,2),
    "kerosene" DECIMAL(8,2),
    "reason" TEXT,
    "sha256" TEXT,
    "bpcAgreed" BOOLEAN,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "checkedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FuelPriceNotice_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "FuelPriceNotice_key_key" ON "FuelPriceNotice"("key");

ALTER TABLE "FuelPriceNotice" ENABLE ROW LEVEL SECURITY;
