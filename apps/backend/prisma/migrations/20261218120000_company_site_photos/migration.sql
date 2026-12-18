-- D-E15-3 (PO 2026-12-18): pozele de pe site-ul firmei — adresa + acordul firmei si pozele aduse, in asteptarea alegerii.
-- Expand: doar obiecte noi, fara backfill; codul vechi nu le citeste.
-- Rollback: DROP TABLE company_site_photos, company_site_sources; DROP TYPE company_site_photo_status, company_site_import_status;
--   DELETE FROM system_settings WHERE key = 'company_site_photos_enabled'; (fisierele COMPANY_SITE_PHOTO din attachments se sterg separat)

-- CreateEnum
CREATE TYPE "company_site_import_status" AS ENUM ('QUEUED', 'DONE', 'FAILED');

-- CreateEnum
CREATE TYPE "company_site_photo_status" AS ENUM ('NEW', 'ADDED', 'DISMISSED');

-- CreateTable
CREATE TABLE "company_site_sources" (
    "company_id" TEXT NOT NULL,
    "website_url" VARCHAR(300) NOT NULL,
    "consent_at" TIMESTAMPTZ,
    "consent_user_id" TEXT,
    "consent_version" VARCHAR(20),
    "status" "company_site_import_status",
    "failure" VARCHAR(40),
    "requested_at" TIMESTAMPTZ,
    "last_run_at" TIMESTAMPTZ,
    "last_added" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "company_site_sources_pkey" PRIMARY KEY ("company_id")
);

-- CreateTable
CREATE TABLE "company_site_photos" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "source_url" VARCHAR(2000) NOT NULL,
    "content_hash" CHAR(64) NOT NULL,
    "attachment_id" TEXT,
    "status" "company_site_photo_status" NOT NULL DEFAULT 'NEW',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "company_site_photos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "company_site_photos_attachment_id_key" ON "company_site_photos"("attachment_id");

-- CreateIndex
CREATE INDEX "company_site_photos_company_id_status_idx" ON "company_site_photos"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "company_site_photos_company_id_content_hash_key" ON "company_site_photos"("company_id", "content_hash");

-- AddForeignKey
ALTER TABLE "company_site_sources" ADD CONSTRAINT "company_site_sources_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_site_photos" ADD CONSTRAINT "company_site_photos_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- acordul e intreg sau deloc: data, persoana si versiunea textului merg impreuna
ALTER TABLE "company_site_sources" ADD CONSTRAINT "company_site_sources_consent_complete"
  CHECK (("consent_at" IS NULL) = ("consent_version" IS NULL) AND ("consent_at" IS NULL) = ("consent_user_id" IS NULL));

-- oprit implicit (D-E15-3): se porneste din Admin doar dupa actualizarea Termenilor pentru firme
INSERT INTO "system_settings" ("key", "value", "updated_at") VALUES ('company_site_photos_enabled', 'false', now()) ON CONFLICT ("key") DO NOTHING;
