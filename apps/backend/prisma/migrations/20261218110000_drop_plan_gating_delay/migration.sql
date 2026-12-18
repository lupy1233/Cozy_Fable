-- 2026-12-11 (PO, D-E15-4): intarzierea pe plan (gating, 4.10) se scoate de tot — toate planurile
-- vad cererile imediat ce sunt publicate. Din 2026-11-13 valoarea era 0 la toate planurile.
-- ATENTIE la lansare (migrarea ruleaza la pornire, start-combined.sh): imaginea veche citeste
-- coloana la fiecare citire de plan — si garda de abonament (lista, detaliul si preluarea din
-- marketplace, pentru TOATE firmele), si ecranele de planuri / abonamente. Cat timp imaginea veche
-- mai serveste (pana trece health-ul celei noi), acestea dau eroare. Daca imaginea noua NU trece
-- de health, eroarea tine pana se ruleaza rollback-ul de mai jos. Lansare intr-o ora linistita.
ALTER TABLE "subscription_plans" DROP COLUMN "marketplace_gating_delay_minutes";

-- Rollback (INAINTE de a redeploya imaginea anterioara):
--   ALTER TABLE "subscription_plans" ADD COLUMN "marketplace_gating_delay_minutes" INTEGER NOT NULL DEFAULT 0;
--   apoi redeploy imaginea anterioara (toate planurile revin la 0 minute, ca inainte).
