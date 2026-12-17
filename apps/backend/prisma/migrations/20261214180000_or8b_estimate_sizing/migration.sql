-- OR-8b (docs/20 §OR-8, D-OR-20 / D-OR-21): estimarea inlocuieste punctajul, dintr-un comutator in Admin (oprit implicit).
-- Cererile existente raman pe scor (SCORE) si pe zilele de azi (sla_working_days NULL = SLA_DAYS[project_size]).
CREATE TYPE "RequestSizingSource" AS ENUM ('SCORE', 'ESTIMATE');
ALTER TABLE "requests" ADD COLUMN "sizing_source" "RequestSizingSource" NOT NULL DEFAULT 'SCORE';
ALTER TABLE "requests" ADD COLUMN "sla_working_days" INTEGER;
ALTER TABLE "requests" ADD CONSTRAINT "requests_sla_working_days_check" CHECK ("sla_working_days" IS NULL OR "sla_working_days" BETWEEN 1 AND 30);

-- setarile (cheile trebuie sa existe ca sa poata fi schimbate din Admin); comutatoarele oprite; pragurile implicite derivate din
-- orele estimate pe cererile demo (raspunsul PO din 2026-12-14: marimea din timpul de lucru, creditele din valoare la credit_value_ron);
-- PO le ajusteaza pe productie din raportul din Admin
INSERT INTO "system_settings" ("key", "value", "updated_at") VALUES ('sizing_source', 'SCORE', now()) ON CONFLICT ("key") DO NOTHING;
INSERT INTO "system_settings" ("key", "value", "updated_at") VALUES ('estimate_size_medium_min_hours', '10', now()) ON CONFLICT ("key") DO NOTHING;
INSERT INTO "system_settings" ("key", "value", "updated_at") VALUES ('estimate_size_large_min_hours', '20', now()) ON CONFLICT ("key") DO NOTHING;
INSERT INTO "system_settings" ("key", "value", "updated_at") VALUES ('estimate_sla_days_small', '3', now()) ON CONFLICT ("key") DO NOTHING;
INSERT INTO "system_settings" ("key", "value", "updated_at") VALUES ('estimate_sla_days_medium', '3', now()) ON CONFLICT ("key") DO NOTHING;
INSERT INTO "system_settings" ("key", "value", "updated_at") VALUES ('estimate_sla_days_large', '5', now()) ON CONFLICT ("key") DO NOTHING;
INSERT INTO "system_settings" ("key", "value", "updated_at") VALUES ('client_price_range_enabled', 'false', now()) ON CONFLICT ("key") DO NOTHING;

-- Rollback: redeploy imaginea anterioara; apoi
--   DELETE FROM "system_settings" WHERE "key" IN ('sizing_source','estimate_size_medium_min_hours','estimate_size_large_min_hours',
--     'estimate_sla_days_small','estimate_sla_days_medium','estimate_sla_days_large','client_price_range_enabled');
--   ALTER TABLE "requests" DROP CONSTRAINT "requests_sla_working_days_check";
--   ALTER TABLE "requests" DROP COLUMN "sla_working_days"; ALTER TABLE "requests" DROP COLUMN "sizing_source"; DROP TYPE "RequestSizingSource";
-- Atentie: cererile publicate cu ESTIMATE isi pastreaza credit_cost / project_size (inghetate); doar zilele lor revin la SLA_DAYS.
