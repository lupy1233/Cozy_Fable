-- 2026-12-10 (PO): cursul euro–leu se citeste zilnic de la BNR. Cheie noua in system_settings
-- pentru DATA cursului (YYYY-MM-DD); goala = curs scris de mana / nicio citire inca. O scrie doar
-- jobul BNR (coada exchange-rate), care o si creeaza daca lipseste.
-- Doar date, fara schema; strict aditiv: imaginea veche ignora cheia.
INSERT INTO "system_settings" ("key", "value", "updated_at") VALUES
  ('eur_ron_rate_date', '', now())
ON CONFLICT ("key") DO NOTHING;

-- Rollback: 1) redeploy imaginea anterioara; 2) DELETE FROM "system_settings" WHERE "key" = 'eur_ron_rate_date';
--           (cursul ramane ultima valoare citita; se poate rescrie din Admin → Setari)
