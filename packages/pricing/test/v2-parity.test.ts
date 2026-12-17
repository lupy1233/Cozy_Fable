/* Paritatea motorului v2 cu motorul vechi (OR-2, docs/20): cu setul de retete v1 si catalogul de azi,
   v2 da acelasi rezultat ca src/legacy pe tot setul de aur extins (1032 de corpuri, 36 de oferte).
   Se compara INTREGUL rezultat vechi (linii cu pret unitar si valoare, costuri, repere cu muchii, avertizari),
   nu doar proiectia din testele de aur. v2 poate avea campuri in plus (rol, materialId, manopera B), nu altfel.
   Toleranta, fixata de la inceput: texte, id-uri si cantitati exacte; numerele la 1e-9 relativ (mult sub un ban). */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as motor from '../src/legacy/motor.js';
import * as debitare from '../src/legacy/debitare.js';
import * as tipuri from '../src/legacy/tipuri-corpuri.js';
import * as v2 from '../src/v2/engine';
import * as v2deb from '../src/v2/cut-list';
import { AZI, aplicaVarianta, clona, construiesteOferta, corpDin, placiNestingDin } from './harness.mjs';

const FIX = path.join(__dirname, 'fixtures');
const citeste = (f: string) => JSON.parse(fs.readFileSync(path.join(FIX, f), 'utf8'));
const catalog = citeste('catalog.snapshot.json');

/* comparatie adanca: tot ce are rezultatul vechi trebuie sa fie identic in v2 */
export function abateri(vechi: unknown, nou: unknown, cale = '', ab: string[] = [], max = 40): string[] {
  if (ab.length >= max) return ab;
  if (typeof vechi === 'number' && typeof nou === 'number') {
    const ok = Number.isNaN(vechi) ? Number.isNaN(nou) : vechi === nou || Math.abs(vechi - nou) <= 1e-9 * Math.max(1, Math.abs(vechi));
    if (!ok) ab.push(`${cale}: ${nou} ≠ ${vechi}`);
    return ab;
  }
  if (vechi === null || typeof vechi !== 'object') {
    if (vechi !== nou) ab.push(`${cale}: ${JSON.stringify(nou)} ≠ ${JSON.stringify(vechi)}`);
    return ab;
  }
  if (nou === null || typeof nou !== 'object') { ab.push(`${cale}: lipseste (${JSON.stringify(nou)})`); return ab; }
  if (Array.isArray(vechi)) {
    if (!Array.isArray(nou) || nou.length !== vechi.length) {
      ab.push(`${cale}: lungime ${Array.isArray(nou) ? nou.length : 'nu e lista'} ≠ ${vechi.length}`);
      return ab;
    }
    vechi.forEach((v, i) => abateri(v, nou[i], `${cale}[${i}]`, ab, max));
    return ab;
  }
  for (const [k, v] of Object.entries(vechi as Record<string, unknown>)) {
    if (typeof v === 'function') continue;
    abateri(v, (nou as Record<string, unknown>)[k], cale ? `${cale}.${k}` : k, ab, max);
  }
  return ab;
}

const opt = { azi: AZI };

describe('v2 = motorul vechi (setul de retete v1)', () => {
  it('corpurile: toate cele 1032 de cazuri, rezultatul intreg', () => {
    const f = citeste('corpuri-extins.json');
    expect(f.cazuri.length).toBeGreaterThanOrEqual(1000);
    const cataloage = Object.fromEntries(Object.entries(f.variante).map(([k, v]) => [k, aplicaVarianta(catalog, v)]));
    const ab: string[] = [];
    for (const c of f.cazuri) {
      const cat = cataloage[c.varianta];
      const corp = corpDin(tipuri, c.tip, clona(c.supra), cat);
      abateri(motor.calculeazaCorp(clona(corp), clona(cat), opt), v2.calculeazaCorp(clona(corp), clona(cat), opt), c.id, ab);
      if (ab.length >= 40) break;
    }
    expect(ab).toEqual([]);
  });

  it('bifa „Activ”: cu articolul inactiv taxat ca azi (inactiveNotCharged = false), v2 = vechiul; cu reparatia, singurele diferente sunt liniile lui', () => {
    const f = citeste('corpuri-extins.json');
    /* fotografia nu are articole inactive: o varianta marcheaza manerul (politica WARN_EXCLUDE) si suportul de picior (SKIP) */
    const cat = clona(catalog);
    for (const it of cat.feronerie) if (it.id === 'maner' || it.id === 'suport_picior') it.activ = false;
    const ab: string[] = [];
    let atinse = 0;
    for (const c of f.cazuri.filter((x: { varianta: string }) => x.varianta === 'baza')) {
      const corp = corpDin(tipuri, c.tip, clona(c.supra), cat);
      const vechi = motor.calculeazaCorp(clona(corp), clona(cat), opt);
      abateri(vechi, v2.calculeazaCorp(clona(corp), clona(cat), { ...opt, inactiveNotCharged: false }), `${c.id} (vechi)`, ab);
      const nou = v2.calculeazaCorp(clona(corp), clona(cat), opt);
      /* asteptat: vechiul fara liniile articolelor inactive (doar manerul: suportul de picior era deja sarit de vechiul motor) */
      const scoase = vechi.liniiFeronerie.filter((l: { id: string }) => l.id === 'maner');
      if (scoase.length) atinse++;
      const minus = scoase.reduce((s: number, l: { val: number }) => s + l.val, 0);
      abateri(vechi.liniiFeronerie.filter((l: { id: string }) => l.id !== 'maner'), nou.liniiFeronerie, `${c.id} linii`, ab);
      abateri(vechi.costuri.feronerie - minus, nou.costuri.feronerie, `${c.id} cost feronerie`, ab);
      abateri(vechi.costuri.total - minus, nou.costuri.total, `${c.id} cost total`, ab);
      for (const k of ['palCorp', 'palFront', 'pfl', 'cant', 'sticla', 'blat', 'contrablat', 'materiale', 'consumabile', 'manopera'])
        abateri(vechi.costuri[k], nou.costuri[k], `${c.id} costuri.${k}`, ab);
      const avertNoi = nou.avertizari.filter((a: string) => !vechi.avertizari.includes(a));
      abateri(scoase.length ? [`Feroneria „${scoase[0].nume.replace(/ — \d+ mm$/, '')}" e inactivă în catalog — ${scoase[0].buc} buc NU au fost incluse în preț.`] : [], avertNoi, `${c.id} avertizari noi`, ab);
      if (ab.length >= 40) break;
    }
    expect(ab).toEqual([]);
    expect(atinse).toBeGreaterThan(50);
  });

  it('ofertele: toate cele 36, cu totalurile, camerele, debitarea si necesarul', () => {
    const f = citeste('oferte-extins.json');
    expect(f.cazuri.length).toBe(36);
    const ab: string[] = [];
    for (const c of f.cazuri) {
      const cat = aplicaVarianta(catalog, f.variante[c.varianta]);
      const oferta = construiesteOferta(tipuri, f.oferte[c.oferta], cat, f.ajustari[c.ajustari]);
      const debVechi = debitare.listaDebitare(clona(oferta), clona(cat), opt);
      const debNou = v2deb.listaDebitare(clona(oferta), clona(cat), opt);
      abateri(debVechi, debNou, `${c.id} debitare (fara placi)`, ab);
      const o2 = { azi: AZI, placiNesting: placiNestingDin(debVechi) };
      abateri(motor.totaluriOferta(clona(oferta), clona(cat), o2), v2.totaluriOferta(clona(oferta), clona(cat), o2), `${c.id} totaluri`, ab);
      abateri(debitare.listaDebitare(clona(oferta), clona(cat), o2), v2deb.listaDebitare(clona(oferta), clona(cat), o2), `${c.id} debitare`, ab);
      abateri(motor.necesarAprovizionare(clona(oferta), clona(cat), o2), v2.necesarAprovizionare(clona(oferta), clona(cat), o2), `${c.id} necesar`, ab);
      if (ab.length >= 40) break;
    }
    expect(ab).toEqual([]);
  });
});
