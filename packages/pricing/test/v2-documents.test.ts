/* OR-4 2b — functiile documentelor (QuotingDocumentsService): CSV-ul necesarului pe furnizor (cu si fara preturile de
   achizitie, D-OR-26), CSV-ul listei de debitare si etichetele, desenul placii. Fara nicio schimbare de pret: aceleasi
   rezultate ale motorului, doar scrise altfel. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as tipuri from '../src/legacy/tipuri-corpuri.js';
import { cutLabels, cutListCsv, cutListV2, sheetSvg, supplierNeedsCsv, supplyNeedsV2 } from '../src/index';
import { AZI, OFERTE, construiesteOferta } from './harness.mjs';

const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'catalog.snapshot.json'), 'utf8'));
const opts = { today: AZI };
const oferta = () => {
  const o = construiesteOferta(tipuri, OFERTE.bucatarie, catalog) as { extra?: unknown[] };
  // o linie extra cu pret de cost canar si un nume care ar fi o formula in Excel
  o.extra = [{ nume: '=HYPERLINK("x")', cant: 2, pret: 123.4567, furnizor: 'Furnizor de proba', cod: 'X-1', um: 'buc' }];
  return o;
};

function needs() {
  const o = oferta();
  const cut = cutListV2(o as never, catalog, opts) as unknown as { peMaterial: Record<string, { id: string; nesting?: { nrPlaci: number } }> };
  const nestedSheets: Record<string, { nrPlaci: number }> = {};
  for (const g of Object.values(cut.peMaterial)) if (g.nesting) nestedSheets[g.id] = { nrPlaci: g.nesting.nrPlaci };
  return supplyNeedsV2(o as never, catalog, { ...opts, nestedSheets });
}

const rows = (csv: string) => csv.replace(/^﻿/, '').trim().split('\r\n').map((l) => l.split(';'));

describe('necesarul pe furnizor ca CSV (D-OR-26)', () => {
  it('fara preturi: nicio coloana de pret, niciun pret de achizitie in text; cantitatile si codurile raman', () => {
    const csv = supplierNeedsCsv(needs(), { withPrices: false });
    const r = rows(csv);
    expect(r[0]).toEqual(['Secțiune', 'Furnizor', 'Articol', 'Cod', 'Cantitate', 'UM']);
    expect(r.every((l) => l.length === 6)).toBe(true);
    expect(csv).not.toMatch(/123[,.]46|123[,.]4567|246[,.]91/);
    // feroneria si placile, cu furnizor si cod
    expect(r.some((l) => l[0] === 'Feronerie' && l[3] !== '')).toBe(true);
    expect(r.some((l) => l[0] === 'Plăci' && Number(l[4]) > 0)).toBe(true);
    const extra = r.find((l) => l[0] === 'Elemente suplimentare')!;
    expect(extra).toEqual(['Elemente suplimentare', 'Furnizor de proba', `"'=HYPERLINK(""x"")"`, 'X-1', '2', 'buc']);
  });

  it('cu preturi: pretul unitar si valoarea pe fiecare linie cu pret; control pozitiv pe linia canar', () => {
    const csv = supplierNeedsCsv(needs(), { withPrices: true });
    const r = rows(csv);
    expect(r[0].slice(6)).toEqual(['Preț unitar (lei, fără TVA)', 'Valoare (lei, fără TVA)']);
    const extra = r.find((l) => l[0] === 'Elemente suplimentare')!;
    expect(extra.slice(6)).toEqual(['123,46', '246,91']);
    expect(r.filter((l) => l[0] === 'Feronerie').every((l) => l[6] !== '' && l[7] !== '')).toBe(true);
  });

  it('cantul subtire si cel gros sunt articolele rolurilor, fiecare pe linia lui', () => {
    const n = needs() as unknown as { cant: { articol04: { id: string } | null; articol2: { id: string } | null; comanda04: number; comanda2: number } };
    const r = rows(supplierNeedsCsv(n as never, { withPrices: false })).filter((l) => l[0] === 'Cant ABS');
    expect(r.length).toBe([n.cant.comanda04, n.cant.comanda2].filter((x) => x > 0).length);
    if (n.cant.comanda04 > 0) expect(r[0][4]).toBe(String(n.cant.comanda04));
  });
});

describe('lista de debitare, etichetele, desenul placii', () => {
  it('CSV-ul listei are o linie pe reper; etichetele, cate una pe bucata', () => {
    const list = cutListV2(oferta() as never, catalog, opts);
    const r = rows(cutListCsv(list));
    expect(r.length - 1).toBe(list.repere.length);
    const labels = cutLabels(list);
    expect(labels.length).toBe(list.repere.reduce((n: number, x: { buc: number }) => n + x.buc, 0));
  });

  it('desenul unei placi din nesting e un SVG cu un dreptunghi pe piesa asezata', () => {
    const list = cutListV2(oferta() as never, catalog, opts) as unknown as { peMaterial: Record<string, { nesting?: { placi: { plasari: unknown[] }[] } }> };
    const sheet = Object.values(list.peMaterial).find((g) => g.nesting)!.nesting!.placi[0];
    const svg = sheetSvg(sheet, { latimePx: 600 });
    expect(svg.startsWith('<svg')).toBe(true);
    // un dreptunghi pe piesa (+ resturile, punctate)
    expect((svg.match(/<rect /g) ?? []).length).toBeGreaterThanOrEqual(sheet.plasari.length);
  });
});
