import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { uuidV4 } from './uuid';

const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('uuidV4', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('foloseste functia browserului cand exista', () => {
    vi.stubGlobal('crypto', { randomUUID: () => '11111111-1111-4111-8111-111111111111' });
    expect(uuidV4()).toBe('11111111-1111-4111-8111-111111111111');
  });

  it('fara ea (iOS mai vechi, pagina fara https): tot un UUID v4, mereu altul', () => {
    const real = globalThis.crypto;
    vi.stubGlobal('crypto', { getRandomValues: (a: Uint8Array) => real.getRandomValues(a) });
    const made = Array.from({ length: 200 }, uuidV4);
    for (const id of made) expect(id).toMatch(V4);
    expect(new Set(made).size).toBe(200);
  });
});

// `crypto.randomUUID()` chemat direct opreste butonul pe iPhone-urile mai vechi; raman: functia de mai sus, serverul (middleware)
// si istoricul formularului, care are propria rezerva
it('nicio alta parte a paginii nu cheama crypto.randomUUID direct', () => {
  const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const files = fs.readdirSync(src, { recursive: true, encoding: 'utf8' }).map((f) => f.replaceAll('\\', '/'));
  const direct = files.filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) && fs.readFileSync(path.join(src, f), 'utf8').includes('crypto.randomUUID('));
  expect(direct.sort()).toEqual(['lib/uuid.ts', 'middleware.ts', 'stores/configurator-history.ts']);
});
