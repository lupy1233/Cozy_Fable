-- Ofertare Rapida v3, Sprint OR-3 (docs/19 §3, docs/20 OR-3; D-OR-6, D-OR-7, D-OR-10, D-OR-12).
-- 15 tabele noi (14 din docs/19 §3 + catalog_import_batches din D-OR-10) si 7 enum-uri noi.
-- Strict aditiv: nicio coloana existenta nu se schimba (blue/green safe; imaginea veche ignora tabelele).
--
-- Rollback (nimic nu depinde inca de aceste tabele in productie):
--   1) redeploy imaginea anterioara;
--   2) DROP TABLE "quoting_project_sends", "quoting_project_versions", "quoting_projects", "quoting_number_counters",
--      "quoting_templates", "company_feature_usage", "ai_usage_events", "company_role_defaults", "company_catalog_selections",
--      "company_catalog_items", "supplier_catalog_items", "catalog_import_batches", "quantity_recipes", "company_pricing_rules",
--      "catalog_roles" CASCADE;
--   3) DROP FUNCTION "quoting_project_versions_immutable"();
--   4) DROP TYPE "catalog_item_group", "catalog_item_unit", "catalog_price_status", "catalog_price_source",
--      "catalog_import_status", "quoting_project_status", "ai_usage_status";
--   5) DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261210120000_ofertare_or3_data';

-- CreateEnum
CREATE TYPE "catalog_item_group" AS ENUM ('SHEET', 'MDF_FINISHED', 'GLASS', 'EDGE_BAND', 'WORKTOP', 'HARDWARE', 'CONSUMABLE', 'SERVICE');

-- CreateEnum
CREATE TYPE "catalog_item_unit" AS ENUM ('SHEET', 'M2', 'ML', 'PIECE', 'SET', 'BAR');

-- CreateEnum
CREATE TYPE "catalog_price_status" AS ENUM ('LIST', 'ESTIMATED', 'CONFIRMED');

-- CreateEnum
CREATE TYPE "catalog_price_source" AS ENUM ('MANUAL', 'FILE_IMPORT', 'AGENT');

-- CreateEnum
CREATE TYPE "catalog_import_status" AS ENUM ('PREVIEW', 'APPLIED', 'DISCARDED');

-- CreateEnum
CREATE TYPE "quoting_project_status" AS ENUM ('DRAFT', 'SENT', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "ai_usage_status" AS ENUM ('SUCCEEDED', 'FAILED', 'REFUSED_LIMIT');

-- CreateTable
CREATE TABLE "catalog_roles" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "company_id" TEXT,
    "group" "catalog_item_group" NOT NULL,
    "name_ro" TEXT NOT NULL,
    "name_en" TEXT NOT NULL,
    "default_unit" "catalog_item_unit" NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "catalog_roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog_import_batches" (
    "id" TEXT NOT NULL,
    "company_id" TEXT,
    "source" "catalog_price_source" NOT NULL,
    "status" "catalog_import_status" NOT NULL DEFAULT 'PREVIEW',
    "file_name" TEXT,
    "rows" JSONB NOT NULL,
    "diff" JSONB NOT NULL,
    "summary" JSONB NOT NULL,
    "base_fingerprint" TEXT NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "applied_by_user_id" TEXT,
    "applied_at" TIMESTAMPTZ,
    "discarded_at" TIMESTAMPTZ,

    CONSTRAINT "catalog_import_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_catalog_items" (
    "id" TEXT NOT NULL,
    "role_code" TEXT NOT NULL,
    "group" "catalog_item_group" NOT NULL,
    "supplier_name" TEXT NOT NULL,
    "supplier_code" TEXT,
    "name_ro" TEXT NOT NULL,
    "name_en" TEXT,
    "unit" "catalog_item_unit" NOT NULL,
    "list_price" DECIMAL(12,4) NOT NULL,
    "currency" "quote_currency" NOT NULL,
    "attributes" JSONB NOT NULL DEFAULT '{}',
    "color_hex" TEXT,
    "texture_attachment_id" TEXT,
    "gloss" TEXT,
    "grain" TEXT,
    "price_status" "catalog_price_status" NOT NULL DEFAULT 'ESTIMATED',
    "price_updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "price_source" "catalog_price_source" NOT NULL DEFAULT 'MANUAL',
    "source_url" TEXT,
    "price_checked_at" TIMESTAMPTZ,
    "last_import_batch_id" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "supplier_catalog_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "company_catalog_selections" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "supplier_item_id" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "price_override" DECIMAL(12,4),
    "currency_override" "quote_currency",
    "variant_price_overrides" JSONB,
    "price_status" "catalog_price_status",
    "price_updated_at" TIMESTAMPTZ,
    "price_source" "catalog_price_source",
    "last_import_batch_id" TEXT,
    "legacy_id" TEXT,
    "position" INTEGER,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "company_catalog_selections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "company_catalog_items" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "role_code" TEXT NOT NULL,
    "group" "catalog_item_group" NOT NULL,
    "supplier_name" TEXT,
    "supplier_code" TEXT,
    "name_ro" TEXT NOT NULL,
    "name_en" TEXT,
    "unit" "catalog_item_unit" NOT NULL,
    "list_price" DECIMAL(12,4),
    "currency" "quote_currency" NOT NULL,
    "attributes" JSONB NOT NULL DEFAULT '{}',
    "color_hex" TEXT,
    "texture_attachment_id" TEXT,
    "gloss" TEXT,
    "grain" TEXT,
    "price_status" "catalog_price_status" NOT NULL DEFAULT 'ESTIMATED',
    "price_updated_at" TIMESTAMPTZ,
    "price_source" "catalog_price_source" NOT NULL DEFAULT 'MANUAL',
    "source_url" TEXT,
    "price_checked_at" TIMESTAMPTZ,
    "last_import_batch_id" TEXT,
    "legacy_id" TEXT,
    "position" INTEGER,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "archived_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "company_catalog_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "company_role_defaults" (
    "company_id" TEXT NOT NULL,
    "role_code" TEXT NOT NULL,
    "supplier_item_id" TEXT,
    "company_item_id" TEXT,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "company_role_defaults_pkey" PRIMARY KEY ("company_id","role_code")
);

-- CreateTable
CREATE TABLE "quantity_recipes" (
    "id" TEXT NOT NULL,
    "company_id" TEXT,
    "code" TEXT NOT NULL,
    "applies_to" TEXT NOT NULL,
    "recipe_set" TEXT NOT NULL,
    "lines" JSONB NOT NULL,
    "schema_version" INTEGER NOT NULL DEFAULT 1,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "quantity_recipes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "company_pricing_rules" (
    "company_id" TEXT NOT NULL,
    "simple" JSONB NOT NULL,
    "advanced" JSONB NOT NULL,
    "labour" JSONB NOT NULL,
    "installation_transport" JSONB NOT NULL,
    "document" JSONB NOT NULL,
    "schema_version" INTEGER NOT NULL DEFAULT 1,
    "updated_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "company_pricing_rules_pkey" PRIMARY KEY ("company_id")
);

-- CreateTable
CREATE TABLE "quoting_projects" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "legacy_number" TEXT,
    "title" TEXT NOT NULL,
    "status" "quoting_project_status" NOT NULL DEFAULT 'DRAFT',
    "request_id" TEXT,
    "claim_slot_id" TEXT,
    "source_request_version" INTEGER,
    "client_name" TEXT,
    "client_email" TEXT,
    "client_phone" TEXT,
    "client_address_text" TEXT,
    "legacy_status" TEXT,
    "legacy_total" DECIMAL(12,2),
    "draft" JSONB NOT NULL,
    "draft_revision" INTEGER NOT NULL DEFAULT 0,
    "recipe_set" TEXT NOT NULL DEFAULT 'v2',
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "deleted_at" TIMESTAMPTZ,
    "anonymized_at" TIMESTAMPTZ,

    CONSTRAINT "quoting_projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quoting_project_versions" (
    "id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "version_no" INTEGER NOT NULL,
    "data" JSONB NOT NULL,
    "price_snapshot" JSONB NOT NULL,
    "result" JSONB NOT NULL,
    "engine_version" TEXT NOT NULL,
    "cost_total" DECIMAL(12,2) NOT NULL,
    "products_total" DECIMAL(12,2) NOT NULL,
    "net_total" DECIMAL(12,2) NOT NULL,
    "vat_total" DECIMAL(12,2) NOT NULL,
    "final_total" DECIMAL(12,2) NOT NULL,
    "currency" "quote_currency" NOT NULL,
    "eur_ron_rate" DECIMAL(10,4) NOT NULL,
    "eur_ron_rate_date" DATE,
    "labour_mode_priced" TEXT NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quoting_project_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quoting_project_sends" (
    "id" TEXT NOT NULL,
    "project_version_id" TEXT NOT NULL,
    "quote_id" TEXT NOT NULL,
    "quote_version_id" TEXT NOT NULL,
    "sent_by_user_id" TEXT NOT NULL,
    "sent_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quoting_project_sends_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quoting_number_counters" (
    "company_id" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "last_value" INTEGER NOT NULL,

    CONSTRAINT "quoting_number_counters_pkey" PRIMARY KEY ("company_id","year")
);

-- CreateTable
CREATE TABLE "quoting_templates" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "room_type" TEXT NOT NULL,
    "room_options" JSONB NOT NULL,
    "cabinets" JSONB NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archived_at" TIMESTAMPTZ,

    CONSTRAINT "quoting_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "company_feature_usage" (
    "company_id" TEXT NOT NULL,
    "feature_key" TEXT NOT NULL,
    "period_start" DATE NOT NULL,
    "used_count" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "company_feature_usage_pkey" PRIMARY KEY ("company_id","feature_key","period_start")
);

-- CreateTable
CREATE TABLE "ai_usage_events" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "feature_key" TEXT NOT NULL,
    "project_id" TEXT,
    "request_id" TEXT,
    "attachment_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "status" "ai_usage_status" NOT NULL,
    "input_tokens" INTEGER,
    "output_tokens" INTEGER,
    "duration_ms" INTEGER,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_usage_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "catalog_roles_company_id_code_key" ON "catalog_roles"("company_id", "code");

-- CreateIndex
CREATE INDEX "catalog_import_batches_company_id_created_at_idx" ON "catalog_import_batches"("company_id", "created_at");

-- CreateIndex
CREATE INDEX "supplier_catalog_items_role_code_idx" ON "supplier_catalog_items"("role_code");

-- CreateIndex
CREATE INDEX "supplier_catalog_items_group_is_active_idx" ON "supplier_catalog_items"("group", "is_active");

-- CreateIndex
CREATE INDEX "supplier_catalog_items_last_import_batch_id_idx" ON "supplier_catalog_items"("last_import_batch_id");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_catalog_items_supplier_name_supplier_code_key" ON "supplier_catalog_items"("supplier_name", "supplier_code");

-- CreateIndex
CREATE INDEX "company_catalog_selections_supplier_item_id_idx" ON "company_catalog_selections"("supplier_item_id");

-- CreateIndex
CREATE INDEX "company_catalog_selections_last_import_batch_id_idx" ON "company_catalog_selections"("last_import_batch_id");

-- CreateIndex
CREATE UNIQUE INDEX "company_catalog_selections_company_id_supplier_item_id_key" ON "company_catalog_selections"("company_id", "supplier_item_id");

-- CreateIndex
CREATE UNIQUE INDEX "company_catalog_selections_company_id_legacy_id_key" ON "company_catalog_selections"("company_id", "legacy_id");

-- CreateIndex
CREATE INDEX "company_catalog_items_company_id_group_idx" ON "company_catalog_items"("company_id", "group");

-- CreateIndex
CREATE INDEX "company_catalog_items_last_import_batch_id_idx" ON "company_catalog_items"("last_import_batch_id");

-- CreateIndex
CREATE UNIQUE INDEX "company_catalog_items_company_id_legacy_id_key" ON "company_catalog_items"("company_id", "legacy_id");

-- CreateIndex
CREATE INDEX "company_role_defaults_supplier_item_id_idx" ON "company_role_defaults"("supplier_item_id");

-- CreateIndex
CREATE INDEX "company_role_defaults_company_item_id_idx" ON "company_role_defaults"("company_item_id");

-- CreateIndex
CREATE UNIQUE INDEX "quantity_recipes_company_id_code_recipe_set_key" ON "quantity_recipes"("company_id", "code", "recipe_set");

-- CreateIndex
CREATE INDEX "quoting_projects_company_id_status_updated_at_idx" ON "quoting_projects"("company_id", "status", "updated_at");

-- CreateIndex
CREATE INDEX "quoting_projects_request_id_idx" ON "quoting_projects"("request_id");

-- CreateIndex
CREATE INDEX "quoting_projects_claim_slot_id_idx" ON "quoting_projects"("claim_slot_id");

-- CreateIndex
CREATE UNIQUE INDEX "quoting_projects_company_id_number_key" ON "quoting_projects"("company_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "quoting_project_versions_project_id_version_no_key" ON "quoting_project_versions"("project_id", "version_no");

-- CreateIndex
CREATE UNIQUE INDEX "quoting_project_sends_project_version_id_key" ON "quoting_project_sends"("project_version_id");

-- CreateIndex
CREATE UNIQUE INDEX "quoting_project_sends_quote_version_id_key" ON "quoting_project_sends"("quote_version_id");

-- CreateIndex
CREATE INDEX "quoting_project_sends_quote_id_idx" ON "quoting_project_sends"("quote_id");

-- CreateIndex
CREATE INDEX "quoting_templates_company_id_archived_at_idx" ON "quoting_templates"("company_id", "archived_at");

-- CreateIndex
CREATE INDEX "ai_usage_events_company_id_created_at_idx" ON "ai_usage_events"("company_id", "created_at");

-- AddForeignKey
ALTER TABLE "catalog_roles" ADD CONSTRAINT "catalog_roles_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog_import_batches" ADD CONSTRAINT "catalog_import_batches_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_catalog_items" ADD CONSTRAINT "supplier_catalog_items_last_import_batch_id_fkey" FOREIGN KEY ("last_import_batch_id") REFERENCES "catalog_import_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_catalog_selections" ADD CONSTRAINT "company_catalog_selections_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_catalog_selections" ADD CONSTRAINT "company_catalog_selections_supplier_item_id_fkey" FOREIGN KEY ("supplier_item_id") REFERENCES "supplier_catalog_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_catalog_selections" ADD CONSTRAINT "company_catalog_selections_last_import_batch_id_fkey" FOREIGN KEY ("last_import_batch_id") REFERENCES "catalog_import_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_catalog_items" ADD CONSTRAINT "company_catalog_items_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_catalog_items" ADD CONSTRAINT "company_catalog_items_last_import_batch_id_fkey" FOREIGN KEY ("last_import_batch_id") REFERENCES "catalog_import_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_role_defaults" ADD CONSTRAINT "company_role_defaults_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_role_defaults" ADD CONSTRAINT "company_role_defaults_supplier_item_id_fkey" FOREIGN KEY ("supplier_item_id") REFERENCES "supplier_catalog_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_role_defaults" ADD CONSTRAINT "company_role_defaults_company_item_id_fkey" FOREIGN KEY ("company_item_id") REFERENCES "company_catalog_items"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quantity_recipes" ADD CONSTRAINT "quantity_recipes_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_pricing_rules" ADD CONSTRAINT "company_pricing_rules_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quoting_projects" ADD CONSTRAINT "quoting_projects_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quoting_projects" ADD CONSTRAINT "quoting_projects_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quoting_projects" ADD CONSTRAINT "quoting_projects_claim_slot_id_fkey" FOREIGN KEY ("claim_slot_id") REFERENCES "claim_slots"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quoting_project_versions" ADD CONSTRAINT "quoting_project_versions_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "quoting_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quoting_project_sends" ADD CONSTRAINT "quoting_project_sends_project_version_id_fkey" FOREIGN KEY ("project_version_id") REFERENCES "quoting_project_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quoting_project_sends" ADD CONSTRAINT "quoting_project_sends_quote_id_fkey" FOREIGN KEY ("quote_id") REFERENCES "quotes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quoting_project_sends" ADD CONSTRAINT "quoting_project_sends_quote_version_id_fkey" FOREIGN KEY ("quote_version_id") REFERENCES "quote_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quoting_number_counters" ADD CONSTRAINT "quoting_number_counters_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quoting_templates" ADD CONSTRAINT "quoting_templates_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_feature_usage" ADD CONSTRAINT "company_feature_usage_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_usage_events" ADD CONSTRAINT "ai_usage_events_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------------------------
-- Ce nu poate scrie Prisma
-- ---------------------------------------------------------------------------------------------

-- §3.1 / §3.6: randurile platformei au company_id NULL; Postgres nu compara NULL-urile in UNIQUE
CREATE UNIQUE INDEX "catalog_roles_platform_code_key" ON "catalog_roles"("code") WHERE "company_id" IS NULL;
CREATE UNIQUE INDEX "quantity_recipes_platform_code_set_key" ON "quantity_recipes"("code", "recipe_set") WHERE "company_id" IS NULL;

-- §3.5: exact unul dintre articolul comun si articolul propriu
ALTER TABLE "company_role_defaults" ADD CONSTRAINT "company_role_defaults_exactly_one_item"
  CHECK (("supplier_item_id" IS NULL) <> ("company_item_id" IS NULL));

-- §3.11: contorul lunar nu scade sub 0 (restituirea are si ea podea 0 in cod)
ALTER TABLE "company_feature_usage" ADD CONSTRAINT "company_feature_usage_used_count_nonneg" CHECK ("used_count" >= 0);
ALTER TABLE "quoting_number_counters" ADD CONSTRAINT "quoting_number_counters_last_value_nonneg" CHECK ("last_value" >= 0);

-- preturile nu sunt negative
ALTER TABLE "supplier_catalog_items" ADD CONSTRAINT "supplier_catalog_items_list_price_nonneg" CHECK ("list_price" >= 0);
ALTER TABLE "company_catalog_items" ADD CONSTRAINT "company_catalog_items_list_price_nonneg" CHECK ("list_price" IS NULL OR "list_price" >= 0);
ALTER TABLE "company_catalog_selections" ADD CONSTRAINT "company_catalog_selections_price_override_nonneg" CHECK ("price_override" IS NULL OR "price_override" >= 0);

-- valorile text inchise (docs/19 §3.2, §3.6, §3.8, §3.9)
ALTER TABLE "supplier_catalog_items" ADD CONSTRAINT "supplier_catalog_items_grain_check" CHECK ("grain" IS NULL OR "grain" IN ('NONE', 'LENGTH', 'WIDTH'));
ALTER TABLE "supplier_catalog_items" ADD CONSTRAINT "supplier_catalog_items_gloss_check" CHECK ("gloss" IS NULL OR "gloss" IN ('MATTE', 'SATIN', 'GLOSS'));
ALTER TABLE "company_catalog_items" ADD CONSTRAINT "company_catalog_items_grain_check" CHECK ("grain" IS NULL OR "grain" IN ('NONE', 'LENGTH', 'WIDTH'));
ALTER TABLE "company_catalog_items" ADD CONSTRAINT "company_catalog_items_gloss_check" CHECK ("gloss" IS NULL OR "gloss" IN ('MATTE', 'SATIN', 'GLOSS'));
ALTER TABLE "quantity_recipes" ADD CONSTRAINT "quantity_recipes_recipe_set_check" CHECK ("recipe_set" IN ('v1', 'v2'));
ALTER TABLE "quoting_projects" ADD CONSTRAINT "quoting_projects_recipe_set_check" CHECK ("recipe_set" IN ('v1', 'v2'));
-- PO 2026-12-10: ofertele migrate trimise / acceptate / refuzate intra ARCHIVED cu statusul vechi pastrat
ALTER TABLE "quoting_projects" ADD CONSTRAINT "quoting_projects_legacy_status_check" CHECK ("legacy_status" IS NULL OR "legacy_status" IN ('trimisa', 'acceptata', 'refuzata'));
ALTER TABLE "quoting_project_versions" ADD CONSTRAINT "quoting_project_versions_labour_mode_check" CHECK ("labour_mode_priced" IN ('A', 'B'));

-- §3.9: versiunile inghetate nu se modifica (ca audit_logs; DELETE ramane posibil pentru stergerea firmei / curatenia demo)
CREATE OR REPLACE FUNCTION "quoting_project_versions_immutable"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'quoting_project_versions is immutable';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "quoting_project_versions_no_update"
  BEFORE UPDATE ON "quoting_project_versions"
  FOR EACH ROW EXECUTE FUNCTION "quoting_project_versions_immutable"();

-- §9.2: rolurile platformei (aceleasi coduri ca PLATFORM_ROLES din @marketplace/pricing, plus rolurile de material).
-- Numele romanesti vin din id-ul articolului de azi; adminul le poate redenumi.
INSERT INTO "catalog_roles" ("id", "code", "company_id", "group", "name_ro", "name_en", "default_unit", "is_active", "created_at", "updated_at") VALUES
  (gen_random_uuid()::text, 'HINGE', NULL, 'HARDWARE'::"catalog_item_group", 'Balama amortizare', 'HINGE', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'HINGE_PUSH', NULL, 'HARDWARE'::"catalog_item_group", 'Balama standard', 'HINGE_PUSH', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'PUSH_OPENER', NULL, 'HARDWARE'::"catalog_item_group", 'Push opener', 'PUSH_OPENER', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'HINGE_CORNER', NULL, 'HARDWARE'::"catalog_item_group", 'Balama unghi', 'HINGE_CORNER', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'HINGE_PLATE', NULL, 'HARDWARE'::"catalog_item_group", 'Placuta balama', 'HINGE_PLATE', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'DRAWER_BALL_SLIDE', NULL, 'HARDWARE'::"catalog_item_group", 'Glisiera bile', 'DRAWER_BALL_SLIDE', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'DRAWER_BOX_SYSTEM', NULL, 'HARDWARE'::"catalog_item_group", 'Tandembox', 'DRAWER_BOX_SYSTEM', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'HANDLE', NULL, 'HARDWARE'::"catalog_item_group", 'Maner', 'HANDLE', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'LEG', NULL, 'HARDWARE'::"catalog_item_group", 'Picior reglabil', 'LEG', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'LEG_SUPPORT', NULL, 'HARDWARE'::"catalog_item_group", 'Suport picior', 'LEG_SUPPORT', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'PLINTH_CLIP', NULL, 'HARDWARE'::"catalog_item_group", 'Clips plinta', 'PLINTH_CLIP', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'SHELF_SUPPORT', NULL, 'HARDWARE'::"catalog_item_group", 'Suport polita', 'SHELF_SUPPORT', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'HANGING_RAIL', NULL, 'HARDWARE'::"catalog_item_group", 'Bara haine', 'HANGING_RAIL', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'WALL_HANGER', NULL, 'HARDWARE'::"catalog_item_group", 'Agatator suspendat', 'WALL_HANGER', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'COAT_HOOK', NULL, 'HARDWARE'::"catalog_item_group", 'Agatatoare cuier', 'COAT_HOOK', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'SLIDING_DOOR_SET', NULL, 'HARDWARE'::"catalog_item_group", 'Glisante set', 'SLIDING_DOOR_SET', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'SLIDING_ROLLER', NULL, 'HARDWARE'::"catalog_item_group", 'Adoor role', 'SLIDING_ROLLER', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'SLIDING_TRACK_TOP', NULL, 'HARDWARE'::"catalog_item_group", 'Adoor sina sus', 'SLIDING_TRACK_TOP', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'SLIDING_TRACK_BOTTOM', NULL, 'HARDWARE'::"catalog_item_group", 'Adoor sina jos', 'SLIDING_TRACK_BOTTOM', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'SLIDING_DAMPER', NULL, 'HARDWARE'::"catalog_item_group", 'Adoor amortizor', 'SLIDING_DAMPER', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'SLIDING_HANDLE_PROFILE', NULL, 'HARDWARE'::"catalog_item_group", 'Adoor profil maner', 'SLIDING_HANDLE_PROFILE', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'LIFT_PISTON', NULL, 'HARDWARE'::"catalog_item_group", 'Pistoane clapeta', 'LIFT_PISTON', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'BOTTLE_PULLOUT', NULL, 'HARDWARE'::"catalog_item_group", 'Flacon jolly', 'BOTTLE_PULLOUT', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'CAROUSEL', NULL, 'HARDWARE'::"catalog_item_group", 'Polita rotativa', 'CAROUSEL', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'LED_KIT', NULL, 'HARDWARE'::"catalog_item_group", 'Kit led', 'LED_KIT', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'LED_STRIP', NULL, 'HARDWARE'::"catalog_item_group", 'Led banda', 'LED_STRIP', 'ML'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'LED_DRIVER', NULL, 'HARDWARE'::"catalog_item_group", 'Led driver', 'LED_DRIVER', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'LED_SWITCH', NULL, 'HARDWARE'::"catalog_item_group", 'Led intrerupator', 'LED_SWITCH', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'CONNECTOR_CONFIRMAT', NULL, 'CONSUMABLE'::"catalog_item_group", 'Surub confirmat', 'CONNECTOR_CONFIRMAT', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'CONNECTOR_CAP', NULL, 'CONSUMABLE'::"catalog_item_group", 'Capac surub', 'CONNECTOR_CAP', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'CONNECTOR_MINIFIX_CAM', NULL, 'CONSUMABLE'::"catalog_item_group", 'Minifix excentric', 'CONNECTOR_MINIFIX_CAM', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'CONNECTOR_MINIFIX_BOLT', NULL, 'CONSUMABLE'::"catalog_item_group", 'Minifix bolt', 'CONNECTOR_MINIFIX_BOLT', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'CONNECTOR_MINIFIX_CAP', NULL, 'CONSUMABLE'::"catalog_item_group", 'Capac minifix', 'CONNECTOR_MINIFIX_CAP', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'WOOD_SCREW_4X16', NULL, 'CONSUMABLE'::"catalog_item_group", 'Holzsurub 4x16', 'WOOD_SCREW_4X16', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'WOOD_SCREW_3X16', NULL, 'CONSUMABLE'::"catalog_item_group", 'Holzsurub 3x16', 'WOOD_SCREW_3X16', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'WOOD_DOWEL', NULL, 'CONSUMABLE'::"catalog_item_group", 'Diblu lemn', 'WOOD_DOWEL', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'PLINTH_PVC', NULL, 'CONSUMABLE'::"catalog_item_group", 'Plinta pvc', 'PLINTH_PVC', 'ML'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'WORKTOP_CUTOUT', NULL, 'CONSUMABLE'::"catalog_item_group", 'Decupaj blat', 'WORKTOP_CUTOUT', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'WORKTOP_JOINT', NULL, 'CONSUMABLE'::"catalog_item_group", 'Imbinare blat', 'WORKTOP_JOINT', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'EDGE_BAND_THIN', NULL, 'EDGE_BAND'::"catalog_item_group", 'Cant 04', 'EDGE_BAND_THIN', 'ML'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'EDGE_BAND_THICK', NULL, 'EDGE_BAND'::"catalog_item_group", 'Cant 2', 'EDGE_BAND_THICK', 'ML'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'EURO_SCREW', NULL, 'CONSUMABLE'::"catalog_item_group", 'Surub euro 6 3x13', 'EURO_SCREW', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'M4_SCREW', NULL, 'CONSUMABLE'::"catalog_item_group", 'Surub m4x25', 'M4_SCREW', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'LEG_SUPPORT_SCREW', NULL, 'CONSUMABLE'::"catalog_item_group", 'Surub suport picior', 'LEG_SUPPORT_SCREW', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'WALL_HANGING_RAIL', NULL, 'CONSUMABLE'::"catalog_item_group", 'Sina perete', 'WALL_HANGING_RAIL', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'WALL_PLUG', NULL, 'CONSUMABLE'::"catalog_item_group", 'Diblu perete', 'WALL_PLUG', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'WALL_SCREW', NULL, 'CONSUMABLE'::"catalog_item_group", 'Surub perete', 'WALL_SCREW', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'ANTI_TIP_BRACKET', NULL, 'CONSUMABLE'::"catalog_item_group", 'Coltar anti rasturnare', 'ANTI_TIP_BRACKET', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'CABINET_CONNECTOR', NULL, 'CONSUMABLE'::"catalog_item_group", 'Conector corpuri', 'CABINET_CONNECTOR', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'PLINTH_END_CAP', NULL, 'CONSUMABLE'::"catalog_item_group", 'Capac plinta', 'PLINTH_END_CAP', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'PLINTH_CORNER', NULL, 'CONSUMABLE'::"catalog_item_group", 'Colt plinta', 'PLINTH_CORNER', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'PLINTH_SEAL', NULL, 'CONSUMABLE'::"catalog_item_group", 'Garnitura plinta', 'PLINTH_SEAL', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'WORKTOP_END_CAP', NULL, 'CONSUMABLE'::"catalog_item_group", 'Capac blat', 'WORKTOP_END_CAP', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'WORKTOP_JOINT_PROFILE', NULL, 'CONSUMABLE'::"catalog_item_group", 'Profil imbinare blat', 'WORKTOP_JOINT_PROFILE', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'SILICONE', NULL, 'CONSUMABLE'::"catalog_item_group", 'Silicon', 'SILICONE', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'DOOR_BUMPER', NULL, 'CONSUMABLE'::"catalog_item_group", 'Tampon usa', 'DOOR_BUMPER', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'GLUE', NULL, 'CONSUMABLE'::"catalog_item_group", 'Adeziv', 'GLUE', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'PACKAGING', NULL, 'CONSUMABLE'::"catalog_item_group", 'Ambalaj', 'PACKAGING', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'CARCASS_SHEET', NULL, 'SHEET'::"catalog_item_group", 'Placă corp (PAL)', 'Carcass sheet', 'SHEET'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'FRONT_MATERIAL', NULL, 'SHEET'::"catalog_item_group", 'Material front', 'Front material', 'SHEET'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'BACK_PANEL', NULL, 'SHEET'::"catalog_item_group", 'Spate (PFL / HDF)', 'Back panel', 'SHEET'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'DRAWER_BOTTOM', NULL, 'SHEET'::"catalog_item_group", 'Fund sertar', 'Drawer bottom', 'SHEET'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'WORKTOP', NULL, 'WORKTOP'::"catalog_item_group", 'Blat', 'Worktop', 'ML'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'GLASS_FRONT', NULL, 'GLASS'::"catalog_item_group", 'Front sticlă', 'Glass front', 'M2'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'OTHER_HARDWARE', NULL, 'HARDWARE'::"catalog_item_group", 'Altă feronerie', 'Other hardware', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'OTHER_CONSUMABLE', NULL, 'CONSUMABLE'::"catalog_item_group", 'Alt consumabil', 'Other consumable', 'PIECE'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'OTHER_EDGE_BAND', NULL, 'EDGE_BAND'::"catalog_item_group", 'Alt cant', 'Other edge band', 'ML'::"catalog_item_unit", true, now(), now()),
  (gen_random_uuid()::text, 'SERVICE', NULL, 'SERVICE'::"catalog_item_group", 'Serviciu cumpărat', 'Purchased service', 'PIECE'::"catalog_item_unit", true, now(), now());
