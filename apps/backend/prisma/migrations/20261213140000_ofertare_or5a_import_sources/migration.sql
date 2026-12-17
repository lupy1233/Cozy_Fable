-- OR-5a (D-OR-19): piesele 3D ale clientului importate in proiectul de ofertare al preluarii, in doi pasi.
-- Rollback: DROP TABLE "quoting_import_sources"; DROP TYPE "quoting_import_source_status";
--           DROP INDEX "quoting_projects_one_live_per_claim_slot";

-- CreateEnum
CREATE TYPE "quoting_import_source_status" AS ENUM ('ADDED', 'REMOVED');

-- CreateTable
CREATE TABLE "quoting_import_sources" (
    "id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "source_key" TEXT NOT NULL,
    "request_version" INTEGER,
    "fingerprint" TEXT NOT NULL,
    "batch_id" TEXT NOT NULL,
    "status" "quoting_import_source_status" NOT NULL DEFAULT 'ADDED',
    "cabinet_ids" TEXT[],
    "previous_state" JSONB,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "quoting_import_sources_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "quoting_import_sources_project_id_source_key_key" ON "quoting_import_sources"("project_id", "source_key");

-- CreateIndex
CREATE INDEX "quoting_import_sources_project_id_batch_id_idx" ON "quoting_import_sources"("project_id", "batch_id");

-- AddForeignKey
ALTER TABLE "quoting_import_sources" ADD CONSTRAINT "quoting_import_sources_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "quoting_projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Un singur proiect nesters pe loc de preluare (importul gaseste sau creeaza proiectul preluarii; doua importuri
-- simultane nu pot crea doua proiecte). Traieste DOAR in SQL (Prisma nu are indexuri partiale).
CREATE UNIQUE INDEX "quoting_projects_one_live_per_claim_slot" ON "quoting_projects" ("claim_slot_id") WHERE "claim_slot_id" IS NOT NULL AND "deleted_at" IS NULL;
