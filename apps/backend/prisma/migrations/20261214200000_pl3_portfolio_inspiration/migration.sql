-- PL-3 (docs/20 §PL-3, D-OR-36): firmele cu PORTFOLIO_INSPIRATION trimit lucrari din portofoliu in Caietul de idei; adminul le aproba.
-- Pozele existente raman ADMIN (neschimbate, fara legatura cu planul).
-- CreateEnum
CREATE TYPE "inspiration_photo_source" AS ENUM ('ADMIN', 'COMPANY');

-- CreateEnum
CREATE TYPE "inspiration_review_status" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- AlterTable
ALTER TABLE "inspiration_photos" ADD COLUMN     "portfolio_item_id" TEXT,
ADD COLUMN     "rejection_reason" VARCHAR(300),
ADD COLUMN     "review_status" "inspiration_review_status",
ADD COLUMN     "reviewed_at" TIMESTAMPTZ,
ADD COLUMN     "source" "inspiration_photo_source" NOT NULL DEFAULT 'ADMIN',
ADD COLUMN     "submitted_at" TIMESTAMPTZ;

-- CreateIndex
CREATE UNIQUE INDEX "inspiration_photos_portfolio_item_id_key" ON "inspiration_photos"("portfolio_item_id");

-- CreateIndex
CREATE INDEX "inspiration_photos_source_review_status_idx" ON "inspiration_photos"("source", "review_status");

-- AddForeignKey
ALTER TABLE "inspiration_photos" ADD CONSTRAINT "inspiration_photos_portfolio_item_id_fkey" FOREIGN KEY ("portfolio_item_id") REFERENCES "company_portfolio_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- o poza trimisa de firma are mereu o stare de verificare; una din Admin nu are
ALTER TABLE "inspiration_photos" ADD CONSTRAINT "inspiration_photos_review_status_check"
  CHECK (("source" = 'COMPANY' AND "review_status" IS NOT NULL) OR ("source" = 'ADMIN' AND "review_status" IS NULL));

-- Rollback: redeploy imaginea anterioara; apoi
--   UPDATE "inspiration_photos" SET "deleted_at" = now(), "published" = false WHERE "source" = 'COMPANY' AND "deleted_at" IS NULL;
--   ALTER TABLE "inspiration_photos" DROP CONSTRAINT "inspiration_photos_review_status_check";
--   ALTER TABLE "inspiration_photos" DROP CONSTRAINT "inspiration_photos_portfolio_item_id_fkey";
--   DROP INDEX "inspiration_photos_source_review_status_idx"; DROP INDEX "inspiration_photos_portfolio_item_id_key";
--   ALTER TABLE "inspiration_photos" DROP COLUMN "portfolio_item_id", DROP COLUMN "rejection_reason", DROP COLUMN "review_status",
--     DROP COLUMN "reviewed_at", DROP COLUMN "source", DROP COLUMN "submitted_at";
--   DROP TYPE "inspiration_review_status"; DROP TYPE "inspiration_photo_source";
