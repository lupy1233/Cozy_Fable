/* Productie: lucrul de mana pe fisele tiparite. Sub fiecare desen, aceleasi litere si aceleasi cote, in cuvinte; sfaturile placii
   aceleia; burghiele de pregatit; feroneria cu marimile ei; montajul cu cine se prinde de cine si cu cotele firmei. */
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { cutSizeNotes } from '../src/production/export/cut-files';
import { productionLabelsHtml, productionSheetsHtml, type ProductionDocumentInfo } from '../src/production/export/documents';
import { cutText, toldNotes, workCoordinates, workNotes, workPlaces, workTitle } from '../src/production/export/work-texts';
import { productionResult } from '../src/production/model';
import { programsFor } from '../src/production/programs';
import type { ProductionRulesInput } from '../src/production/rules';
import type { ProductionResult } from '../src/production/types';
import { blockedParts } from '../src/production/validate';
import { isGeneralNote, programWork } from '../src/production/work';
import { AZI, clona } from './harness.mjs';
import { corp, project, sampleOffer } from './production-fixtures';

const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'catalog.snapshot.json'), 'utf8'));
const INFO: ProductionDocumentInfo = { projectNumber: 'OF-0001', versionNo: 2, day: '2026-12-25', companyName: 'Firma de probă' };
const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const plain = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const HAND: ProductionRulesInput = {
  joinery: { system: 'CONFIRMAT', dowels: 'ALL' }, shelves: { rearMm: 60 }, legs: { holes: 'AXILO_PRESS', frontMm: 60, rearMm: 50, sideMm: 50 }, handles: { holes: 'BAR', spacingMm: 96 },
  hand: { countersinkMm: 11, backScrewStepMm: 150, wallFixFromMm: 800, worktopFromBelow: true }, files: { programSize: 'CUT', flipAxis: 'LONG' },
};

/* pe hartie o cota sta intreaga pe rand („732 × 292 mm”, „Y 50”): aici legatura ei se scoate, ca sa se citeasca propozitia */
const sheetsOf = (r: ProductionResult, only?: Parameters<typeof productionSheetsHtml>[2]): string => productionSheetsHtml(r, INFO, only).replace(/<span class="nw">([^<]*)<\/span>/g, '$1');
/* desenele unui document: codul, piesele, marcajul desenului si randurile scrise sub el */
interface Sheet { no: string; names: string[]; svg: string; cut: string[]; rows: { mark: string; text: string }[]; must: string[] }
const drawings = (html: string): Sheet[] => html.split('<div class="draw">').slice(1).map((d) => {
  const work = d.slice(d.indexOf('<div class="work">')), told = (name: string) => [...work.matchAll(new RegExp(`<p class="${name}">(.*?)</p>`, 'g'))].map((m) => m[1]);
  return {
    no: /<b>(D\d+)<\/b>/.exec(d)![1], names: /<\/b><span>([^<]*)<\/span>/.exec(d)![1].split(', '), svg: d.slice(d.indexOf('<svg'), d.indexOf('</svg>')), cut: told('cut'), must: told('must'),
    rows: [...work.matchAll(/<tr><td class="mark">([A-Z]*)<svg.*?<\/svg><\/td><td>(.*?)<\/td><\/tr>/gs)].map((m) => ({ mark: m[1], text: m[2] })),
  };
});
const section = (html: string, title: string): string => html.split('<section').find((s) => s.includes(title)) ?? '';

let sample: ProductionResult, hand: ProductionResult, sheets: string, handSheets: string;
beforeAll(() => {
  sample = productionResult(sampleOffer(), clona(catalog), { azi: AZI });
  hand = productionResult(sampleOffer(), clona(catalog), { azi: AZI }, HAND);
  sheets = sheetsOf(sample);
  handSheets = sheetsOf(hand);
}, 60_000);
const both = (): [string, ProductionResult, string][] => [['implicit', sample, sheets], ['cu lucrul de mana', hand, handSheets]];

describe('desenul si cuvintele de sub el', () => {
  it('fiecare desen isi scrie randurile sub el, cu literele, cotele si sfaturile programului sau, nu in desen', () => {
    for (const [name, r, html] of both()) {
      const all = drawings(html);
      expect(all.length, name).toBeGreaterThan(20);
      for (const d of all) {
        const at = `${name} ${d.no} ${d.names[0]}`, own = d.names.map((n) => { const part = r.model.parts.find((p) => p.id === n.replace(/_2$/, ''))!; return { part, program: programsFor(part, r.rules.files).find((x) => x.name === n)! }; });
        const steps = own.map((x) => programWork(x.part, x.program, r.model, r.rules));
        expect(d.rows.map((x) => x.mark), at).toEqual(steps[0].map((s) => s.mark));
        d.rows.forEach((row, i) => {
          const s = steps[0][i], places = workPlaces(s), grey = workCoordinates(s);
          expect(row.text, at).toBe(`<b>${esc(workTitle(s))}</b>${places.map((t, k) => `<div>${esc(t)} <span class="xy">${esc(grey[k])}</span></div>`).join('')}`);
          /* litera e si pe placa desenata, nu doar in tabel: si pe traversa ingusta, plina de gauri in muchii */
          expect(d.svg, `${at} ${s.mark}`).toContain(`<g data-tag="${s.mark}">`);
        });
        /* piesele cu acelasi desen au aceleasi randuri: ce scrie sub desen e adevarat la fiecare */
        for (const other of steps) expect(other.map((s) => [s.mark, workTitle(s), ...workPlaces(s)]), at).toEqual(steps[0].map((s) => [s.mark, workTitle(s), ...workPlaces(s)]));
        expect(d.must, at).toEqual(workNotes(toldNotes(steps, own.map((x) => x.part.id)).filter((x) => !isGeneralNote(x.note.kind))).map(esc));
        /* tabelul vechi, din desen, nu mai apare */
        expect(d.svg, at).not.toContain('Cote în mm, de la origine');
        expect(d.svg, at).not.toMatch(/>Găuri: \d+</);
      }
    }
  }, 60_000);

  it('taierea si cantul se scriu o data, la prima parte a placii; cota buna, nu cea din plan, cand lista de debitare spune altceva', () => {
    for (const [name, r, html] of both()) {
      const other = cutSizeNotes(r.model);
      for (const d of drawings(html)) {
        const id = d.names[0].replace(/_2$/, ''), part = r.model.parts.find((p) => p.id === id)!;
        if (/_2$/.test(d.names[0])) { expect(d.cut, `${name} ${d.no}`).toEqual([]); continue; }
        expect(d.cut.length, `${name} ${d.no}`).toBeGreaterThan(0);
        if (d.names.every((n) => !other.has(n)) && r.model.materials.find((m) => m.id === part.materialId)?.sheet) expect(d.cut, `${name} ${d.no}`).toEqual([esc(cutText(part, r.rules.files.programSize))]);
      }
    }
    expect(plain(section(handSheets, 'Desenele de găurire'))).toMatch(/Tăiați la [\d, ×]+ mm; găuriți; cant de/);
    /* mediana care ar atinge sinele usilor glisante si cutia care nu are loc: nu se spune „Tăiați la”, ci observatia din lista de debitare */
    const box = project([corp('dor_dulap_glisant'), corp('dor_comoda', { inaltime: 420, sertare: 3 })], { joinery: { boxJoint: 'DOWEL' } }), notes = cutSizeNotes(box.model);
    const own = drawings(sheetsOf(box)).filter((d) => d.names.some((n) => notes.has(n)));
    expect(new Set(own.map((d) => box.model.parts.find((p) => p.id === d.names[0])!.kind))).toEqual(new Set(['DIVIDER', 'BOX_SIDE', 'BOX_FRONT', 'BOX_BACK']));
    for (const d of own) { expect(d.cut.join(' ')).not.toContain('Tăiați la'); expect(d.cut.join(' ')).toContain(`: ${esc(notes.get(d.names[0])![0])}.`); expect(d.cut[0]).toMatch(/^(Cant de|Fără cant)/); }
    /* usa de MDF gata vopsit nu se taie din placa */
    const painted = project([{ ...corp('buc_baza'), palFrontId: catalog.mdf[0].id }]), door = painted.model.parts.find((p) => p.kind === 'DOOR')!;
    const sheet = drawings(sheetsOf(painted)).find((d) => d.names.includes(door.id))!;
    expect(sheet.cut).toEqual([`Se comandă la cota finită, ${door.length} × ${door.width} mm.`]);
  });

  it('placa foarte lunga si ingusta ia toata latimea colii: pe jumatate, literele randurilor nu mai aveau loc', () => {
    /* usa de 2196 × 196 si fata cutiei de 2818 × 150, cu putine gauri */
    const files = { programSize: 'FINISHED', flipAxis: 'LONG' } as const;
    const narrow = [project([corp('dulap', { latime: 400, inaltime: 2200, adancime: 392 })], { files }), project([corp('liv_comoda_tv', { latime: 2880, inaltime: 508, adancime: 400 })], { joinery: { system: 'CONFIRMAT', boxJoint: 'CONFIRMAT' }, files })];
    const kinds = new Set<string>();
    for (const r of narrow) for (const d of drawings(sheetsOf(r))) {
      const part = r.model.parts.find((p) => p.id === d.names[0].replace(/_2$/, ''))!, long = Math.max(part.length, part.width) > 10 * Math.min(part.length, part.width);
      if (long) kinds.add(part.kind);
      for (const row of d.rows) expect(d.svg, `${part.kind} ${part.length} × ${part.width}, ${row.mark}`).toContain(`<g data-tag="${row.mark}">`);
      if (long) expect(d.svg, part.id).toContain('width="718"');
    }
    expect([...kinds]).toEqual(expect.arrayContaining(['DOOR', 'BOX_FRONT']));
  });

  it('sfaturile valabile la orice desen se spun o singura data, la inceputul paginilor de gaurire', () => {
    for (const [name, r, html] of both()) {
      const first = section(html, '<h2>Desenele de găurire</h2>');
      for (const text of ['Găurile străpunse au cerc dublu pe desen: puneți un rest de placă dedesubt', 'La găurile din muchie țineți burghiul drept']) {
        expect(html.split(text).length - 1, `${name}: ${text}`).toBe(1);
        expect(first.indexOf(text), name).toBeGreaterThan(0);
        expect(first.indexOf(text), name).toBeLessThan(first.indexOf('<div class="draw">'));
      }
      expect(r.model.parts.length).toBeGreaterThan(0);
    }
    /* fara gauri strapunse nu se vorbeste despre ele */
    const base = sheetsOf(project([corp('buc_baza')]));
    expect(base).not.toContain('Găurile străpunse au cerc dublu');
    expect(base).toContain('La găurile din muchie țineți burghiul drept');
  });

  it('un desen al mai multor corpuri: „doar pe” numeste piesele la care e adevarat', () => {
    /* aceeasi laterala din stanga: la corpul cu o usa perechea nu are placute, la cel cu doua usi are si ea */
    const r = project([corp('buc_baza', { latime: 400, usi: 1 }), corp('buc_baza', { latime: 800, usi: 2 })]), all = drawings(sheetsOf(r));
    const side = all.find((d) => d.names.includes('C1-01'))!;
    expect(side.names).toEqual(['C1-01', 'C2-01']);
    expect(side.must.filter((t) => t.includes('DOAR'))).toEqual(['Găurile D se dau DOAR pe C1-01: perechea în oglindă, C1-02, nu le are.']);
  });
});

describe('ce se pregateste', () => {
  it('burghiele stau langa regulile de gaurire, pe sumar si pe foaia gauririi; numarul de gauri e cel de pe prima foaie', () => {
    for (const [name, r, html] of both()) {
      expect(html.split('<h3>Burghiele de pregătit</h3>').length - 1, name).toBe(1);
      const table = html.slice(html.indexOf('<h3>Burghiele de pregătit</h3>')).split('</table>')[0], rows = [...table.matchAll(/<tr><td class="nw b">(Ø[\d,]+)<\/td>.*?<td class="n">([\d.]+)<\/td>/g)];
      const tile = /<b>([\d.]+)<\/b>găuri/.exec(html)![1].replace('.', '');
      expect(rows.reduce((s, m) => s + Number(m[2].replace('.', '')), 0), name).toBe(Number(tile));
      expect(rows.length, name).toBeGreaterThan(3);
      expect(html.indexOf('<h3>Regulile de găurire folosite</h3>'), name).toBeLessThan(html.indexOf('<h3>Burghiele de pregătit</h3>'));
      const has = (only: Parameters<typeof productionSheetsHtml>[2]) => sheetsOf(r, only).split('<h3>Burghiele de pregătit</h3>').length - 1;
      expect([has(['SUMMARY']), has(['DRILLING']), has(['SAW']), has(['CABINETS'])], name).toEqual([1, 1, 0, 0]);
    }
    /* proiectul fara gauri nu are burghie de pregatit */
    expect(sheetsOf(productionResult({ corpuri: [], camere: [] }, clona(catalog), { azi: AZI }))).not.toContain('Burghiele');
  });
  it('regulile firmei despre picioare, polite si lucrul de mana apar in tabel doar cand sunt scrise', () => {
    const rules = (html: string) => plain(html.slice(html.indexOf('<h3>Regulile de găurire folosite</h3>')).split('</table>')[0]);
    expect(rules(sheets)).not.toMatch(/Picioare|Lucru de mână|mm de spate/);
    /* cotele cerute nu sunt o promisiune: unde nu au loc, locul bun e cel desenat */
    expect(rules(handSheets)).toContain('la 37 mm de față și la 60 mm de spate, unde are loc;');
    expect(rules(handSheets)).toContain('Picioare rândul din față la 60 mm de fața carcasei, cel din spate la 50 mm de spatele ei, la 50 mm de fața din afară a lateralelor; unde acolo sunt plinta sau găurile îmbinărilor, locul bun e cel din desenul fundului');
    /* fara gauri de picior in program desenul fundului nu le arata: locul lor e in observatiile corpului */
    const byHand = project([corp('buc_baza')], { legs: { rearMm: 300 } });
    expect(rules(sheetsOf(byHand))).toContain('Picioare rândul din spate la 300 mm de spatele carcasei; unde nu au loc acolo, locul bun e scris pe pagina corpului');
    expect(plain(section(sheetsOf(byHand), '<h2>C1 · Corp'))).toContain('Picioarele nu pot sta chiar la cotele cerute: aici sunt la 107 mm de marginea din față, la 60 mm de marginea din spate');
    expect(rules(handSheets)).toContain('Lucru de mână teșire la Ø11 pentru capul confirmatelor; șuruburile spatelui din 150 în 150 mm; corpurile de la 800 mm în sus se prind de perete; blatul se prinde de dedesubt');
  });
});

describe('unealta de mana si marimile ei', () => {
  it('tesitorul sta langa burghie doar cand firma are regula lui, cu numarul gaurilor de confirmat', () => {
    const table = (html: string) => plain(html.slice(html.indexOf('<h3>Burghiele de pregătit</h3>')).split('</table>')[0]);
    const holes = hand.model.parts.reduce((n, p) => n + p.quantity * p.ops.filter((o) => o.kind === 'HOLE' && o.purpose === 'CONFIRMAT_FACE').length, 0);
    expect(holes).toBeGreaterThan(20);
    expect(table(handSheets)).toContain(`Teșitor Ø11 în față cât capul ${String(holes).replace(/(\d)(?=(\d{3})+$)/, '$1.')} capul confirmatelor, de mână`);
    expect(table(sheets)).not.toContain('Teșitor');
    /* regula fara confirmate: nu e nimic de tesit */
    expect(sheetsOf(project([corp('buc_baza')], { hand: { countersinkMm: 11 } }))).not.toContain('Teșitor');
  });
  it('spatele: langa pas scrie si cam cate suruburi intra de jur imprejur', () => {
    const r = project([corp('buc_baza')], { hand: { backScrewStepMm: 150 } }), back = r.model.parts.find((p) => p.kind === 'BACK_PANEL')!;
    const n = 2 * Math.ceil(back.length / 150) + 2 * Math.ceil(back.width / 150);
    expect([back.length, back.width, n]).toEqual([596, 738, 18]);
    expect(plain(sheetsOf(r))).toContain('Puneți șuruburile spatelui din 150 în 150 mm, cam 18 bucăți de jur împrejur.');
    expect(plain(sheetsOf(project([corp('buc_baza')], { hand: { backScrewStepMm: 100 } })))).toContain('din 100 în 100 mm, cam 28 de bucăți de jur împrejur.');
  });
});

describe('pagina corpului', () => {
  const page = (html: string, no: string) => section(html, `<h2>${no} · `);
  it('feroneria isi spune marimea si gaurile din program', () => {
    const c = hand.model.cabinets.find((x) => x.type === 'buc_baza')!, text = plain(page(handSheets, c.no));
    const n = (kind: string) => c.hardware.filter((h) => h.kind === kind).length;
    expect(text).toContain(`Șurub confirmat 50 mm ${n('CONFIRMAT')} buc. Ø7 străpunse, Ø5 × 38 mm`);
    expect(text).toContain(`Diblu 30 mm ${n('DOWEL')} buc. Ø8 × 12 mm, Ø8 × 20 mm`);
    expect(text).toContain(`Picior ${c.plinth} mm ${n('LEG')} buc. Ø10 × 12 mm`);
    expect(text).toContain(`Mâner cu găurile la 96 mm ${n('HANDLE')} buc. Ø5 străpunse`);
    /* fara gauri in program: marimea ramane, gaurile sunt dupa sablon */
    const d = sample.model.cabinets.find((x) => x.type === 'buc_baza')!;
    expect(plain(page(sheets, d.no))).toContain(`Picior ${d.plinth} mm ${d.hardware.filter((h) => h.kind === 'LEG').length} buc. după șablon`);
    expect(plain(page(sheets, d.no))).toMatch(/Mâner \d+ buc\. după șablon/);
  });
  it('boltul are lungimea gaurii lui din reguli; diblul de 30 mm se scrie doar unde cele doua gauri sunt facute pentru el', () => {
    const text = (joinery: ProductionRulesInput['joinery']) => plain(page(sheetsOf(project([corp('buc_baza')], { joinery })), 'C1'));
    expect(text({})).toMatch(/Bolț de excentric 34 mm \d+ buc\. /);
    expect(text({ camDistanceMm: 24 })).toMatch(/Bolț de excentric 24 mm \d+ buc\. /);
    expect(text({})).toMatch(/Diblu 30 mm \d+ buc\. Ø8 × 12 mm, Ø8 × 20 mm/);
    /* gauri mai mici decat diblul de 30, sau facute pentru unul mai lung: nu se da o lungime */
    for (const dowelEdgeDepthMm of [15, 30]) expect(text({ dowelEdgeDepthMm }), `${dowelEdgeDepthMm}`).toMatch(/Diblu \d+ buc\. /);
  });
  it('cantul fiecarei piese e si in cuvinte, langa desenul lui mic', () => {
    const c = sample.model.cabinets.find((x) => x.type === 'buc_baza')!, own = page(sheets, c.no);
    expect(own).toContain('<th class="nw">Cant (mm)</th>');
    for (const p of sample.model.parts.filter((x) => x.cabinetId === c.id)) {
      const row = own.split('<tr>').find((t) => t.includes(`>${p.id}<`))!, words = plain(row.slice(row.indexOf('<div class="bands">')));
      const bands = Object.values(p.edges);
      if (bands.every((b) => b === '2')) expect(words, p.id).toContain('2: de jur împrejur');
      else if (bands.every((b) => !b)) expect(words, p.id).toBe(plain(row.slice(row.lastIndexOf('<td class="nw">'))));
      else expect(words, p.id).toContain('0,4: FAȚĂ');
    }
  });
});

describe('montajul', () => {
  const steps = (html: string, no: string) => section(html, `<h2>${no} · Montajul pas cu pas</h2>`).split('<div class="step">').slice(1).map((s) => plain(s.slice(s.indexOf('<h4>'))));
  it('cine cu cine se prinde, in cuvinte', () => {
    const screws = project([corp('buc_baza', { latime: 300, usi: 1 })], { joinery: { system: 'CONFIRMAT', dowels: 'NONE' } });
    const frame = steps(sheetsOf(screws), 'C1')[1];
    expect(frame).toContain('2 confirmate prin 01 în 03; câte 1 confirmat prin 01 în 04 și în 05');
    const cams = steps(sheetsOf(project([corp('buc_baza', { latime: 300, usi: 1 })])), 'C1');
    expect(cams.find((s) => s.startsWith('2.'))).toContain('2 excentrice prind 03 de 01; câte 1 excentric prinde 04 și 05 de 01, cu câte 1 diblu alături');
    /* placile prinse la fel se spun o data: despartitorul intre cele doua placi orizontale */
    const wardrobe = project([corp('dor_dulap', { latime: 1500, inaltime: 2300, usi: 3, sertare: 2 })], { joinery: { system: 'CONFIRMAT', dowels: 'ALL' } });
    expect(steps(sheetsOf(wardrobe), 'C1')[1]).toMatch(/câte 3 confirmate prin 01 în 03 și în 04, cu câte 3 dibluri alături; câte 2 confirmate prin 03 și prin 04 în 07, cu câte 2 dibluri alături/);
  });
  it('notele noi, cu cotele lor; cel mult cinci la un pas; nicio cota lipsa', () => {
    const c = hand.model.cabinets.find((x) => x.type === 'buc_baza')!, own = steps(handSheets, c.no).join(' ');
    for (const text of ['Teșiți găurile confirmatelor la Ø11, pe fața în care intră capul.', 'Muchiile din față la nivel, plăcile în cleme, abia apoi șuruburile.', 'Fixați întâi spatele la cele patru colțuri, apoi restul.', 'Puneți șuruburile spatelui din 150 în 150 mm, cam ',
      `Reglați toate picioarele la ${c.plinth} mm.`, 'Prindeți corpul de perete, ca să nu se răstoarne.', 'Prindeți întâi balamaua de sus, apoi pe celelalte.', 'Suporții unei polițe stau toți la aceeași înălțime']) expect(own, text).toContain(text);
    for (const [name, , html] of both()) {
      expect(html, name).not.toContain('{mm}');
      expect(html, name).not.toMatch(/ (?:la|din) 0 (?:mm|în 0)/);
      for (const step of html.split('<div class="step">').slice(1)) expect(step.split('</div>')[0].split('<p>').length - 1, name).toBeLessThanOrEqual(5);
    }
    /* „Corp înalt” ramane spus doar corpului inalt; cel jos, prins prin regula firmei, are propozitia lui */
    const toWall = (html: string) => [html.split('Corp înalt: prindeți-l de perete, ca să nu se răstoarne.').length - 1, html.split('Prindeți corpul de perete, ca să nu se răstoarne.').length - 1];
    expect(toWall(sheets)[0]).toBeGreaterThanOrEqual(1);
    expect(toWall(sheets)[1]).toBe(0);
    expect(toWall(handSheets)[0]).toBe(toWall(sheets)[0]);
    expect(toWall(handSheets)[1]).toBeGreaterThanOrEqual(1);
    /* blatul: la corpul fara capac, cu traverse sus */
    expect(steps(sheetsOf(project([corp('buc_baza')], HAND)), 'C1').join(' ')).toContain('Blatul se prinde de dedesubt, prin traversele de sus.');
    expect(own).not.toContain('Blatul se prinde');
    /* fara regulile firmei, sfaturile lor lipsesc */
    expect(sheets).not.toMatch(/Teșiți|șuruburile spatelui din|Blatul se prinde de dedesubt/);
    expect(plain(section(sheetsOf(project([corp('buc_baza', { latime: 300, usi: 1 })])), 'Montajul pas cu pas'))).toContain('Corp îngust: prindeți-l de perete sau de corpul vecin înainte de uși. Cu ușa deschisă se poate răsturna.');
  });
});

describe('ce nu se rupe', () => {
  it('o cota nu se desparte de unitatea ei la capatul randului', () => {
    const raw = productionSheetsHtml(hand, INFO), work = [...raw.matchAll(/<div class="work">.*?<\/table>/gs)].map((m) => m[0]).join('');
    expect(work).toMatch(/Tăiați la <span class="nw">[\d,]+ × [\d,]+ mm<\/span>;/);
    expect(work).toMatch(/<span class="xy"><span class="nw">[XY] [\d,]+<\/span>/);
    expect(work.replace(/<span class="nw">[^<]*<\/span>/g, '')).not.toMatch(/\d (?:mm\b|×|…)|\b[XY] \d/);
    expect(raw).toContain('Ø7 străpunse, Ø<span class="nw">5 × 38 mm</span>');
    /* spatiile raman obisnuite: textul se cauta si se copiaza ca oricare altul */
    expect(raw).not.toMatch(/\u00a0/);
  });

  it('un desen mic nu ramane singur pe randul lui: fara pereche, ia toata latimea colii', () => {
    for (const [name, , html] of both()) {
      const rows = html.split(/<div class="(?=(?:pair|full)">)/).slice(1).map((x) => ({ kind: x.slice(0, 4), draws: x.split('<div class="draw">').length - 1 }));
      expect(rows.filter((x) => x.draws !== (x.kind === 'pair' ? 2 : 1)), name).toEqual([]);
      expect(new Set(rows.map((x) => x.kind)), name).toEqual(new Set(['pair', 'full']));
    }
  });
});

describe('ce nu se schimba', () => {
  it('etichetele nu afla nimic din lucrul de mana; piesele cu erori raman fara desen si fara cuvinte', () => {
    const { hand: _, ...bare } = HAND, plainRules = productionResult(sampleOffer(), clona(catalog), { azi: AZI }, bare);
    expect(productionLabelsHtml(hand, INFO)).toBe(productionLabelsHtml(plainRules, INFO));
    const bad = clona(sample) as ProductionResult, part = bad.model.parts.find((p) => p.ops.length)!;
    bad.model.issues.push({ code: 'X', severity: 'ERROR', partId: part.id, cabinetId: part.cabinetId, cabinetNo: part.cabinetNo, message: 'Găuri suprapuse.' });
    expect(blockedParts(bad.model).has(part.id)).toBe(true);
    expect(drawings(sheetsOf(bad)).some((d) => d.names.includes(part.id))).toBe(false);
  });
  it('un proiect fara lucru de mana si unul cu, au aceleasi desene: regulile de mana nu misca nicio gaura', () => {
    const { hand: _, ...bare } = HAND, before = drawings(sheetsOf(productionResult(sampleOffer(), clona(catalog), { azi: AZI }, bare))), after = drawings(handSheets);
    expect(after.map((d) => [d.no, d.names, d.rows, d.cut])).toEqual(before.map((d) => [d.no, d.names, d.rows, d.cut]));
    expect(after.map((d) => d.svg.replace(/ style="[^"]*"/, ''))).toEqual(before.map((d) => d.svg.replace(/ style="[^"]*"/, '')));
  });
});
