-- PL-3 (D-OR-36): formularul de cerere cu brandul firmei + cererile directe (doar catre o firma, fara credite).
-- Migratie aditiva. Rollback:
--   ALTER TABLE "requests" DROP CONSTRAINT IF EXISTS "requests_direct_company_matches_origin";
--   ALTER TABLE "requests" DROP COLUMN IF EXISTS "direct_company_id", DROP COLUMN IF EXISTS "branded_form_company_id";
--   DROP TABLE IF EXISTS "company_branded_forms";

-- AlterTable
ALTER TABLE "requests" ADD COLUMN     "branded_form_company_id" TEXT,
ADD COLUMN     "direct_company_id" TEXT;

-- CreateTable
CREATE TABLE "company_branded_forms" (
    "company_id" TEXT NOT NULL,
    "slug" VARCHAR(40) NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "primary_color" VARCHAR(7),
    "title_ro" VARCHAR(80),
    "title_en" VARCHAR(80),
    "welcome_ro" VARCHAR(600),
    "welcome_en" VARCHAR(600),
    "updated_by_user_id" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "company_branded_forms_pkey" PRIMARY KEY ("company_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "company_branded_forms_slug_key" ON "company_branded_forms"("slug");

-- CreateIndex
CREATE INDEX "requests_direct_company_id_idx" ON "requests"("direct_company_id");

-- CreateIndex
CREATE INDEX "requests_branded_form_company_id_idx" ON "requests"("branded_form_company_id");

-- AddForeignKey
ALTER TABLE "requests" ADD CONSTRAINT "requests_direct_company_id_fkey" FOREIGN KEY ("direct_company_id") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "requests" ADD CONSTRAINT "requests_branded_form_company_id_fkey" FOREIGN KEY ("branded_form_company_id") REFERENCES "companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_branded_forms" ADD CONSTRAINT "company_branded_forms_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- slug-ul: litere mici, cifre, cratima intre ele, 3-40 de caractere (aceeasi regula ca in packages/shared)
ALTER TABLE "company_branded_forms" ADD CONSTRAINT "company_branded_forms_slug_format"
  CHECK ("slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length("slug") BETWEEN 3 AND 40);
ALTER TABLE "company_branded_forms" ADD CONSTRAINT "company_branded_forms_primary_color_format"
  CHECK ("primary_color" IS NULL OR "primary_color" ~ '^#[0-9a-f]{6}$');

-- o cerere directa vine din formularul aceleiasi firme. Cele doua chei straine se golesc pe rand la stergerea firmei
-- (ON DELETE SET NULL, cate o actiune pe cheie), deci starea intermediara cu una dintre ele NULL trebuie sa treaca
ALTER TABLE "requests" ADD CONSTRAINT "requests_direct_company_matches_origin"
  CHECK ("direct_company_id" IS NULL OR "branded_form_company_id" IS NULL OR "direct_company_id" = "branded_form_company_id");
