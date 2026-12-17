-- 2026-12-13 PL-2 (D-OR-34): "Vezi datele acum" pe preluare. Firma vede datele clientului
-- inainte de finalul gratiei si pierde retragerea gratuita. Strict aditiv (coloane nullable).
ALTER TABLE "claim_slots" ADD COLUMN "client_data_revealed_at" TIMESTAMPTZ;
ALTER TABLE "claim_slots" ADD COLUMN "client_data_revealed_by_user_id" TEXT;
ALTER TABLE "claim_slots" ADD CONSTRAINT "claim_slots_client_data_revealed_by_user_id_fkey" FOREIGN KEY ("client_data_revealed_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Rollback: ALTER TABLE "claim_slots" DROP CONSTRAINT "claim_slots_client_data_revealed_by_user_id_fkey";
--           ALTER TABLE "claim_slots" DROP COLUMN "client_data_revealed_by_user_id", DROP COLUMN "client_data_revealed_at";
