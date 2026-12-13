-- 2026-12-13 OR-5 (D-OR-8, D-OR-13): cheile system_settings ale citirii de schite cu AI.
-- quoting_ai_model = modelul Claude ales din Admin; quoting_ai_client_photos_enabled = pozele clientului pot pleca la AI
-- (OPRIT implicit, pana la Politica de confidentialitate actualizata). Doar date, fara schema; strict aditiv.
INSERT INTO "system_settings" ("key", "value", "updated_at") VALUES
  ('quoting_ai_model', 'claude-opus-5-5', now()),
  ('quoting_ai_client_photos_enabled', 'false', now())
ON CONFLICT ("key") DO NOTHING;

-- Rollback: DELETE FROM "system_settings" WHERE "key" IN ('quoting_ai_model', 'quoting_ai_client_photos_enabled');
