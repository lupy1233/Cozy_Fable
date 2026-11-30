-- 2026-11-30: cheie system_settings pentru adresa de date personale din Politica de confidentialitate
-- (ex. gdpr@domeniu). Goala = Politica foloseste legal_contact_email, ca pana acum.
-- Doar date, fara schema; strict aditiv (blue/green safe): imaginea veche ignora cheia.
INSERT INTO "system_settings" ("key", "value", "updated_at") VALUES
  ('legal_privacy_email', '', now())
ON CONFLICT ("key") DO NOTHING;

-- Rollback: 1) redeploy imaginea anterioara pe ambele sloturi; 2) DELETE FROM "system_settings" WHERE "key" = 'legal_privacy_email';
