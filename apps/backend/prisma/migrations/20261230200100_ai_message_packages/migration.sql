-- D-OR-41 (PO 2026-12-30): pachetele de mesaje AI — ce se vinde, soldul firmei si registrul lui. Mesajele cumparate se folosesc dupa
-- limita lunara a planului (company_feature_usage). Expand: doar obiecte noi si coloane fara valoare obligatorie; codul vechi nu le citeste.
--
-- Rollback (doar cat timp nu s-a vandut niciun pachet; vezi si 20261230200000):
--   1) redeploy imaginea anterioara;
--   2) DROP TABLE "ai_message_transactions", "company_ai_wallets", "ai_message_packages"; DROP TYPE "ai_message_transaction_type";
--   3) ALTER TABLE "mock_billing_orders" DROP COLUMN "ai_message_package_id", DROP COLUMN "ai_messages";
--   4) DELETE FROM "system_settings" WHERE "key" = 'ai_sketch_read_messages';
--   5) DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261230200100_ai_message_packages';

-- CreateEnum
CREATE TYPE "ai_message_transaction_type" AS ENUM ('PURCHASE', 'USE', 'REFUND');

-- AlterTable
ALTER TABLE "mock_billing_orders" ADD COLUMN "ai_message_package_id" TEXT,
ADD COLUMN "ai_messages" INTEGER;

-- CreateTable
CREATE TABLE "ai_message_packages" (
    "id" TEXT NOT NULL,
    "messages" INTEGER NOT NULL,
    "price_ron" INTEGER NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "ai_message_packages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "company_ai_wallets" (
    "company_id" TEXT NOT NULL,
    "balance" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "company_ai_wallets_pkey" PRIMARY KEY ("company_id")
);

-- CreateTable
CREATE TABLE "ai_message_transactions" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "type" "ai_message_transaction_type" NOT NULL,
    "amount" INTEGER NOT NULL,
    "feature_key" TEXT,
    "order_id" TEXT,
    "usage_id" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_message_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ai_message_transactions_order_id_key" ON "ai_message_transactions"("order_id");

-- CreateIndex
CREATE INDEX "ai_message_transactions_company_id_created_at_idx" ON "ai_message_transactions"("company_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "ai_message_transactions_usage_id_type_key" ON "ai_message_transactions"("usage_id", "type");

-- AddForeignKey
ALTER TABLE "company_ai_wallets" ADD CONSTRAINT "company_ai_wallets_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_message_transactions" ADD CONSTRAINT "ai_message_transactions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Plase de siguranta (ca 20260823150000 la portofelul de credite): soldul nu coboara sub zero, marimile sunt pozitive, iar o miscare
-- e legata fie de o comanda (PURCHASE), fie de o folosire (USE / REFUND).
ALTER TABLE "company_ai_wallets" ADD CONSTRAINT "company_ai_wallets_balance_nonneg" CHECK ("balance" >= 0);
ALTER TABLE "ai_message_transactions" ADD CONSTRAINT "ai_message_transactions_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "ai_message_transactions" ADD CONSTRAINT "ai_message_transactions_source_check"
  CHECK (("type" = 'PURCHASE') = ("order_id" IS NOT NULL) AND ("type" = 'PURCHASE') = ("usage_id" IS NULL));
ALTER TABLE "ai_message_packages" ADD CONSTRAINT "ai_message_packages_values_positive" CHECK ("messages" > 0 AND "price_ron" > 0);

-- Trei pachete propuse, OPRITE: marimile si preturile se hotarasc in Admin -> Setari -> Abonamente si credite, unde se pun si in vanzare.
INSERT INTO "ai_message_packages" ("id", "messages", "price_ron", "is_active") VALUES
  (gen_random_uuid()::text, 50, 100, false),
  (gen_random_uuid()::text, 150, 250, false),
  (gen_random_uuid()::text, 400, 500, false);

-- cate mesaje cumparate ia o citire de schita sau o propunere din cerere (un mesaj in chatul 3D ia mereu unul)
INSERT INTO "system_settings" ("key", "value", "updated_at") VALUES ('ai_sketch_read_messages', '3', now()) ON CONFLICT ("key") DO NOTHING;
