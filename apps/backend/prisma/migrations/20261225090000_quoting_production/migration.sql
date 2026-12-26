-- Productie (docs/23): gaurirea, debitarea si fisele pentru masini, dintr-un proiect de ofertare.
-- 1) company_pricing_rules.production: regulile de gaurire ale firmei. {} = toate valorile implicite din
--    @marketplace/pricing (DEFAULT_PRODUCTION_RULES); aici sta doar ce a schimbat firma. Nu schimba niciun pret.
-- 2) doua feluri noi de documente din versiunile inghetate: fisele de productie si etichetele pieselor. Nu au costuri,
--    deci quoting_documents_with_costs_check ramane neschimbata.
-- Strict aditiv (blue/green safe): imaginea veche nu cunoaste coloana, iar scrierile ei merg mai departe (un rand nou
-- primeste {}, un rand existent isi pastreaza sectiunea); lista felurilor doar se largeste, deci randurile de azi trec.
--
-- Rollback:
--   1) redeploy imaginea anterioara;
--   2) DELETE FROM "attachments" WHERE "id" IN (SELECT "attachment_id" FROM "quoting_documents"
--        WHERE "kind" IN ('production_sheets_pdf', 'production_labels_pdf')); (documentele pleaca prin cascada; obiectele din
--        storage raman sub prefixul quoting_project/ si se sterg separat);
--   3) ALTER TABLE "quoting_documents" DROP CONSTRAINT "quoting_documents_kind_check", apoi ADD CONSTRAINT cu lista din
--        migrarea 20261212120000_ofertare_or4_2b_documents;
--   4) ALTER TABLE "company_pricing_rules" DROP COLUMN "production"; (se pierd regulile de gaurire scrise de firme)
--   5) DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261225090000_quoting_production';

-- AlterTable
ALTER TABLE "company_pricing_rules" ADD COLUMN "production" JSONB NOT NULL DEFAULT '{}'::jsonb;

-- felurile din QUOTING_DOCUMENT_KINDS (packages/shared/src/quoting.schemas.ts), cu cele doua noi la sfarsit
ALTER TABLE "quoting_documents" DROP CONSTRAINT "quoting_documents_kind_check";
ALTER TABLE "quoting_documents" ADD CONSTRAINT "quoting_documents_kind_check" CHECK ("kind" IN ('offer_pdf', 'cut_list_csv', 'cutting_plan_pdf', 'labels_pdf', 'supplier_needs_csv', 'supplier_needs_priced_csv', 'production_sheets_pdf', 'production_labels_pdf'));
