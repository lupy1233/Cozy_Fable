-- Ofertare Rapida v3, OR-4 felia 2b (docs/20 OR-4 livrabilul 4; D-OR-26, D-OR-27, D-OR-28).
-- 1) setarea firmei „angajatii obisnuiti vad costurile” (D-OR-26): pornita implicit; firmele existente o primesc pornita
--    (PO, 2026-12-12: „Da, ca implicit”).
-- 2) documentele generate din versiunile inghetate (quoting_documents), cu fisierul ca atasament QUOTING_PROJECT.
-- Strict aditiv: o coloana noua cu valoare implicita si un tabel nou (blue/green safe; imaginea veche le ignora).
--
-- Rollback:
--   1) redeploy imaginea anterioara;
--   2) DELETE FROM "attachments" WHERE "entity_type" = 'QUOTING_PROJECT'; (fisierele din storage: prefixul quoting_project/)
--   3) DROP TABLE "quoting_documents";
--   4) ALTER TABLE "companies" DROP COLUMN "quoting_managed_see_costs";
--   5) DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261212120000_ofertare_or4_2b_documents';

-- AlterTable
ALTER TABLE "companies" ADD COLUMN "quoting_managed_see_costs" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "quoting_documents" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "version_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "attachment_id" TEXT NOT NULL,
    "with_costs" BOOLEAN NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "quoting_documents_pkey" PRIMARY KEY ("id"),
    -- felurile din QUOTING_DOCUMENT_KINDS (packages/shared/src/quoting.schemas.ts); doar necesarul cu preturi are costuri
    CONSTRAINT "quoting_documents_kind_check" CHECK ("kind" IN ('offer_pdf', 'cut_list_csv', 'cutting_plan_pdf', 'labels_pdf', 'supplier_needs_csv', 'supplier_needs_priced_csv')),
    CONSTRAINT "quoting_documents_with_costs_check" CHECK ("with_costs" = ("kind" = 'supplier_needs_priced_csv'))
);

-- CreateIndex
CREATE UNIQUE INDEX "quoting_documents_attachment_id_key" ON "quoting_documents"("attachment_id");

-- CreateIndex
CREATE INDEX "quoting_documents_project_id_idx" ON "quoting_documents"("project_id");

-- CreateIndex
CREATE UNIQUE INDEX "quoting_documents_version_id_kind_key" ON "quoting_documents"("version_id", "kind");

-- AddForeignKey
ALTER TABLE "quoting_documents" ADD CONSTRAINT "quoting_documents_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "quoting_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quoting_documents" ADD CONSTRAINT "quoting_documents_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "quoting_project_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quoting_documents" ADD CONSTRAINT "quoting_documents_attachment_id_fkey" FOREIGN KEY ("attachment_id") REFERENCES "attachments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
