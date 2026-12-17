/* Integritatea copiei vechi si paza datelor (OR-1, D-OR-3, D-OR-5). */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const RAD = path.join(__dirname, '..');
const LEGACY = path.join(RAD, 'src', 'legacy');
/* finalurile de linie normalizate: pe Windows git scoate CRLF, in CI LF */
const linii = (f: string) => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

/* identice cu fisierele din public/ ale aplicatiei vechi, la commitul dff43fe */
const IDENTICE: Record<string, string> = {
  'rapid.js': 'ad34ca32313fe4da96eca55bf869b8a9769e8eee3c6cc60638abd85c4d152707',
  'tipuri-corpuri.js': '3ada3ca08dc4e3a65d4973394424a2066f1693ac5255c80a7c3801b9171cffbb',
};
/* identice cu dff43fe in afara randurilor listate (D-OR-5): suma e a fisierului fara acele randuri.
   spec.js: id-ul schemei continea numele unei firme. motor.js, debitare.js, nesting.js: valorile implicite si comentariile
   cu pretul frontului de sticla si cu procentele (montaj, pierderi, rapoarte tinta) aveau cifrele reale ale firmei.
   motor.js, schema-analiza.js: comentariile si promptul numeau furnizorii firmei. */
const SCHIMBATE: Record<string, { randuri: number[]; faraRanduri: string }> = {
  'spec.js': { randuri: [20], faraRanduri: '8ba63ae15dcd117e571fac5d3c0e27ea3f2b3726958a6621363de023e7fd198c' },
  'motor.js': {
    randuri: [20, 21, 54, 195, 612, 730, 734, 735, 736, 737, 749, 1022, 1026, 1156, 1158, 1160, 1161, 1270, 1271, 1290],
    faraRanduri: '96b90212ac1835a2821b3abc6d50ae33bc0f3eacedcf56b63e3c7b8b8c688a7d',
  },
  'debitare.js': { randuri: [105], faraRanduri: '2e1d0d0fd0b131d51c2ad4386d9559fd416c617faa92a368d5e0cd866fb14cd7' },
  'nesting.js': { randuri: [3], faraRanduri: '8f96e3c994016be00acd16cb8e87ff995c0cc1b11ced109122636ca764f65e0c' },
  'schema-analiza.js': { randuri: [112], faraRanduri: '12823c64b7f828817af8d6bcced13c58b95ca0d869686acb75e124d151f9c463' },
};
const SPEC_LINIA_20 = 'export const SPEC_SCHEMA = "ofertare-rapida.furniture-spec";';

describe('copia motorului vechi (src/legacy)', () => {
  it('contine exact cele 7 fisiere copiate', () => {
    expect(fs.readdirSync(LEGACY).filter(f => f.endsWith('.js')).sort()).toEqual([...Object.keys(IDENTICE), ...Object.keys(SCHIMBATE)].sort());
  });

  it.each(Object.entries(IDENTICE))('%s e identic cu sursa de la dff43fe', (f, asteptat) => {
    expect(sha256(linii(path.join(LEGACY, f)))).toBe(asteptat);
  });

  it.each(Object.entries(SCHIMBATE))('%s difera de sursa doar prin randurile listate', (f, { randuri, faraRanduri }) => {
    const l = linii(path.join(LEGACY, f)).split('\n').filter((_, i) => !randuri.includes(i + 1));
    expect(sha256(l.join('\n'))).toBe(faraRanduri);
  });

  it('id-ul schemei e cel neutru', () => {
    expect(linii(path.join(LEGACY, 'spec.js')).split('\n')[19]).toBe(SPEC_LINIA_20);
  });

  it('valorile implicite schimbate sunt cele din fotografia anonimizata', () => {
    const set = JSON.parse(fs.readFileSync(path.join(RAD, 'test', 'fixtures', 'catalog.snapshot.json'), 'utf8')).setari;
    const cod = linii(path.join(LEGACY, 'motor.js')) + linii(path.join(LEGACY, 'debitare.js'));
    for (const k of ['montajProcent', 'pierderiPal', 'pierderiCant', 'pretFrontSticla', 'raportTintaPal', 'raportTintaMdf']) {
      const implicite = [...cod.matchAll(new RegExp(`num\\(set\\.${k}, ([\\d.]+)\\)`, 'g'))].map(m => Number(m[1]));
      expect(implicite.length, k).toBeGreaterThan(0);
      expect(new Set(implicite), k).toEqual(new Set([set[k]]));
    }
  });
});

describe('fara date reale', () => {
  const fisiereTest = () => {
    const out: string[] = [];
    const umbla = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) umbla(p);
        else if (/\.(ts|mts|mjs|js)$/.test(e.name)) out.push(p);
      }
    };
    umbla(path.join(RAD, 'test'));
    return out;
  };

  it('testele si generatorul citesc doar folderul test/fixtures, nu catalogul viu al unei firme', () => {
    /* sirurile interzise se compun, ca testul sa nu se gaseasca pe el insusi */
    const interzise = ['materiale' + '.json', 'data' + '/oferte', 'config' + '.json', 'Ofertare' + ' Rapida'];
    const gasite = fisiereTest().flatMap(f => interzise.filter(s => fs.readFileSync(f, 'utf8').includes(s)).map(s => `${path.relative(RAD, f)}: ${s}`));
    expect(gasite).toEqual([]);
  });

  it('fotografia de catalog nu are date de contact', () => {
    const cat = JSON.parse(fs.readFileSync(path.join(RAD, 'test', 'fixtures', 'catalog.snapshot.json'), 'utf8'));
    const chei = new Set<string>();
    const valori: string[] = [];
    const umbla = (v: unknown) => {
      if (Array.isArray(v)) v.forEach(umbla);
      else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { chei.add(k.toLowerCase()); umbla(x); }
      else if (typeof v === 'string') valori.push(v);
    };
    umbla(cat);
    expect([...chei].filter(k => /telefon|phone|email|adresa|address|cui|iban|contact|client/.test(k))).toEqual([]);
    expect(valori.filter(s => /@|https?:\/\/|\+?\b40\s?7\d{2}|\b07\d{2}\s?\d{3}\s?\d{3}\b/.test(s))).toEqual([]);
  });

  it('furnizorii din fotografie sunt generici', () => {
    const cat = JSON.parse(fs.readFileSync(path.join(RAD, 'test', 'fixtures', 'catalog.snapshot.json'), 'utf8'));
    const furnizori = new Set<string>();
    for (const v of Object.values(cat)) if (Array.isArray(v)) for (const it of v) if (it && typeof it === 'object' && 'furnizor' in it) furnizori.add(it.furnizor);
    expect([...furnizori].filter(x => !['Furnizor A', 'Furnizor B', 'Furnizor C', 'Diverse'].includes(x))).toEqual([]);
  });

  it('distribuitorul firmei nu apare in pachet, iar spec-ul exemplu nu are sume', () => {
    const toate: string[] = [];
    const umbla = (d: string) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) umbla(p); else toate.push(p); } };
    umbla(path.join(RAD, 'src'));
    umbla(path.join(RAD, 'test'));
    const distribuitor = 'hol' + 'ver';
    expect(toate.filter(f => fs.readFileSync(f, 'utf8').toLowerCase().includes(distribuitor)).map(f => path.relative(RAD, f))).toEqual([]);
    const spec = fs.readFileSync(path.join(RAD, 'test', 'fixtures', 'furniture-spec.v1.example.json'), 'utf8');
    expect(spec.match(/\d+(?:[.,]\d+)?\s?(?:€|EUR|lei|RON)/g) ?? []).toEqual([]);
  });
});
