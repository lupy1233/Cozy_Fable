/* Motorul v2 e condus de date (OR-2, docs/19 §9): tipurile de corp sunt datele vechi, articolele vin din roluri,
   setarile trec doar prin adaptor, iar motorul vechi ramane oracol, nu dependinta. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as tipuri from '../src/legacy/tipuri-corpuri.js';
import * as data from '../src/v2/cabinet-types.data';
import { PLATFORM_ROLES, RECIPES_FURNITURE, RECIPES_V1, RECIPES_V2_ADDITIONS } from '../src/v2/catalog-v1';

const V2 = path.join(__dirname, '..', 'src', 'v2');
const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'catalog.snapshot.json'), 'utf8'));
const surse = () => fs.readdirSync(V2).filter(f => /\.(ts|js)$/.test(f));
/* codul fara comentarii (comentariile pot numi parametrii vechi din catalog) */
const cod = (f: string) => fs.readFileSync(path.join(V2, f), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|[^:"'`])\/\/.*$/gm, '$1');

describe('datele motorului v2', () => {
  it('tipurile de corp generate sunt identice cu cele vechi (si orele de baza)', () => {
    expect(data.CABINET_TYPE_DEFS).toEqual(tipuri.TIPURI_CORPURI);
    expect(data.ROOM_TYPE_DEFS).toEqual(tipuri.CAMERE_TIPURI);
    expect(data.DEFAULT_OPTIONS).toEqual(tipuri.OPTIUNI_IMPLICITE);
    expect(data.POSITION_OPTIONS).toEqual(tipuri.OPTIUNI_POZITIE);
    expect(data.OPENING_OPTIONS).toEqual(tipuri.OPTIUNI_DESCHIDERE);
    expect(data.DRAWER_OPTIONS).toEqual(tipuri.OPTIUNI_SERTAR);
    expect(data.SOCLE_OPTIONS).toEqual(tipuri.OPTIUNI_SOCLU);
    expect(data.JOINERY_OPTIONS).toEqual(tipuri.OPTIUNI_IMBINARE);
    expect(Object.keys(data.CABINET_TYPE_DEFS)).toHaveLength(43);
  });

  it('fiecare rol folosit de o reteta e definit, iar fiecare articol al setului v1 exista in fotografia de catalog', () => {
    const ids = new Set([...catalog.feronerie, ...catalog.consumabile, ...catalog.cant].map((x: { id: string }) => x.id));
    for (const r of [...RECIPES_V1, ...RECIPES_V2_ADDITIONS, ...RECIPES_FURNITURE]) for (const l of r.lines) expect(PLATFORM_ROLES[l.componentRole], `${r.code}/${l.componentRole}`).toBeDefined();
    const lipsa = Object.values(PLATFORM_ROLES).filter(r => !r.newInV2 && !r.autoDefault && !ids.has(r.legacyId)).map(r => r.legacyId);
    expect(lipsa).toEqual([]);
    expect(RECIPES_V1.every(r => r.recipeSet === 'v1')).toBe(true);
    expect(RECIPES_V2_ADDITIONS.every(r => r.recipeSet === 'v2' && r.lines.every(l => l.missingPolicy === 'SKIP'))).toBe(true);
  });

  it('niciun id de articol scris in cod in afara catalogului v1 (articolele vin din roluri)', () => {
    /* „tandembox” e si valoarea optiunii tipSertar, deci apare legitim in geometrie */
    const optiuni = new Set(Object.keys(tipuri.OPTIUNI_SERTAR));
    const ids = [...catalog.feronerie, ...catalog.consumabile, ...catalog.cant]
      .map((x: { id: string }) => x.id).filter((id: string) => !optiuni.has(id));
    const gasite: string[] = [];
    for (const f of surse().filter(x => !['catalog-v1.ts', 'cabinet-types.data.ts'].includes(x))) {
      const c = cod(f);
      for (const id of ids) if (new RegExp(`["'\`]${id}["'\`]`).test(c)) gasite.push(`${f}: ${id}`);
    }
    expect(gasite).toEqual([]);
  });

  it('motorul nu citeste setarile vechi: doar regulile rezolvate de adaptor', () => {
    const gasite: string[] = [];
    /* adaptoarele (catalog-v1, iar din OR-3 regulile pe sectiuni si importul exportului vechi) citesc setarile; motorul nu */
    for (const f of surse().filter(x => !['catalog-v1.ts', 'types.ts', 'rules-sections.ts', 'legacy-import.ts'].includes(x))) {
      if (/\bsetari\b|\.setari\b/.test(cod(f))) gasite.push(f);
    }
    expect(gasite).toEqual([]);
  });

  it('v2 nu importa motorul vechi (singura exceptie: impachetarea pe placi, fara preturi)', () => {
    const gasite: string[] = [];
    for (const f of surse()) {
      for (const m of cod(f).matchAll(/from\s+["']([^"']+)["']|require\(\s*["']([^"']+)["']\s*\)|import\(\s*["']([^"']+)["']\s*\)/g)) {
        const tinta = m[1] || m[2] || m[3];
        if (/legacy/.test(tinta) && !/^\.\.\/legacy\/nesting(\.js)?$/.test(tinta)) gasite.push(`${f}: ${tinta}`);
      }
    }
    expect(gasite).toEqual([]);
  });
});
