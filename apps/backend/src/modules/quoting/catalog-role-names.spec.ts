import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/* docs/23 §11 — numele noi a doua roluri de catalog. Un UPDATE cu numele vechi scris gresit nu ar schimba nimic si nici nu ar da eroare,
   deci conditiile migrarii se compara cu migrarea care a pus numele. Pe baza adevarata: quoting.integration.spec.ts */
const migration = (name: string) => readFileSync(join(__dirname, '../../../prisma/migrations', name, 'migration.sql'), 'utf8');

it('migrarea redenumeste doar cele doua roluri ale platformei, si doar unde numele e inca cel pus la inceput', () => {
  const statements = migration('20261230080000_catalog_role_names').replace(/^--.*$/gm, '').split(';').map((s) => s.trim().replace(/\s+/g, ' ')).filter(Boolean);
  const update = /^UPDATE "catalog_roles" SET "(name_ro|name_en)" = '([^']+)', "updated_at" = now\(\) WHERE "company_id" IS NULL AND "code" = '([A-Z_]+)' AND "\1" = '([^']+)'$/;
  const changes = statements.map((s) => update.exec(s)?.slice(1) ?? [s]);
  expect(changes.map(([column, to, code]) => [code, column, to])).toEqual([
    ['DRAWER_BALL_SLIDE', 'name_ro', 'Glisiere pentru cutia din placă'],
    ['DRAWER_BALL_SLIDE', 'name_en', 'Runners for the board drawer box'],
    ['EDGE_BAND_THIN', 'name_ro', 'Cant pentru corp'],
    ['EDGE_BAND_THIN', 'name_en', 'Edge band for the cabinet body'],
  ]);
  const created = migration('20261210120000_ofertare_or3_data');
  for (const [column, , code, from] of changes) {
    const [, ro, en] = new RegExp(`'${code}', NULL, '[A-Z_]+'::"catalog_item_group", '([^']+)', '([^']+)'`).exec(created)!;
    expect([code, column, from]).toEqual([code, column, column === 'name_ro' ? ro : en]);
  }
});
