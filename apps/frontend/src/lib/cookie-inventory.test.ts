import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import en from '../messages/en.json';
import ro from '../messages/ro.json';
import {
  ALL_COOKIE_ROWS,
  MARKETING_ROWS,
  NECESSARY_ROWS,
  STATISTICS_ROWS,
  STORAGE_ROWS,
} from './cookie-inventory';

// Politica de cookie-uri trebuie sa spuna exact ce salveaza codul. Testele leaga cele trei parti:
// inventarul (cookie-inventory.ts), textele (Legal.cookies.rows) si cheile folosite cu adevarat in cod.

// vitest da __dirname fisierelor de test (src/lib)
const SRC = path.resolve(__dirname, '..');
const REPO = path.resolve(SRC, '../../..');
const read = (file: string) => fs.readFileSync(file, 'utf8');

type Rows = Record<string, { purpose?: unknown; duration?: unknown }>;
const rowsOf = (messages: unknown) => (messages as { Legal: { cookies: { rows: Rows } } }).Legal.cookies.rows;

describe('inventarul de cookie-uri', () => {
  it('fiecare rand are un id unic', () => {
    const ids = ALL_COOKIE_ROWS.map((row) => row.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each([
    ['ro', ro],
    ['en', en],
  ])('%s: fiecare rand are scop si durata, iar textele nu au randuri in plus', (_locale, messages) => {
    const rows = rowsOf(messages);
    for (const row of ALL_COOKIE_ROWS) {
      expect(typeof rows[row.id]?.purpose, row.id).toBe('string');
      expect(typeof rows[row.id]?.duration, row.id).toBe('string');
    }
    expect(Object.keys(rows).sort()).toEqual(ALL_COOKIE_ROWS.map((row) => row.id).sort());
  });

  it('numele din inventar sunt cele scrise in cod', () => {
    // [nume asa cum apare in cod, fisierul care il defineste]
    const sources: Array<[string, string]> = [
      ['mm_access', path.join(REPO, 'apps/backend/src/modules/auth/auth.constants.ts')],
      ['mm_refresh', path.join(REPO, 'apps/backend/src/modules/auth/auth.constants.ts')],
      ['mm_session', path.join(SRC, 'lib/session-hint.ts')],
      ['NEXT_LOCALE', path.join(SRC, 'app/[locale]/_components/lang-switch.tsx')],
      ['cozy.consent', path.join(SRC, 'lib/consent.ts')],
      ['mm_configurator_v1', path.join(SRC, 'stores/configurator-keys.ts')],
      ['mm_draft_token', path.join(SRC, 'lib/session-cleanup.ts')],
      ['mm_local_owner', path.join(SRC, 'lib/session-cleanup.ts')],
      ['mm_studio_v3', path.join(SRC, 'stores/studio-store.ts')],
      ['mm_studio_v3_copie', path.join(SRC, 'stores/studio-persistence.ts')],
      ['mm_edit_snapshot_files_v1:', path.join(SRC, 'stores/edit-snapshot-files.ts')],
      ['cozy.dimensionUnit', path.join(SRC, 'lib/dimension-unit.ts')],
      ['mm_production_files', path.join(SRC, 'lib/quoting/production-files.ts')],
      ['mm_configurator_edit_v1:', path.join(SRC, 'stores/configurator-keys.ts')],
      ['mm_configurator_nav_v1:', path.join(SRC, 'stores/configurator-store.ts')],
      ['mm_draft_continue', path.join(SRC, 'components/configurator/draft-continue.ts')],
      ['mm_publish_notice', path.join(SRC, 'components/configurator/publish-notice.ts')],
    ];
    for (const [name, file] of sources) {
      // numele, la inceputul unui text intre ghilimele de orice fel
      const literal = new RegExp(`['"\`]${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);
      expect(literal.test(read(file)), `${name} in ${path.basename(file)}`).toBe(true);
    }
    // fiecare nume propriu din inventar (fara „…”) e acoperit de lista de mai sus
    const own = [...NECESSARY_ROWS, ...STORAGE_ROWS].flatMap((row) => row.names.map((name) => name.replace('…', '')));
    expect(own.sort()).toEqual(sources.map(([name]) => name).sort());
  });

  it('nicio cheie de stocare din cod nu lipseste din inventar', () => {
    // chei vechi: doar citite sau sterse la curatenie, nu mai sunt scrise
    const legacy = new Set(['mm_req_token_', 'mm_studio_v1']);
    const known = new Set(ALL_COOKIE_ROWS.flatMap((row) => row.names.map((name) => name.replace('…', ''))));
    const found = new Set<string>();
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) && entry.name !== 'cookie-inventory.ts') {
          for (const match of read(full).matchAll(/['"`](mm_[a-zA-Z0-9_]+:?|cozy\.[a-zA-Z0-9_.]+)/g)) found.add(match[1]);
        }
      }
    };
    walk(SRC);
    const missing = [...found].filter((key) => !known.has(key) && !legacy.has(key));
    expect(missing).toEqual([]);
  });

  it('cookie-urile tertilor sunt doar in categoriile cu acord', () => {
    for (const row of [...NECESSARY_ROWS, ...STORAGE_ROWS]) expect(row.provider).toBe('cozy');
    for (const row of [...STATISTICS_ROWS, ...MARKETING_ROWS]) expect(row.provider).not.toBe('cozy');
  });
});
