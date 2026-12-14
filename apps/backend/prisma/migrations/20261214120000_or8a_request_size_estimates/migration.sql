-- OR-8a (docs/20 §OR-8): volumul estimat al cererii (fara lei, fara firma).
-- Rollback: DROP TABLE "request_size_estimates"; DROP TYPE "RequestSizeEstimateStatus";

-- CreateEnum
CREATE TYPE "RequestSizeEstimateStatus" AS ENUM ('OK', 'PARTIAL', 'FAILED');

-- CreateTable
CREATE TABLE "request_size_estimates" (
    "id" TEXT NOT NULL,
    "request_id" TEXT NOT NULL,
    "request_version" INTEGER NOT NULL,
    "mapping_version" TEXT NOT NULL,
    "engine_version" TEXT NOT NULL,
    "reference_version" TEXT NOT NULL,
    "cabinets" INTEGER NOT NULL,
    "linear_lower_m" DECIMAL(8,3) NOT NULL,
    "linear_upper_m" DECIMAL(8,3) NOT NULL,
    "linear_tall_m" DECIMAL(8,3) NOT NULL,
    "fronts" INTEGER NOT NULL,
    "reference_hours" DECIMAL(8,2),
    "coverage" JSONB NOT NULL,
    "flags" TEXT[],
    "status" "RequestSizeEstimateStatus" NOT NULL,
    "computed_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "request_size_estimates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "request_size_estimates_request_id_idx" ON "request_size_estimates"("request_id");

-- CreateIndex
CREATE UNIQUE INDEX "request_size_estimates_request_id_request_version_mapping_v_key" ON "request_size_estimates"("request_id", "request_version", "mapping_version");

-- AddForeignKey
ALTER TABLE "request_size_estimates" ADD CONSTRAINT "request_size_estimates_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
