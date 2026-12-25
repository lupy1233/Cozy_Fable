/* Productie: fisele si etichetele tiparite. Ce se verifica: fiecare piesa apare, textul din proiect nu devine HTML, nicio cota
   lipsa, doar semne din fontul documentelor, nicio suma de bani, piesele cu erori fara desen si fara cod de bare. */
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { code128, productionLabelsHtml, productionSheetsHtml, type ProductionDocumentInfo } from '../src/production/export/documents';
import { productionResult } from '../src/production/model';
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
      expect(html).not.toMatch(/<script|<b>de probă|undefined|NaN|\[object|Infinity/);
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

  it('merge si fara nicio placa', () => {
    const empty = productionResult({ corpuri: [], camere: [] }, clona(catalog), { azi: AZI });
    expect(productionSheetsHtml(empty, { ...INFO, versionNo: null })).toContain('ciornă');
    expect(productionLabelsHtml(empty, INFO)).toContain('</html>');
  });
});
