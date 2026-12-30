-- docs/23 §11: doua roluri de catalog aveau nume care duceau firma la articolul nepotrivit.
--   „Glisiera bile”: rolul tine glisierele cutiei de sertar din placa, oricare ar fi ele, iar cutia porneste pe glisiere ascunse.
--   „Cant 04”: rolul tine cantul de pe corp, care porneste de la 1 mm.
-- Se schimba doar numele afisate; codurile, articolele si alegerile firmelor raman. Un nume pus deja din Admin nu se atinge.
--
-- Rollback (nu e nevoie de el: codul vechi merge si cu numele noi): aceleasi UPDATE-uri, cu numele vechi si cel nou schimbate intre ele.
UPDATE "catalog_roles" SET "name_ro" = 'Glisiere pentru cutia din placă', "updated_at" = now()
  WHERE "company_id" IS NULL AND "code" = 'DRAWER_BALL_SLIDE' AND "name_ro" = 'Glisiera bile';
UPDATE "catalog_roles" SET "name_en" = 'Runners for the board drawer box', "updated_at" = now()
  WHERE "company_id" IS NULL AND "code" = 'DRAWER_BALL_SLIDE' AND "name_en" = 'DRAWER_BALL_SLIDE';
UPDATE "catalog_roles" SET "name_ro" = 'Cant pentru corp', "updated_at" = now()
  WHERE "company_id" IS NULL AND "code" = 'EDGE_BAND_THIN' AND "name_ro" = 'Cant 04';
UPDATE "catalog_roles" SET "name_en" = 'Edge band for the cabinet body', "updated_at" = now()
  WHERE "company_id" IS NULL AND "code" = 'EDGE_BAND_THIN' AND "name_en" = 'EDGE_BAND_THIN';
