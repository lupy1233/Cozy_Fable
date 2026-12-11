// OR-3 — exportul de proba pentru migrare, construit DOAR din setul de aur anonimizat (OR-1):
// packages/pricing/test/fixtures (preturi anonimizate, fara furnizori sau firme reale). Nimic din aplicatia veche.
import fs from 'node:fs';
import path from 'node:path';
import { CABINET_TYPES, DEFAULT_CABINET_OPTIONS } from '@marketplace/pricing';
import type { LegacyOffer, OfertareRapidaExport } from '../modules/quoting/ofertare-rapida-import';

const FIX = path.join(__dirname, '../../../../packages/pricing/test/fixtures');
const read = (f: string) => JSON.parse(fs.readFileSync(path.join(FIX, f), 'utf8'));
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

export const GOLDEN_TODAY = '2026-07-22';
export const goldenCatalog = (): Record<string, unknown> & { setari: Record<string, unknown>; pal: { id: string }[]; blaturi?: { id: string }[] } => read('catalog.snapshot.json');
export const goldenOffers = (): {
  variante: Record<string, { setari?: Record<string, unknown>; faraFeronerie?: string[] }>;
  oferte: Record<string, { camere: unknown[]; corpuri: { tip: string; supra?: Record<string, unknown> }[] }>;
  ajustari: Record<string, Record<string, unknown>>;
  cazuri: { id: string; oferta: string; varianta: string; ajustari: string; rezultat: { totaluri: Record<string, number> } }[];
} => read('oferte-extins.json');

// varianta de catalog a unui caz (setari suprascrise, articole scoase), ca in harness.mjs
export function applyVariant<T extends Record<string, unknown>>(cat: T, v: { setari?: Record<string, unknown>; faraFeronerie?: string[] } = {}): T {
  const c = clone(cat) as Record<string, unknown>;
  if (v.setari) c.setari = { ...(c.setari as object), ...v.setari };
  if (v.faraFeronerie) c.feronerie = (c.feronerie as { id: string }[]).filter((f) => !v.faraFeronerie!.includes(f.id));
  return c as T;
}

// un corp dintr-un tip, ca in aplicatia veche (portat din packages/pricing/test/harness.mjs → corpDin)
export function cabinetFrom(tip: string, overrides: Record<string, unknown>, cat: ReturnType<typeof goldenCatalog>, i: number) {
  const types = CABINET_TYPES as Record<string, { nume: string; dims: Record<string, number>; implicite?: Record<string, unknown> }>;
  const def = types[tip] || types.custom;
  const imp = def.implicite || {};
  const optiuni: Record<string, unknown> = {};
  for (const k of Object.keys(DEFAULT_CABINET_OPTIONS)) optiuni[k] = k in imp ? imp[k] : (DEFAULT_CABINET_OPTIONS as Record<string, unknown>)[k];
  const { optiuni: optSupra, ...rest } = overrides as { optiuni?: Record<string, unknown> };
  return {
    id: `c${i + 1}`,
    tip,
    cameraId: 'cam',
    nume: def.nume,
    latime: def.dims.latime,
    latime2: def.dims.latime2 || 0,
    inaltime: def.dims.inaltime,
    adancime: def.dims.adancime,
    polite: imp.polite || 0,
    usi: imp.usi || 0,
    sertare: imp.sertare || 0,
    bara: !!imp.bara,
    inaltimeUsi: imp.inaltimeUsi || 0,
    optiuni: { ...optiuni, ...(optSupra || {}) },
    palId: cat.pal[0].id,
    palFrontId: cat.pal[0].id,
    blatId: ((cat.blaturi || [])[0] || {}).id,
    cantitate: 1,
    ...rest,
  };
}

// exporturile de proba: unul pe varianta de catalog (fiecare varianta = alte setari), cu ofertele cazurilor ei
export function syntheticExports(): { variant: string; data: OfertareRapidaExport; expected: Record<string, Record<string, number>> }[] {
  const base = goldenCatalog();
  const g = goldenOffers();
  const byVariant = new Map<string, typeof g.cazuri>();
  for (const c of g.cazuri) byVariant.set(c.varianta, [...(byVariant.get(c.varianta) ?? []), c]);
  let n = 0;
  return [...byVariant].map(([variant, cases]) => {
    const cat = applyVariant(base, g.variante[variant]);
    const expected: Record<string, Record<string, number>> = {};
    const oferte: LegacyOffer[] = cases.map((c) => {
      const numar = `OF-2026-${String(++n).padStart(4, '0')}`;
      expected[numar] = c.rezultat.totaluri;
      const def = g.oferte[c.oferta];
      return {
        id: c.id.replace(/\//g, '-'),
        numar,
        client: `Client de proba ${n}`,
        // contact sintetic (domeniu .invalid, numar fictiv) — depozitul e public
        clientContact: { telefon: `0700 000 ${String(n).padStart(3, '0')}`, email: `client${n}@example.invalid`, adresa: `Strada de proba ${n}` },
        proiect: c.id,
        data: `2026-07-${String((n % 28) + 1).padStart(2, '0')}`,
        status: n % 2 ? 'ciorna' : 'trimisa',
        // totalul salvat de aplicatia veche (= rezultatul din setul de aur)
        total: c.rezultat.totaluri.final,
        snapshot: { final: c.rezultat.totaluri.final },
        camere: clone(def.camere),
        corpuri: def.corpuri.map((k, i) => cabinetFrom(k.tip, clone(k.supra ?? {}), cat, i)),
        extra: [],
        ajustari: clone(g.ajustari[c.ajustari]),
      };
    });
    const { setari, ...materiale } = cat;
    return { variant, data: { materiale, setari, sabloane: [], oferte }, expected };
  });
}
