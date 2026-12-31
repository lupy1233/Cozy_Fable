/* Productie: fisele si etichetele tiparite. Ce se verifica: fiecare piesa apare, textul din proiect nu devine HTML, nicio cota
   lipsa, doar semne din fontul documentelor, nicio suma de bani, piesele cu erori fara desen si fara cod de bare. */
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { code128, productionLabelsHtml, productionSheetsHtml, STEP_PAGES_MAX, type ProductionDocumentInfo } from '../src/production/export/documents';
import { cutLines } from '../src/production/export/cut-files';
import { productionResult } from '../src/production/model';
import { assemblySteps } from '../src/production/steps';
import type { ProductionResult } from '../src/production/types';
import { AZI, clona } from './harness.mjs';
import { corp, project, sampleOffer } from './production-fixtures';

const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'catalog.snapshot.json'), 'utf8'));
const INFO: ProductionDocumentInfo = { projectNumber: 'OF-0001 <script>alert(1)</script> & "grădină"', versionNo: 2, day: '2026-12-25', companyName: 'Firma <b>de probă</b>' };
/* unicode-range-ul fontului incorporat (apps/backend, document-font.ts): in afara lui PDF-ul ar lua un font de pe server */
const inFont = (c: number) => c <= 0xff || (c >= 0x100 && c <= 0x2ff) || (c >= 0x1e00 && c <= 0x1eff) || (c >= 0x2000 && c <= 0x206f) || [0x20ac, 0x2122, 0x2191, 0x2193, 0x2212, 0x2215].includes(c);
let result: ProductionResult, sheets: string, labels: string;
beforeAll(() => { result = productionResult(sampleOffer(), clona(catalog), { azi: AZI }); sheets = productionSheetsHtml(result, INFO); labels = productionLabelsHtml(result, INFO); });

describe('productie — documentele tiparite', () => {
  it('fisele au fiecare piesa, fiecare placa si fiecare desen; textul strain ramane text', () => {
    for (const p of result.model.parts) expect(sheets).toContain(`>${p.id}<`);
    for (const m of result.plan.materials) expect(sheets).toContain(`din ${m.sheetCount} · `);
    expect(sheets).toContain(result.fingerprint);
    for (const html of [sheets, labels]) {
      expect(html).not.toMatch(/<script|<b>de probă/i);
      expect(html).not.toMatch(/undefined|NaN|\[object|Infinity/);
      expect([...new Set(html)].filter((c) => !inFont(c.codePointAt(0) as number))).toEqual([]);
      expect(html).not.toMatch(/\blei\b|\bRON\b|TVA|pret|preț/i);
      expect(html).not.toMatch(/https?:\/\/(?!www\.w3\.org)/);
      for (const tag of ['div', 'section', 'table', 'svg', 'text', 'g', 'tr', 'td']) expect((html.match(new RegExp(`<${tag}[ >]`, 'g')) ?? []).length, tag).toBe((html.match(new RegExp(`</${tag}>`, 'g')) ?? []).length);
    }
    expect(sheets).toContain('OF-0001 &lt;script&gt;');
  });

  it('desenele la fel apar o data, cu toate codurile; fiecare piesa cu gauri trimite la desenul ei', () => {
    const drawings = (sheets.match(/<div class="draw">/g) ?? []).length, drilled = result.model.parts.filter((p) => p.ops.length);
    expect(drawings).toBeGreaterThan(20);
    expect(drawings).toBeLessThan(drilled.length * 2);
    const listed = [...sheets.matchAll(/<div class="tag"><b>D\d+<\/b><span>([^<]*)<\/span>/g)].flatMap((m) => m[1].split(', '));
    for (const p of drilled) expect(listed.some((n) => n === p.id || n === `${p.id}_2`), p.id).toBe(true);
    /* doua placi cu aceleasi cote si gauri au acelasi desen, si cand sunt in acelasi corp (numerele imbinarilor lor difera) */
    const no = new Map([...sheets.matchAll(/<div class="tag"><b>(D\d+)<\/b><span>([^<]*)<\/span>/g)].flatMap((m) => m[2].split(', ').map((code) => [code, m[1]] as const)));
    const looks = new Map<string, { id: string; cabinetId: string }>();
    for (const p of drilled) {
      const look = JSON.stringify([p.name, p.materialName, p.thickness, p.length, p.width, p.cutLength, p.cutWidth, p.edges, p.hinge, p.position, p.ops], (k, v) => (k === 'jointId' ? undefined : v));
      const first = looks.get(look);
      if (!first) { looks.set(look, p); continue; }
      expect(no.get(p.id), `${p.id} ca ${first.id}`).toBe(no.get(first.id));
    }
    /* doua usi la fel, una peste alta: doua piese in lista (celule diferite), un singur desen, cu amandoua codurile si cu totalul lor */
    const cell = { type: 'DOOR', fill: 'SHELVES', count: 1, heightMm: 900 };
    const two = project([corp('corp_baza', { latime: 500, inaltime: 1854, adancime: 400, usi: 0, sertare: 0, polite: 0, zones: { columns: [{ cells: [cell, cell] }] } })]);
    const doors = two.model.parts.filter((p) => p.kind === 'DOOR'), html = productionSheetsHtml(two, INFO);
    expect(doors.length).toBe(2);
    const own = [...html.matchAll(/<div class="draw">.*?<\/svg>/gs)].map((m) => m[0]).filter((d) => d.includes(`<span>${doors[0].id}, ${doors[1].id}</span>`));
    expect(own).toHaveLength(1);
    expect(own[0]).toContain('2 piese</span>');
    expect(own[0].replace(/<[^>]+>/g, ' ')).toMatch(/·\s*2\s+buc/);
  });

  it('cate o eticheta pe bucata, cu programul in codul de bare; piesele cu erori nu au desen si cod', () => {
    expect((labels.match(/<div class="label(?: long)?">/g) ?? []).length).toBe(result.model.parts.reduce((s, p) => s + p.quantity, 0));
    expect((labels.match(/class="bar"/g) ?? []).length).toBe(result.model.parts.filter((p) => p.ops.length).reduce((s, p) => s + p.quantity, 0));
    const bad = clona(result) as ProductionResult, part = bad.model.parts.find((p) => p.ops.length)!;
    bad.model.issues.push({ code: 'X', severity: 'ERROR', partId: part.id, cabinetId: part.cabinetId, cabinetNo: part.cabinetNo, message: 'Găuri suprapuse.' });
    const html = productionSheetsHtml(bad, INFO);
    expect(html).toContain('Fără desen, au erori:');
    expect(html).not.toContain(`Desenul piesei ${part.id},`);
    expect((productionLabelsHtml(bad, INFO).match(/class="bar"/g) ?? []).length).toBe((labels.match(/class="bar"/g) ?? []).length - part.quantity);
  });

  it('codul de bare e Code 128 B valid', () => {
    /* A = 10100011000, 0 = 10011101100, 1 = 10011100110, - = 10011011100 (tabelul standard) */
    const bits = (s: string) => [...s].map((w, i) => (i % 2 ? '0' : '1').repeat(Number(w))).join('');
    expect(bits(code128('A0-1'))).toBe('11010010000' + '10100011000' + '10011101100' + '10011011100' + '10011100110' + bits(code128('A0-1')).slice(55, 66) + '1100011101011');
    /* suma de control: (104 + Σ pozitie × valoare) mod 103, scrisa inaintea semnului de oprire */
    const all = [...Array(95)].map((_, v) => code128(String.fromCharCode(32 + v)).slice(6, 12));
    expect(new Set(all).size).toBe(95);
    for (const p of all) { expect([...p].reduce((s, w) => s + Number(w), 0)).toBe(11); expect((Number(p[0]) + Number(p[2]) + Number(p[4])) % 2).toBe(0); }
    const text = 'C15-01_2', check = [...text].reduce((s, c, i) => s + (c.charCodeAt(0) - 32) * (i + 1), 104) % 103;
    if (check < 95) expect(code128(text).slice(-13, -7)).toBe(all[check]);
    expect(() => code128('ș')).toThrow();
  });

  it('planul de debitare spune pe placa piesei ca nu se taie la cota din lista; aceeasi observatie se scrie o data', () => {
    const r = project([corp('dor_comoda'), corp('dor_comoda'), corp('buc_baza')], { runners: { ball: 'TANDEM_560H' } }), html = productionSheetsHtml(r, INFO);
    const lines = cutLines(r.model).flatMap((l) => l.notes), bottoms = r.model.parts.filter((p) => ['BOX_SIDE', 'BOX_FRONT', 'BOX_BACK'].includes(p.kind)).map((p) => p.id);
    expect(bottoms.length).toBeGreaterThanOrEqual(2);
    expect(new Set(lines.flatMap((n) => n.parts))).toEqual(new Set(bottoms));
    const pages = html.split('<section class="page">').filter((s) => s.includes('class="pieces"'));
    let seen = 0;
    for (const page of pages) {
      const here = bottoms.filter((id) => page.includes(`<span class="code">${id} !</span>`));
      /* nicio piesa buna nu e insemnata, nicio placa a cutiei nu scapa neinsemnata */
      expect(page.split(' !</span>').length - 1).toBe(here.length);
      for (const id of bottoms) expect(page.includes(`<span class="code">${id}</span>`), id).toBe(false);
      expect(page.includes('! = citiți întâi observația')).toBe(here.length > 0);
      if (!here.length) { expect(page).not.toContain('class="issue'); continue; }
      seen += 1;
      for (const { text, parts } of lines) if (parts.some((id) => here.includes(id))) {
        expect(page.split(`</b> ${text}.</div>`).length - 1, text).toBe(1);
        const ids = here.filter((id) => lines.some((n) => n.text === text && n.parts.includes(id)));
        expect(page).toContain(`<div class="issue WARN"><b>${ids.join(', ')}:</b> ${text}.</div>`);
      }
    }
    expect(seen).toBeGreaterThan(0);
    /* fara astfel de piese: planul e ca inainte */
    const plain = productionSheetsHtml(project([corp('buc_baza')]), INFO).split('<section class="page">').filter((s) => s.includes('class="pieces"')).join('');
    expect(plain).not.toMatch(/ !<\/span>|class="issue/);
  });
  it('multe observatii diferite pe o placa: primele opt se scriu, restul trimit la lista de debitare; piesa cu eroare ramane la „Nu tăiați încă”', () => {
    const r = project(Array.from({ length: 24 }, (_, i) => corp('dor_noptiera', { latime: 400 + i * 7, sertare: 2, usi: 0 })), { runners: { ball: 'TANDEM_560H' } }), html = productionSheetsHtml(r, INFO);
    const pages = html.split('<section class="page">').filter((s) => s.includes('class="pieces"'));
    for (const page of pages) expect(page.split('<div class="issue').length - 1).toBeLessThanOrEqual(9);
    expect(pages.some((p) => /<div class="issue WARN"><b>[^<]+:<\/b> (are|au) alte observații; citiți-le în „Listă de debitare” din fila Fișiere, coloana „Observații”\./.test(p))).toBe(true);
    const sliding = project([corp('dor_dulap_glisant')]), door = sliding.model.parts.find((p) => p.kind === 'SLIDING_DOOR')!.id;
    const withDoor = productionSheetsHtml(sliding, INFO).split('<section class="page">').filter((s) => s.includes(`<span class="code">${door} !</span>`));
    expect(withDoor.length).toBeGreaterThan(0);
    for (const page of withDoor) { expect(page).toContain(`<b>Nu tăiați încă ${door}:</b>`); expect(page).not.toMatch(new RegExp(`issue WARN"><b>[^<]*${door}`)); }
  });
  it('montajul pas cu pas: o pagina la fiecare corp, cu un desen, piesele, feroneria si nota fiecarui pas', () => {
    const page = (no: string) => sheets.split('<section class="page">').find((s) => s.includes(`<h2>${no} · Montajul pas cu pas</h2>`));
    let pages = 0;
    for (const c of result.model.cabinets) {
      const steps = assemblySteps(result.model, c.id), own = page(c.no);
      /* corpul fara imbinari in program are un singur pas: nimic de aratat in plus */
      if (steps.length < 2) { expect(own, c.no).toBeUndefined(); continue; }
      pages += 1;
      expect(own!.split('<div class="step">').length - 1, c.no).toBe(steps.length);
      expect(own!.match(/data-step="[A-Z_]+"/g)).toEqual(steps.map((s) => `data-step="${s.kind}"`));
      expect(own).toContain(`· ${steps.length} pași</span>`);
    }
    expect(pages).toBeGreaterThan(10);
    const base = page(result.model.cabinets.find((c) => c.type === 'buc_baza')!.no)!;
    for (const text of ['1. Pregătiți plăcile pe masă', '8 bolțuri de excentric', '4 excentrice', 'Strângeți excentricele abia acum', 'Măsurați ambele diagonale înainte să fixați spatele. Dacă diferă cu peste 1 mm, împingeți pe cea lungă până sunt egale.']) expect(base).toContain(text);
    /* pasii multi stau cate patru pe rand, ca montajul sa incapa pe o singura coala */
    const wardrobe = result.model.cabinets.find((c) => c.type === 'dor_dulap')!;
    expect(assemblySteps(result.model, wardrobe.id).length).toBeGreaterThan(9);
    expect(page(wardrobe.no)).toContain('repeat(4,1fr)');
    expect(page(wardrobe.no)).toMatch(/2 perechi de glisiere/);
  });
  it('montajul nu incetineste proiectele mari: peste limita paginile lui lipsesc, iar fisa spune unde se vede', () => {
    const many = (n: number) => productionSheetsHtml(project(Array.from({ length: n }, () => corp('buc_baza'))), INFO);
    const some = many(2), lots = many(STEP_PAGES_MAX + 1);
    expect([some.split('class="steps"').length - 1, some.includes('cu butonul „Montaj”')]).toEqual([2, false]);
    expect([lots.split('class="steps"').length - 1, lots.includes('cu butonul „Montaj”')]).toEqual([0, true]);
  });

  it('merge si fara nicio placa', () => {
    const empty = productionResult({ corpuri: [], camere: [] }, clona(catalog), { azi: AZI });
    expect(productionSheetsHtml(empty, { ...INFO, versionNo: null })).toContain('ciornă');
    expect(productionLabelsHtml(empty, INFO)).toContain('</html>');
  });
});
