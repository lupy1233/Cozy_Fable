/* Testele de aur (OR-1, docs/19 §10.3): preturile pachetului = preturile motorului vechi (dff43fe),
   pe fotografia de catalog anonimizata si la data fixa AZI. Regenerare: node test/fixtures/genereaza-fixtures.mjs */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { cutList, FURNITURE_SPEC_SCHEMA, priceCabinet, priceOffer, specToOffer, type Catalog, type Offer } from '../src/index';
import * as motor from '../src/legacy/motor.js';
import * as tipuri from '../src/legacy/tipuri-corpuri.js';
import {
  AZI, aplicaVarianta, construiesteOferta, corpDin, placiNestingDin, proiectCorp, proiectOferta,
} from './harness.mjs';

const FIX = path.join(__dirname, 'fixtures');
const citeste = (f: string) => JSON.parse(fs.readFileSync(path.join(FIX, f), 'utf8'));
const catalog: Catalog = citeste('catalog.snapshot.json');
const opt = { today: AZI };
const pret = (corp: unknown, cat: Catalog) => priceCabinet(corp as never, cat, opt);

type Abateri = string[];
const aproape = (ab: Abateri, unde: string, acum: number, asteptat: number, eps: number) => {
  if (!(Math.abs(acum - asteptat) <= eps)) ab.push(`${unde}: ${acum} ≠ ${asteptat} (±${eps})`);
};
const egal = (ab: Abateri, unde: string, acum: unknown, asteptat: unknown) => {
  if (JSON.stringify(acum) !== JSON.stringify(asteptat)) ab.push(`${unde}: ${JSON.stringify(acum)} ≠ ${JSON.stringify(asteptat)}`);
};

/* functiile ofertei prin fatada (necesarul nu e in fatada inca: direct din copie) */
const fn = {
  totaluri: (o: Offer, c: Catalog, x: { azi: string; placiNesting?: Record<string, { nrPlaci: number }> }) =>
    priceOffer(o, c, { today: x.azi, nestedSheets: x.placiNesting }),
  debitare: (o: Offer, c: Catalog, x: { azi: string; placiNesting?: Record<string, { nrPlaci: number }> }) =>
    cutList(o, c, { today: x.azi, nestedSheets: x.placiNesting }),
  necesar: (o: Offer, c: Catalog, x: Record<string, unknown>) => motor.necesarAprovizionare(o, c, x),
};

describe('setul de aur', () => {
  it('galeria: fiecare tip, cu valorile implicite (toleranta 0,005 pe total)', () => {
    const galerie = citeste('galerie.json') as Record<string, { total: number; ore: number; ariePal: number; repere: number }>;
    expect(Object.keys(galerie).length).toBeGreaterThanOrEqual(25);
    const ab: Abateri = [];
    for (const [tip, a] of Object.entries(galerie)) {
      const r = pret(corpDin(tipuri, tip, {}, catalog), catalog);
      aproape(ab, `${tip} total`, r.costuri.total, a.total, 0.005);
      aproape(ab, `${tip} ore`, r.ore, a.ore, 1e-6);
      aproape(ab, `${tip} ariePal`, r.arii.corp + r.arii.front, a.ariePal, 1e-6);
      egal(ab, `${tip} repere`, r.panouri.length, a.repere);
    }
    expect(ab).toEqual([]);
  });

  it('bucataria in L din spec-ul exemplu (0,02 pe totaluri si cost; exact pe vanzare, repere, placi de blat, imbinari)', () => {
    const q = citeste('kitchen-L.quote.json');
    const spec = citeste('furniture-spec.v1.example.json');
    expect(spec.schema).toBe(FURNITURE_SPEC_SCHEMA);
    const conv = specToOffer(spec, catalog);
    expect(conv.ok).toBe(true);
    const oferta: Offer = { camere: conv.camere, corpuri: conv.corpuri, extra: conv.extra, ajustari: conv.ajustari || {} };
    const nestedSheets = placiNestingDin(cutList(oferta, catalog, opt));
    const t = priceOffer(oferta, catalog, { today: AZI, nestedSheets });
    const ab: Abateri = [];
    const chei: Record<string, number> = { cost: t.cost, materiale: t.mat, feronerie: t.fer, manopera: t.man, produse: t.produse, net: t.net, tva: t.tva, final: t.final, ore: t.ore };
    for (const [k, v] of Object.entries(q.totaluri as Record<string, number>)) aproape(ab, `totaluri.${k}`, chei[k], v, 0.02);
    egal(ab, 'numar corpuri', conv.corpuri.length, q.corpuri.length);
    for (const f of q.corpuri) {
      const c = conv.corpuri.find((x: { id: string }) => x.id === f.id);
      if (!c) { ab.push(`lipseste corpul ${f.id}`); continue; }
      const r = pret(c, catalog);
      aproape(ab, `${f.id} cost`, r.costuri.total, f.cost, 0.02);
      egal(ab, `${f.id} vanzare`, r.costuri.vanzare, f.vanzare);
      egal(ab, `${f.id} repere`, r.panouri.length, f.repere);
    }
    for (const f of q.camere) {
      const rc = t.camereCalc[f.id];
      if (!rc) { ab.push(`lipseste camera ${f.id}`); continue; }
      aproape(ab, `${f.id} cost`, rc.cost.total, f.cost, 0.02);
      egal(ab, `${f.id} placi blat`, rc.blat.placi, f.blatPlaci);
      egal(ab, `${f.id} imbinari`, rc.blat.imbinari, f.imbinari);
    }
    const deb = cutList(oferta, catalog, { today: AZI, nestedSheets });
    egal(ab, 'repere debitare', deb.repere.length, q.debitare.repere);
    expect(ab).toEqual([]);
  });

  it('corpurile: optiuni x variante de catalog, cu liniile de necesar (id, lungime, cantitate)', () => {
    const f = citeste('corpuri-extins.json');
    expect(f.cazuri.length).toBeGreaterThanOrEqual(1000);
    const cataloage: Record<string, Catalog> = Object.fromEntries(Object.entries(f.variante).map(([k, v]) => [k, aplicaVarianta(catalog, v)]));
    const ab: Abateri = [];
    for (const c of f.cazuri) {
      const cat = cataloage[c.varianta];
      const acum = proiectCorp(pret(corpDin(tipuri, c.tip, c.supra, cat), cat));
      const a = c.rezultat;
      aproape(ab, `${c.id} total`, acum.total, a.total, 0.005);
      egal(ab, `${c.id} vanzare`, acum.vanzare, a.vanzare);
      for (const k of ['ore', 'oreCorp', 'oreOperatii', 'ariePal']) aproape(ab, `${c.id} ${k}`, acum[k], a[k], 1e-6);
      for (const k of ['repere', 'panouri', 'feronerie', 'consumabile']) egal(ab, `${c.id} ${k}`, acum[k], a[k]);
    }
    expect(ab).toEqual([]);
  });

  it('ofertele: placi intregi x manopera x ajustari, cu necesarul si debitarea', () => {
    const f = citeste('oferte-extins.json');
    expect(f.cazuri.length).toBe(36);
    const ab: Abateri = [];
    for (const c of f.cazuri) {
      const cat = aplicaVarianta(catalog, f.variante[c.varianta]);
      const acum = proiectOferta(fn, construiesteOferta(tipuri, f.oferte[c.oferta], cat, f.ajustari[c.ajustari]), cat, AZI);
      const a = c.rezultat;
      for (const [k, v] of Object.entries(a.totaluri as Record<string, number>)) aproape(ab, `${c.id} totaluri.${k}`, acum.totaluri[k], v, 0.02);
      egal(ab, `${c.id} livrare`, acum.livrare, a.livrare);
      egal(ab, `${c.id} numar camere`, acum.camere.length, a.camere.length);
      a.camere.forEach((cam: [string, number, ...unknown[]], i: number) => {
        const x = acum.camere[i];
        egal(ab, `${c.id} camera ${cam[0]}`, [x[0], ...x.slice(2)], [cam[0], ...cam.slice(2)]);
        aproape(ab, `${c.id} camera ${cam[0]} cost`, x[1], cam[1], 0.02);
      });
      egal(ab, `${c.id} necesar`, acum.necesar, a.necesar);
      egal(ab, `${c.id} debitare`, acum.debitare, a.debitare);
    }
    expect(ab).toEqual([]);
  });
});
