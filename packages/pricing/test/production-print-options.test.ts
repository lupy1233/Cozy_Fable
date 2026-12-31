/* Productie: ce se poate alege la tiparire. Ordinea etichetelor schimba doar locul lor (aceleasi bucati, fiecare o data), iar
   partile fiselor, puse la un loc, au fiecare pagina o singura data. Fara optiuni, documentele raman cele obisnuite. */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { computeDraft, type DraftJob } from '../src/compute/draft-compute';
import { resolveCatalog } from '../src/index';
import { cutLines, cutSizeNotes } from '../src/production/export/cut-files';
import { code128, LABELS_PER_PAGE, PRODUCTION_SECTIONS, productionLabelsHtml, productionSheetsHtml, STEP_PAGES_MAX, type LabelOptions, type ProductionDocumentInfo, type ProductionSection } from '../src/production/export/documents';
import { LABEL_ORDERS, labelSequence } from '../src/production/label-order';
import { productionResult } from '../src/production/model';
import { programsFor } from '../src/production/programs';
import { sawSteps } from '../src/production/saw-steps';
import type { ProductionResult } from '../src/production/types';
import { blockedParts } from '../src/production/validate';
import { AZI, clona } from './harness.mjs';
import { corp, project, sampleOffer } from './production-fixtures';

const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'catalog.snapshot.json'), 'utf8'));
const INFO: ProductionDocumentInfo = { projectNumber: 'OF-0001 <script>alert(1)</script>', versionNo: 2, day: '2026-12-25', companyName: 'Firma <b>de probă</b>' };
const inFont = (c: number) => c <= 0xff || (c >= 0x100 && c <= 0x2ff) || (c >= 0x1e00 && c <= 0x1eff) || (c >= 0x2000 && c <= 0x206f) || [0x20ac, 0x2122, 0x2191, 0x2193, 0x2212, 0x2215].includes(c);
/* marcaj strain sau valori lipsa; bani (un document de productie nu are preturi) */
const FOREIGN = /<script|<b>de probă/i, BROKEN = /undefined|NaN|\[object|Infinity/, MONEY = /\blei\b|\bRON\b|TVA|preț/i;
const wrong = (html: string) => html.match(FOREIGN) ?? html.match(BROKEN) ?? html.match(MONEY);
const mm = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');
const total = (r: ProductionResult) => r.model.parts.reduce((s, p) => s + p.quantity, 0);

let sample: ProductionResult, mixed: ProductionResult;
beforeAll(() => {
  sample = productionResult(sampleOffer(), clona(catalog), { azi: AZI });
  /* ce lipseste din proiectul de proba: placi care se repeta, piese comandate gata, sertare metalice */
  mixed = project([{ ...corp('buc_baza'), cantitate: 30 }, corp('liv_vitrina', { optiuni: { sticla: true } }), corp('buc_sertare', { optiuni: { tipSertar: 'tandembox' }, cantitate: 3 }), corp('dor_dulap_glisant', { latime: 1800, inaltime: 2300, adancime: 650, usi: 2, polite: 3 })]);
});
const both = (): [string, ProductionResult][] => [['proiectul de proba', sample], ['celelalte feluri', mixed]];

/* eticheta citita de pe hartie */
interface Label { id: string; copy: number; of: number; marked: boolean; html: string }
function read(html: string): Label[] {
  return html.split(/(?=<div class="label[ "])/).slice(1).map((l) => {
    const code = /<div class="code">([^<! ]+)( !)?/.exec(l)!, copy = /bucata <b>(\d+)<\/b> din (\d+)</.exec(l)!;
    return { id: code[1], copy: Number(copy[1]), of: Number(copy[2]), marked: !!code[2], html: l };
  });
}
const keys = (labels: Label[]) => labels.map((l) => `${l.id}#${l.copy}/${l.of}`);
/* codul de bare, citit din latimea barelor desenate */
function scan(html: string): string | null {
  const bar = /<svg class="bar"[^>]*>(.*?)<\/svg>/s.exec(html);
  if (!bar) return null;
  const rects = [...bar[1].matchAll(/x="(\d+)" y="0" width="(\d+)"/g)].map((m) => [Number(m[1]), Number(m[2])]);
  const widths = rects.flatMap(([x, w], i) => (i + 1 < rects.length ? [w, rects[i + 1][0] - x - w] : [w])).join('');
  const letters = new Map([...Array(95)].map((_, v) => [code128(String.fromCharCode(32 + v)).slice(6, 12), String.fromCharCode(32 + v)]));
  /* 6 latimi de semn; la capete semnul de pornire, respectiv suma de control si semnul de oprire (7 latimi) */
  return widths.slice(6, -13).match(/.{6}/g)!.map((x) => letters.get(x) ?? '?').join('');
}

describe('productie — etichetele, in ordinea aleasa', () => {
  it('fara optiuni: documentul obisnuit, fara niciun semn nou', () => {
    for (const [name, r] of both()) {
      const html = productionLabelsHtml(r, INFO);
      expect(productionLabelsHtml(r, INFO, undefined) === html, name).toBe(true);
      expect(html).not.toMatch(/class="(?:at|line|saw)"|\btight\b|NU TĂIAȚI|NU SE TAIE| !<|Placa \d|fără găuri<|\.label \.at/);
      expect(keys(read(html))).toEqual(r.model.parts.flatMap((p) => Array.from({ length: p.quantity }, (_, i) => `${p.id}#${i + 1}/${p.quantity}`)));
    }
  });

  it('orice ordine: aceleasi bucati, fiecare o data, pe tot atatea coli', () => {
    for (const [name, r] of both()) {
      const plain = keys(read(productionLabelsHtml(r, INFO))).sort();
      expect(plain).toHaveLength(total(r));
      for (const order of [undefined, ...LABEL_ORDERS]) {
        const html = productionLabelsHtml(r, INFO, { order }), labels = read(html), seen = new Map<string, number>();
        expect(keys(labels).sort(), `${name}, ${order}`).toEqual(plain);
        /* „bucata k din n” creste in ordinea in care ies etichetele */
        for (const l of labels) { expect(l.copy, l.id).toBe((seen.get(l.id) ?? 0) + 1); seen.set(l.id, l.copy); }
        expect(html.split('<div class="sheet">').length - 1).toBe(Math.ceil(labels.length / LABELS_PER_PAGE));
      }
      expect(keys(read(productionLabelsHtml(r, INFO, {})))).toEqual(keys(read(productionLabelsHtml(r, INFO))));
    }
  });

  it('ordinea taierii: placa cu placa, piesele cum cad; cele oprite sau comandate gata raman la urma', () => {
    for (const [name, r] of both()) {
      const wrong = blockedParts(r.model), expected: [string, string][] = [];
      for (const m of r.plan.materials) {
        let no = 0;
        for (const s of m.sheets) for (let k = 0; k < s.repeat; k++) {
          no += 1;
          /* ordinea luata direct din pasii taierii (o placa fara taieturi da o singura piesa) */
          const steps = sawSteps(s, r.plan.settings), fallen = steps.length ? steps.flatMap((x) => x.off.flatMap((o) => (o.kind === 'PIECE' ? [s.pieces[o.piece].partId] : []))) : s.pieces.map((p) => p.partId);
          expect(fallen).toHaveLength(s.pieces.length);
          const own = fallen.filter((id) => !wrong.has(id));
          own.forEach((id, i) => expected.push([id, `<b>Placa ${no}</b> din ${m.sheetCount}<br>piesa ${i + 1} din ${own.length}`]));
        }
      }
      const labels = read(productionLabelsHtml(r, INFO, { order: 'SAW' })), cut = labels.slice(0, expected.length), rest = labels.slice(expected.length);
      expect(cut.map((l) => l.id), name).toEqual(expected.map(([id]) => id));
      for (const [i, [id, place]] of expected.entries()) expect(cut[i].html.includes(place), `${id}: ${place}`).toBe(true);
      expect(rest.length, name).toBeGreaterThan(0);
      for (const l of rest) {
        const p = r.model.parts.find((x) => x.id === l.id)!, sheet = r.model.materials.find((m) => m.id === p.materialId)?.sheet;
        expect(wrong.has(l.id) || !sheet, l.id).toBe(true);
        expect([l.html.includes('<b>Placa '), l.html.includes('<b>Se comandă</b>')], l.id).toEqual([false, !wrong.has(l.id)]);
      }
    }
    /* proba e buna doar daca are placi care se repeta si piese comandate gata */
    expect(mixed.plan.materials.some((m) => m.sheets.some((s) => s.repeat > 1))).toBe(true);
    expect(labelSequence(mixed, 'SAW').some((x) => !x.sheet)).toBe(true);
    /* piesa mai mare decat placa isi pastreaza eticheta si spune de ce nu e pe nicio placa */
    const wide = clona(sample) as ProductionResult, s = wide.plan.materials[0].sheets[0], id = s.pieces[0].partId, m = wide.plan.materials[0];
    m.sheets = []; m.unplaced = [{ partId: id, count: 1 }];
    expect(read(productionLabelsHtml(wide, INFO, { order: 'SAW' })).find((l) => l.id === id)!.html).toContain('<b>Nu încape</b><br>pe placă');
  });

  it('ordinea furnizorului: randurile listei lui, cu codul randului langa codul piesei', () => {
    for (const [name, r] of both()) {
      const lines = cutLines(r.model), labels = read(productionLabelsHtml(r, INFO, { order: 'SUPPLIER' }));
      const expected = lines.flatMap((l) => l.parts.flatMap((p) => Array.from({ length: p.quantity }, () => [p.id, l.code])));
      expect(labels.slice(0, expected.length).map((l) => [l.id, /<span class="line">([^<]+)</.exec(l.html)?.[1]]), name).toEqual(expected);
      expect(expected.length, name).toBe(total(r));
    }
  });

  it('cota de taiat apare doar unde nu e cea finita, niciodata pe o piesa care nu se taie ca in plan', () => {
    for (const [name, r] of both()) {
      const wrong = blockedParts(r.model), other = cutSizeNotes(r.model);
      let shown = 0;
      for (const l of read(productionLabelsHtml(r, INFO, { cutSize: true }))) {
        const p = r.model.parts.find((x) => x.id === l.id)!, differs = p.cutLength !== p.length || p.cutWidth !== p.width, stopped = wrong.has(p.id) || other.has(p.id);
        expect(l.html.includes('class="saw"'), l.id).toBe(differs && !stopped);
        expect(l.html).toContain(`<div class="dims">${mm(p.length)} × ${mm(p.width)} × ${mm(p.thickness)}</div>`);
        if (differs && !stopped) { shown += 1; expect(l.html).toContain(`<div class="saw">de tăiat ${mm(p.cutLength)} × ${mm(p.cutWidth)}</div>`); }
      }
      expect(shown, name).toBeGreaterThan(0);
      expect(productionLabelsHtml(r, INFO, { order: 'SAW' })).not.toContain('class="saw"');
    }
  });

  it('piesa cu eroare si piesa cu alta cota decat in plan au semn pe cod si pe desen; celelalte, niciunul', () => {
    const kinds = new Set<string>();
    for (const [, r] of both()) {
      const wrong = blockedParts(r.model), other = cutSizeNotes(r.model);
      for (const order of LABEL_ORDERS) for (const l of read(productionLabelsHtml(r, INFO, { order, barcodeOnAll: true }))) {
        const kind = wrong.has(l.id) ? 'eroare' : other.has(l.id) ? 'alta cota' : 'buna';
        kinds.add(kind);
        expect([l.marked, l.html.includes('>NU TĂIAȚI<'), l.html.includes('>NU SE TAIE<')], l.id).toEqual([kind !== 'buna', kind === 'eroare', kind === 'alta cota']);
      }
    }
    expect([...kinds].sort()).toEqual(['alta cota', 'buna', 'eroare']);
  });

  it('codul de bare pe toate piesele: programul, unde e; altfel codul piesei. Piesa cu eroare nu are niciodata', () => {
    for (const [name, r] of both()) {
      const wrong = blockedParts(r.model);
      let bare = 0;
      for (const l of read(productionLabelsHtml(r, INFO, { barcodeOnAll: true }))) {
        const p = r.model.parts.find((x) => x.id === l.id)!, program = p.ops.length && !wrong.has(p.id) ? programsFor(p, r.rules.files)[0].name : null;
        expect(scan(l.html), l.id).toBe(wrong.has(p.id) ? null : program ?? p.id);
        if (!program && !wrong.has(p.id)) { bare += 1; expect(l.html).toContain(`${p.id} · fără găuri</div>`); }
      }
      expect(bare, name).toBeGreaterThan(0);
      /* fara optiunea aceasta, piesele fara gauri raman fara cod, ca pe etichetele obisnuite */
      const count = (html: string) => html.split('class="bar"').length - 1;
      expect(count(productionLabelsHtml(r, INFO, { order: 'SAW' }))).toBe(count(productionLabelsHtml(r, INFO)));
    }
  });

  it('orice alegere: textul strain ramane text, doar semne din font, marcaj intreg, fara bani', () => {
    const all: LabelOptions[] = LABEL_ORDERS.map((order) => ({ order, cutSize: true, barcodeOnAll: true }));
    for (const [, r] of both()) for (const o of all) {
      const html = productionLabelsHtml(r, INFO, o);
      expect(wrong(html)).toBeNull();
      expect([...new Set(html)].filter((c) => !inFont(c.codePointAt(0) as number))).toEqual([]);
      for (const tag of ['div', 'span', 'b', 'svg', 'text']) expect(html.split(new RegExp(`<${tag}[ >]`)).length, tag).toBe(html.split(`</${tag}>`).length);
    }
  });
});

/* paginile unui document: ce e inaintea primei sectiuni, apoi fiecare sectiune */
const sections = (html: string): string[] => html.slice(html.indexOf('<body>') + 6, html.lastIndexOf('</body>')).split(/(?=<section)/).map((x) => x.trim()).filter(Boolean);
const opening = (html: string): string => sections(html)[0];
/* o pagina = titlul ei si amprenta continutului: la o nepotrivire se citeste care e, nu cateva sute de mii de semne */
const page = (s: string): string => `${/<h[12]>([^<]*)/.exec(s)?.[1] ?? '?'} ${createHash('sha256').update(s).digest('hex').slice(0, 12)}`;

describe('productie — fisele, pe statii', () => {
  it('fara parti alese: documentul obisnuit; si o lista goala inseamna tot', () => {
    for (const [, r] of both()) {
      const html = productionSheetsHtml(r, INFO);
      expect(productionSheetsHtml(r, INFO, undefined) === html).toBe(true);
      expect(productionSheetsHtml(r, INFO, []) === html).toBe(true);
      expect(html).not.toMatch(/class="route"|\.route|class="first"/);
    }
  });

  it('cele patru parti la un loc au fiecare placa, corp, montaj si desen exact o data', () => {
    for (const [name, r] of both()) {
      const [summary, ...full] = sections(productionSheetsHtml(r, INFO)), parts = PRODUCTION_SECTIONS.map((x) => [x, sections(productionSheetsHtml(r, INFO, [x]))] as const);
      expect(parts.flatMap(([, s]) => s.slice(1).map(page)), name).toEqual(full.map(page));
      const own = Object.fromEntries(parts) as Record<ProductionSection, string[]>;
      /* sumarul e cel obisnuit, cu drumul piesei sub antet */
      expect(own.SUMMARY).toHaveLength(1);
      expect(own.SUMMARY[0].replace(/<div class="route">.*?<\/div><p class="first">.*?<\/p>/s, '').replace(/^<section>|<\/section>$/g, '') === summary, name).toBe(true);
      expect(own.SAW.slice(1).every((s) => s.includes('class="pieces"')) && own.SAW.length - 1).toBe(r.plan.materials.reduce((s, m) => s + m.sheets.length, 0));
      expect(own.CABINETS.filter((s) => s.includes('<th>Cotă finită</th>'))).toHaveLength(r.model.cabinets.length);
      expect(own.DRILLING[1].split('<div class="draw">').length - 1).toBeGreaterThan(5);
      for (const x of ['SAW', 'CABINETS', 'DRILLING'] as const) expect(own[x].slice(1).join('').includes('<div class="draw">'), x).toBe(x === 'DRILLING');
    }
  });

  it('fiecare parte se deschide cu proiectul, versiunea, amprenta si ce se face intai, cantul sau gaurirea', () => {
    const cutFirst = project([corp('buc_baza')], { files: { programSize: 'CUT' } });
    const stations = { SUMMARY: null, SAW: 'Debitare', CABINETS: 'Montaj', DRILLING: 'Găurire' } as const;
    for (const x of PRODUCTION_SECTIONS) for (const r of [sample, mixed, cutFirst]) {
      const html = productionSheetsHtml(r, INFO, [x]), first = opening(html), finished = r !== cutFirst;
      expect(first).toMatch(/^<section><header class="top">/);           // fara pagina goala inainte
      expect(first).toContain('OF-0001 &lt;script&gt;');
      expect(first).toContain(`versiunea 2 din 25.12.2026 · amprenta calculului <b>${r.fingerprint}</b>`);
      expect(first).toContain(finished ? 'Întâi cantul, apoi găurirea' : 'Întâi găurirea, apoi cantul');
      const route = /<div class="route">(.*?)<\/div>/.exec(first)![1];
      expect(route.replace(/<[^>]+>/g, '|').split('|').filter(Boolean)).toEqual(finished ? ['1 Debitare', '2 Cant', '3 Găurire', '4 Montaj'] : ['1 Debitare', '2 Găurire', '3 Cant', '4 Montaj']);
      expect(/<span class="now">\d ([^<]+)</.exec(route)?.[1] ?? null).toBe(stations[x]);
      expect(wrong(html)).toBeNull();
      expect([...new Set(html)].filter((c) => !inFont(c.codePointAt(0) as number))).toEqual([]);
      for (const tag of ['div', 'section', 'table', 'span', 'b', 'p', 'td', 'tr']) expect(html.split(new RegExp(`<${tag}[ >]`)).length, tag).toBe(html.split(`</${tag}>`).length);
    }
  });

  it('mai multe parti: in ordinea lucrului, oricum se cer; partea singura se vede in titlu si in subsol', () => {
    const html = productionSheetsHtml(sample, INFO, ['DRILLING', 'SAW']);
    expect(html === productionSheetsHtml(sample, INFO, ['SAW', 'DRILLING'])).toBe(true);
    expect(sections(html).filter((s) => s.includes('class="route"')).map((s) => [/<h1>([^<]+)</.exec(s)![1], /^<section class="page">/.test(s)])).toEqual([['Debitare', false], ['Găurire', true]]);
    expect(html).toContain('<title>Debitare, Găurire OF-0001');
    const foot = (h: string) => /@bottom-left \{ content: "([^"]*)"/.exec(h)![1];
    expect(foot(html)).toBe(foot(productionSheetsHtml(sample, INFO)));
    expect(foot(productionSheetsHtml(sample, INFO, ['CABINETS']))).toBe(`${foot(html)} · Corpuri și montaj`);
    /* prima parte se numeste ca bifa ei de pe pagina */
    const summary = productionSheetsHtml(sample, INFO, ['SUMMARY']);
    expect(summary).toContain('<title>Totaluri și reguli OF-0001');
    expect(foot(summary)).toBe(`${foot(html)} · Totaluri și reguli`);
  });

  it('foaia fierastraului: placile de pregatit, reglajele planului, ce nu se taie inca si ce are alta cota', () => {
    /* sertare in spatele usilor glisante: eroarea frontului schimba si cota cutiei, dar ramane de scris, ca acolo trimite foaia */
    const behind = project([corp('dor_dulap_glisant', { zones: { columns: [{ width: null, cells: [{ type: 'DRAWERS', count: 2 }, { type: 'DOOR' }] }, { width: null, cells: [{ type: 'DOOR' }] }] } })], { sliding: { heightDeductionMm: 40 } });
    expect(behind.model.issues.filter((i) => i.severity === 'ERROR').map((i) => i.code)).toEqual(['SLIDING_DRAWERS']);
    for (const [name, r] of [...both(), ['sertare in spatele usilor glisante', behind] as const]) {
      const first = opening(productionSheetsHtml(r, INFO, ['SAW'])), wrong = blockedParts(r.model), cut = new Set(r.plan.materials.flatMap((m) => m.sheets.flatMap((s) => s.pieces.map((p) => p.partId))));
      for (const m of r.plan.materials) {
        const own = r.model.materials.find((x) => x.id === m.materialId)!, pieces = m.sheets.reduce((s, x) => s + x.repeat * x.pieces.length, 0);
        expect(first).toContain(`<td class="nw">${mm(own.sheet!.length)} × ${mm(own.sheet!.width)} × ${mm(own.thickness)}</td><td class="n b">${m.sheetCount}</td><td class="n">${pieces}</td><td>${own.grain ? 'pe lungimea plăcii' : 'fără'}</td>`);
      }
      expect(first).toContain(`o pânză de ${mm(r.plan.settings.kerfMm)} mm și o margine de ${mm(r.plan.settings.marginMm)} mm`);
      const held = [...wrong].filter((id) => cut.has(id));
      expect(held.length, name).toBeGreaterThan(0);
      expect(first).toContain(`<b>Nu tăiați încă ${held.join(', ')}:</b>`);
      /* observatiile pe cod de piesa sunt toate aici, iar aceeasi avertizare nu se mai repeta mai jos, pe corp */
      const notes = [...cutSizeNotes(r.model)].filter(([id]) => cut.has(id) && !wrong.has(id));
      expect(notes.length, name).toBeGreaterThan(0);
      for (const [id, texts] of notes) for (const t of texts) expect(first.split('<div class="issue WARN">').some((x) => x.includes(id) && x.includes(t)), `${id}: ${t}`).toBe(true);
      for (const i of r.model.issues.filter((x) => x.severity === 'WARN')) expect(first.includes(i.message.replace(/"/g, '&quot;')), i.code).toBe(!['SLIDING_SHELF_DEPTH', 'SLIDING_DIVIDER_DEPTH', 'BOX_SYSTEM_TEMPLATE'].includes(i.code));
      for (const i of r.model.issues.filter((x) => x.severity === 'ERROR')) expect(first).toContain(i.message);
      for (const i of r.model.issues.filter((x) => x.severity === 'INFO')) expect(first.includes(i.message), i.code).toBe(false);
    }
    const wide = clona(sample) as ProductionResult;
    wide.plan.materials[0].unplaced = [{ partId: 'C1-01', count: 2 }];
    expect(opening(productionSheetsHtml(wide, INFO, ['SAW']))).toContain('<b>Nu încap pe placă:</b> C1-01 (2 buc.).');
    expect(opening(productionSheetsHtml(project([corp('buc_baza')], undefined, { kerfMm: 3.2, marginMm: 8 }), INFO, ['SAW']))).toContain('o pânză de 3,2 mm și o margine de 8 mm');
    /* o piesa comandata gata nu ajunge la fierastrau: eroarea ei se scrie, dar nu la „Nu tăiați încă” */
    const glass = clona(mixed) as ProductionResult, ready = glass.model.parts.find((p) => !glass.model.materials.find((m) => m.id === p.materialId)?.sheet)!;
    glass.model.issues = [{ code: 'X', severity: 'ERROR', partId: ready.id, cabinetId: ready.cabinetId, cabinetNo: ready.cabinetNo, message: 'Cotă greșită.' }];
    const first = opening(productionSheetsHtml(glass, INFO, ['SAW']));
    expect([first.includes('Nu tăiați încă'), first.includes('Cotă greșită.')]).toEqual([false, true]);
  });

  it('avertizarea de cota care nu nimereste nicio piesa taiata se scrie intreaga la fierastrau', () => {
    const r = clona(sample) as ProductionResult, i = r.model.issues.find((x) => x.code === 'SLIDING_SHELF_DEPTH')!;
    expect(opening(productionSheetsHtml(r, INFO, ['SAW']))).not.toContain(i.message);
    r.model.parts = r.model.parts.filter((p) => !(p.cabinetId === i.cabinetId && p.kind === 'SHELF'));
    expect(opening(productionSheetsHtml(r, INFO, ['SAW']))).toContain(i.message);
  });

  it('gaurirea are toate observatiile si regulile; corpurile, doar pe cele ale proiectului si erorile (restul sunt pe pagina lor)', () => {
    const drill = opening(productionSheetsHtml(sample, INFO, ['DRILLING'])), cabinets = productionSheetsHtml(sample, INFO, ['CABINETS']);
    for (const i of sample.model.issues) {
      expect(drill, i.code).toContain(i.message);
      expect(opening(cabinets).includes(i.message), i.code).toBe(i.severity === 'ERROR' || !i.cabinetId);
      expect(cabinets, i.code).toContain(i.message);
    }
    expect(drill).toContain('<h3>Regulile de găurire folosite</h3>');
    expect(drill).toContain('faceți proba pe un panou de test');
    for (const c of sample.model.cabinets) expect(opening(cabinets)).toContain(`<td class="b">${c.no}</td>`);
  });

  it('proiect fara gauri si proiect cu multe corpuri: partea spune ce nu are', () => {
    const plain = clona(project([corp('buc_baza')])) as ProductionResult;
    for (const p of plain.model.parts) p.ops = [];
    expect(productionSheetsHtml(plain, INFO, ['DRILLING'])).toContain('Piesele acestui proiect nu au găuri în program.');
    const lots = project([{ ...corp('buc_baza'), cantitate: 1 }]), big = clona(lots) as ProductionResult;
    big.model.cabinets = Array.from({ length: STEP_PAGES_MAX + 1 }, (_, i) => ({ ...lots.model.cabinets[0], id: `x${i}`, no: `C${i + 1}` }));
    const html = productionSheetsHtml(big, INFO, ['CABINETS']);
    expect([html.includes('class="steps"'), opening(html).includes('cu butonul „Montaj”')]).toEqual([false, true]);
  });

  it('lucrarea din worker duce optiunile pana in pagina; fara ele, pagina obisnuita', () => {
    const cat = clona(catalog), offer = sampleOffer(), eng = { catalog: cat, resolved: resolveCatalog(cat, { recipeSet: 'v2' }) };
    const job = (document: 'sheets' | 'labels', options?: Extract<DraftJob, { kind: 'productionDocument' }>['options']) =>
      computeDraft({ kind: 'productionDocument', document, draft: offer, eng, today: AZI, rules: {}, info: INFO, ...(options ? { options } : {}) } as DraftJob) as string;
    const r = computeDraft({ kind: 'production', draft: offer, eng, today: AZI, rules: {} } as DraftJob) as ProductionResult;
    expect(job('labels') === productionLabelsHtml(r, INFO)).toBe(true);
    expect(job('labels', { labels: { order: 'SAW', cutSize: true } }) === productionLabelsHtml(r, INFO, { order: 'SAW', cutSize: true })).toBe(true);
    expect(job('sheets', {}) === productionSheetsHtml(r, INFO)).toBe(true);
    expect(job('sheets', { sheets: ['SAW'] }) === productionSheetsHtml(r, INFO, ['SAW'])).toBe(true);
  });
});
