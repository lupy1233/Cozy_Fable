/* Desenele, fisele si etichetele corpurilor facute dupa regulile firmei (docs/23 §11): cuvintele gaurilor noi in romana si engleza,
   grosimea adevarata a cantului, numele programului langa codul piesei, fata de dedesubt si foaia cu regulile firmei. Fara regulile
   firmei textele raman cele dinainte. */
import { describe, expect, it } from 'vitest';
import { CABINET_TYPES } from '../src/index';
import { edgeJobs, edgeTotals } from '../src/production/edge-jobs';
import { code128, productionLabelsHtml, productionSheetsHtml } from '../src/production/export/documents';
import { holeSymbolSvg, holeTable, partDrawingSvg, type DrawingOptions } from '../src/production/export/drawing';
import { bandSize, isCupDowel, purposeWord, type DrawingLocale } from '../src/production/export/drawing-texts';
import { cutFile, cutSizeNotes } from '../src/production/export/cut-files';
import { placeTexts } from '../src/production/export/place-texts';
import { assemblyStepSvgs, cabinetFrontSvg, cabinetIsometricSvg } from '../src/production/export/isometric';
import { bandShort, bandText, cutText, drillBitWords, workPlaces, workTitle } from '../src/production/export/work-texts';
import { boxOf } from '../src/production/geometry';
import { hardwarePlaces, type PlacedHardware } from '../src/production/hardware-places';
import { sheet14 } from '../src/production/export/list14';
import { programsFor } from '../src/production/programs';
import { assemblySteps } from '../src/production/steps';
import type { HolePurpose, ProductionPart, ProductionResult } from '../src/production/types';
import { drillBits, workSteps } from '../src/production/work';
import { ANSWERS, base, chest, ovenBase, ownBody, partOf, SEEN, seenBase, SIDE_BOX, wardrobe, type OwnBody, wall } from './own-bodies';
import { catalog, ownProject } from './own-construction';
import { pageText } from './page-text';
import { corp, project } from './production-fixtures';

type AnyRec = Record<string, any>;
const LOCALES: DrawingLocale[] = ['ro', 'en'];
const INFO = { projectNumber: 'OF-2026-0001', versionNo: 1, day: '2026-12-25', companyName: 'Firma de probă' };
const plain = (html: string): string => pageText(html, (tag) => (/^<\/t[dh]>$/.test(tag) ? ' ¦ ' : /^<\/(?:tr|h\d|p|div)>$/.test(tag) ? '\n' : '')).replace(/&nbsp;/g, ' ').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const texts = (svg: string): string => [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]).join(' | ');
const draw = (r: ProductionResult, id: string, options: DrawingOptions = {}, i = 0): string => { const p = partOf(r, id); return partDrawingSvg(p, programsFor(p, r.rules.files)[i] ?? null, { construction: r.construction, ...options }); };
/* titlurile randurilor de sub desenele unei piese */
const titles = (r: ProductionResult, id: string, locale: DrawingLocale = 'ro'): string[] => workSteps(partOf(r, id), r.model, r.rules).map((s) => workTitle(s, locale));

describe('cuvintele gaurilor noi', () => {
  const NEW: [HolePurpose, Record<DrawingLocale, [drawing: string, sentence: string, bits: string]>][] = [
    ['SEEN_CUP', { ro: ['Carcasa prinderii Ø25', 'pentru carcasa prinderii Ø25', 'carcasele prinderilor Ø25'], en: ['Housing of the Ø25 fitting', 'for the housing of the Ø25 fitting', 'housings of the Ø25 fittings'] }],
    ['SEEN_SCREW', { ro: ['Șurubul prinderii Ø25, în muchie', 'pentru șurubul prinderii Ø25', 'șuruburile prinderilor Ø25'], en: ['Screw of the Ø25 fitting, in the edge', 'for the screw of the Ø25 fitting', 'screws of the Ø25 fittings'] }],
    ['RAFIX_HOUSING', { ro: ['Rafix, carcasa', 'pentru carcasa Rafix', 'carcase Rafix'], en: ['Rafix, housing', 'for the Rafix housing', 'Rafix housings'] }],
    ['RAFIX_BOLT', { ro: ['Rafix, bolțul', 'pentru bolțul Rafix', 'bolțuri Rafix'], en: ['Rafix, bolt', 'for the Rafix bolt', 'Rafix bolts'] }],
    ['MARK', { ro: ['Semn de poziție', 'semn de poziție pentru feronerie', 'semne de poziție'], en: ['Position mark', 'position mark for the fitting', 'position marks'] }],
  ];
  it('fiecare are nume pe desen, in propozitie si la burghie, in romana si in engleza', () => {
    for (const [purpose, words] of NEW) for (const locale of LOCALES) {
      const step = { count: 1, d: 5, depth: 13, through: false, face: 'SUS' as const, edge: null, purpose, own: true as const };
      expect([purposeWord(purpose, 5, true, locale), workTitle(step, locale).split(', ').slice(2).join(', '), drillBitWords({ d: 5, where: 'FACE', through: false, depth: 13, holes: 4, purposes: [purpose], own: true }, locale).purposes], `${purpose} ${locale}`).toEqual(words[locale]);
    }
  });
  it('semnul de pe desen difera intre toate gaurile date in fata placii', () => {
    const faces: HolePurpose[] = ['CAM', 'CAM_BOLT_FACE', 'CONFIRMAT_FACE', 'DOWEL_FACE', 'SHELF_PIN', 'HINGE_CUP', 'HINGE_PLATE', 'RUNNER', 'LEG', 'SEEN_CUP', 'RAFIX_HOUSING', 'RAFIX_BOLT', 'MARK'];
    const signs = faces.map((purpose) => holeSymbolSvg({ face: 'SUS', purpose, through: false }));
    expect(new Set(signs).size).toBe(faces.length);
  });
  it('confirmatul se numeste eurosurub 7 × 50 doar la piesele firmei', () => {
    expect(LOCALES.map((l) => [purposeWord('CONFIRMAT_FACE', 8, true, l), purposeWord('CONFIRMAT_EDGE', 4.5, true, l)])).toEqual([['Euroșurub 7 × 50, trecere', 'Euroșurub 7 × 50, în muchie'], ['7 × 50 confirmat screw, clearance', '7 × 50 confirmat screw, in the edge']]);
    expect(LOCALES.map((l) => [purposeWord('CONFIRMAT_FACE', 8, false, l), purposeWord('CONFIRMAT_EDGE', 5, false, l)])).toEqual([['Confirmat, trecere', 'Confirmat, în muchie'], ['Confirmat, clearance', 'Confirmat, in the edge']]);
    const mine = ownBody('base'), old = project([corp('buc_baza', { optiuni: { imbinare: 'confirmat' } })]), id = old.model.parts.find((p) => p.ops.some((o) => o.kind === 'HOLE' && o.purpose === 'CONFIRMAT_FACE'))!.id;
    expect(titles(mine, 'C1-01').join(' ')).toContain('pentru euroșuruburile 7 × 50');
    expect(titles(mine, 'C1-01', 'en').join(' ')).toContain('for the 7 × 50 confirmat screws');
    expect(titles(old, id).join(' ')).toContain('pentru confirmate');
    expect(titles(old, id).join(' ')).not.toContain('euro');
  });
  it('gaura de langa cupa: de la 6 mm in sus e diblul cupei, sub atat ramane surubul ei', () => {
    expect([5.9, 6, 8].map((d) => isCupDowel('HINGE_SCREW', d, true))).toEqual([false, true, true]);
    expect([isCupDowel('HINGE_SCREW', 8, false), isCupDowel('HINGE_PLATE', 8, true)]).toEqual([false, false]);
    const door = (section: AnyRec) => ownProject([base()], { ...ANSWERS, hinges: section }), id = 'C1-07';
    const dowel = door({ screwPattern: 'P45_95', screwDiameterMm: 8, screwDepthMm: 13 }), screw = door({ screwPattern: 'P48_6', screwDiameterMm: 3, screwDepthMm: 5 });
    expect([titles(dowel, id).join(' '), titles(dowel, id, 'en').join(' ')].map((t) => /diblurile cupelor|hinge cup dowels/.test(t))).toEqual([true, true]);
    expect(titles(screw, id).join(' ')).toMatch(/șuruburile balamalelor/);
    expect(texts(draw(dowel, id))).toContain('Diblul cupei');
    expect(texts(draw(screw, id))).toContain('Șurub balama');
  });
  it('locasul care iese prin capatul placii se spune: de aceea nu e o gaura gresita', () => {
    const r = ownBody('zones'), shelf = r.model.parts.find((p) => p.kind === 'FIXED_SHELF')!;
    expect(shelf.ops.filter((o) => o.kind === 'HOLE' && o.open)).toHaveLength(4);
    expect(titles(r, shelf.id)[0]).toBe('4 găuri Ø20, adânci de 15 mm, deschise spre capătul plăcii, pentru carcasele Rafix');
    expect(titles(r, shelf.id, 'en')[0]).toBe('4 holes Ø20, 15 mm deep, open at the end of the panel, for the Rafix housings');
  });
  it('burghiele proiectului isi spun rosturile cu cuvintele firmei', () => {
    const r = ownBody('all'), told = (locale: DrawingLocale) => drillBits(r.model, r.rules.files).map((b) => drillBitWords(b, locale)).map((w) => `${w.d} ${w.where}: ${w.purposes}`).join('\n');
    expect(told('ro')).toMatch(/Ø25 în placă: carcasele prinderilor Ø25/);
    expect(told('ro')).toMatch(/Ø4,5 în muchie: euroșuruburi 7 × 50/);
    expect(told('ro')).toMatch(/diblurile cupelor/);
    expect(told('en')).toMatch(/Ø4\.5 in the edge: 7 × 50 confirmat screws/);
    expect(told('ro')).not.toMatch(/confirmat/i);
  });
});

describe('numele programului', () => {
  it('desenul scrie si codul piesei, si programul; fara regulile firmei doar codul', () => {
    const r = ownBody('seen'), part = partOf(r, 'C1-01');
    expect(part.program).toBe('PL_ST0101');
    for (const locale of LOCALES) expect(texts(draw(r, 'C1-01', { locale }))).toContain('C1-01 · PL_ST0101 · Laterală');
    const old = project([corp('buc_baza')]);
    expect(old.model.parts.every((p) => p.program === undefined && p.codeKey === undefined)).toBe(true);
    expect(texts(partDrawingSvg(old.model.parts[0], programsFor(old.model.parts[0], old.rules.files)[0]))).toContain('C1-01 · Laterală');
  });
  it('fisa corpului scrie programul sub codul piesei, doar la piesele cu gauri', () => {
    const r = ownBody('seen'), table = productionSheetsHtml(r, INFO, ['CABINETS']).split('<table class="parts">')[1].split('</table>')[0].split('<tr>').slice(2).map(plain);
    expect(table).toHaveLength(r.model.parts.length);
    r.model.parts.forEach((p, i) => expect(table[i].startsWith(p.program ? `${p.id}${p.program}\n` : `${p.id} ¦`), `${p.id}: ${table[i]}`).toBe(true));
    expect(r.model.parts.filter((p) => !p.program).every((p) => p.ops.length === 0)).toBe(true);
    expect(r.model.parts.filter((p) => p.program).length).toBeGreaterThan(5);
  });
});

/* eticheta fiecarei piese, dupa codul ei */
const labelsOf = (r: ProductionResult, options?: Parameters<typeof productionLabelsHtml>[2]): Map<string, string> =>
  new Map(productionLabelsHtml(r, INFO, options).split('<div class="label').slice(1).map((x) => [/<div class="code">([^<! ]+)/.exec(x)![1], x] as const));
/* latimile din cod, bara si spatiu, citite inapoi din desenul lor */
const modules = (label: string): string => {
  const bars = [...(/<svg class="bar"[\s\S]*?<\/svg>/.exec(label)?.[0] ?? '').matchAll(/<rect x="(\d+)" y="0" width="(\d+)"/g)].map((m) => [Number(m[1]), Number(m[2])]);
  return bars.map(([x, w], i) => `${w}${i + 1 < bars.length ? bars[i + 1][0] - x - w : ''}`).join('');
};
const barWidth = (label: string): number => Number(/<svg class="bar" viewBox="\d+ 0 (\d+) 20"/.exec(label)![1]);

describe('eticheta', () => {
  it('are amandoua numele, iar codul de bare e programul; piesa fara gauri nu are cod de bare', () => {
    for (const name of ['seen', 'chest', 'column'] as OwnBody[]) {
      const r = ownBody(name), labels = labelsOf(r);
      for (const p of r.model.parts) {
        const label = labels.get(p.id)!;
        expect(label, p.id).toContain(`<div class="code">${p.id}</div>`);
        if (p.ops.length) {
          expect(label.startsWith(' own') || label.startsWith(' long own'), p.id).toBe(true);
          expect(plain(label.slice(label.indexOf('class="prog"') + 13)).trim().split(' + ')[0], p.id).toBe(p.program);
          expect(modules(label), p.id).toBe(code128(p.program!));
        } else {
          expect([p.program, label.includes('class="bar"'), label.includes('fără găuri în program')], p.id).toEqual([undefined, false, true]);
        }
      }
    }
  });
  it('piesa pe care masina firmei nu o ia nu are fisier, deci nici cod de bare: eticheta spune ca se gaureste de mana', () => {
    const r = ownProject([base()], { ...ANSWERS, machine: { drills: [3, 5, 8, 10] } }), labels = labelsOf(r), door = r.model.parts.find((p) => p.kind === 'DOOR')!;
    const label = labels.get(door.id)!;
    expect([label.includes('class="bar"'), plain(label).includes('fără program: se găurește de mână')]).toEqual([false, true]);
    expect(modules(labels.get('C1-01')!)).toBe(code128('PL_ST0101'));
  });
  it.each(['CODE', 'PART'] as const)('la fel si pentru piesa mai mica decat ia masina, oricum s-ar numi programele: %s', (programName) => {
    const r = ownProject([corp('buc_baza', { latime: 180, inaltime: 750, adancime: 530, usi: 1, polite: 1 })], { ...ANSWERS, lists: { ...ANSWERS.lists, programName }, machine: { minLengthMm: 150, minWidthMm: 60 } }), labels = labelsOf(r), html = productionLabelsHtml(r, INFO);
    const small = r.model.issues.flatMap((i) => (i.code === 'PART_DRILL_SMALL' ? [i.partId!] : []));
    expect(small).toEqual(['C1-04', 'C1-05']);
    for (const id of small) expect([id, labels.get(id)!.includes('class="bar"'), plain(labels.get(id)!).includes('fără program: se găurește de mână')]).toEqual([id, false, true]);
    expect(modules(labels.get('C1-01')!)).toBe(code128(programName === 'CODE' ? 'PL_ST0101' : 'C1-01'));
    /* textul acela trece pe doua randuri; numarul proiectului si codul calculului nu se strang langa el. La cele cu cod de bare nu se schimba nimic */
    expect([html.includes('.label.hand .from { flex: none; }'), ...small.map((id) => /^[^"]* hand"/.test(labels.get(id)!)), /^[^"]* hand"/.test(labels.get('C1-01')!)]).toEqual([true, true, true, false]);
    expect(productionLabelsHtml(ownBody('base'), INFO)).not.toContain('.label.hand');
  });
  it('numarul proiectului cu prefix lung trece pe randul urmator, nu e taiat langa bara mai lata; fara reguli, stilul de dinainte', () => {
    const rule = '.label .from .cut:first-child { white-space: normal; overflow-wrap: anywhere; }', long = { ...INFO, projectNumber: 'MOBILIERULNOU-2026-00012' };
    const html = productionLabelsHtml(ownBody('base'), long);
    expect([html.includes(rule), html.includes('<div class="cut">MOBILIERULNOU-2026-00012</div>')]).toEqual([true, true]);
    expect(productionLabelsHtml(project([corp('buc_baza')]), long)).not.toContain('overflow-wrap');
  });
  it('la noua semne linia cea mai subtire ramane de 0,3 mm; cu bara de pana acum ar fi avut 0,22', () => {
    const r = ownBody('seen'), html = productionLabelsHtml(r, INFO), css = (rule: string) => Number(new RegExp(`${rule} \\{ width: (\\d+)mm`).exec(html)![1]);
    const label = labelsOf(r).get('C1-01')!;
    expect(barWidth(label)).toBe(code128('PL_ST0101').split('').reduce((n, w) => n + Number(w), 0));
    expect(css('\\.label\\.own \\.bar') / barWidth(label)).toBeCloseTo(0.3, 2);
    expect(css('\n\\.label \\.bar') / (barWidth(label) + 20)).toBeCloseTo(0.22, 2);
  });
  it('programul cu spatiu in nume: scris si citit intreg, fara diacritice', () => {
    const r = ownBody('seen'), parts = r.model.parts.map((p) => (p.id === 'C1-02' ? { ...p, program: 'PL_DR 59D' } : p)), label = labelsOf({ ...r, model: { ...r.model, parts } }).get('C1-02')!;
    expect(modules(label)).toBe(code128('PL_DR 59D'));
    expect(plain(label)).toContain('PL_DR 59D');
    expect(texts(partDrawingSvg(parts.find((p) => p.id === 'C1-02')!, null))).toContain('C1-02 · PL_DR 59D · Laterală');
  });
  it('cu „cod de bare la toate”: piesa fara gauri primeste codul ei, spus ca atare, nu un program care nu exista', () => {
    const r = ownBody('seen'), shelf = r.model.parts.find((p) => p.kind === 'SHELF')!, label = labelsOf(r, { barcodeOnAll: true }).get(shelf.id)!;
    expect(shelf.ops).toEqual([]);
    expect(modules(label)).toBe(code128(shelf.id));
    expect(plain(label)).toContain(`${shelf.id} · fără găuri`);
  });
  it('fara regulile firmei eticheta e cea dinainte: bara are codul piesei, fara marimile noi', () => {
    const r = project([corp('buc_baza')]), html = productionLabelsHtml(r, INFO), label = labelsOf(r).get('C1-01')!;
    expect(modules(label)).toBe(code128('C1-01'));
    expect(html).not.toContain('.label.own');
    expect(html).not.toMatch(/class="label[^"]* own/);
  });
});

describe('grosimea cantului', () => {
  const K = ownBody('base').construction!;
  it('la pornire 1 si 2 mm, din regulile firmei; clasa piesei ramane cea a pretului', () => {
    const r = ownBody('base'), door = r.model.parts.find((p) => p.kind === 'DOOR')!, side = partOf(r, 'C1-01');
    expect([side.edges.L1, door.edges.L1]).toEqual(['0.4', '2']);
    expect([bandSize('0.4', true, K), bandSize('2', true, K), bandSize('0.4', false), bandSize('2', false), bandSize('2', true)]).toEqual([1, 2, 0.4, 2, null]);
    expect([bandText(side, 'ro', K), bandText(door, 'ro', K), bandText(door, 'en', K)]).toEqual(['cant de 1 mm la muchiile din FAȚĂ, de SUS și de JOS', 'cant de 2 mm de jur împrejur', '2 mm edge band all round']);
    expect([bandShort(side, 'ro', K), bandShort(door, 'en', K)]).toEqual([['1: FAȚĂ, SUS, JOS'], ['2: all round']]);
    expect(cutText(door, 'FINISHED', 'ro', 'FORMAL', K)).toBe(`Tăiați la ${door.cutLength} × ${door.cutWidth} mm; cant de 2 mm de jur împrejur; iese ${door.length} × ${door.width}.`);
    expect([door.length - door.cutLength, door.width - door.cutWidth, side.length - side.cutLength, side.width - side.cutWidth]).toEqual([2, 2, 0, 0]);
  });
  it('piesa firmei fara regulile la indemana isi spune doar felul cantului, nu o grosime gresita', () => {
    const r = ownBody('base'), side = partOf(r, 'C1-01');
    expect([bandText(side), bandText(side, 'en')]).toEqual(['cant subțire la muchiile din FAȚĂ, de SUS și de JOS', 'thin edge band on the FRONT, TOP and BOTTOM edges']);
    expect(texts(draw(r, 'C1-01', { construction: undefined }))).toContain('cant subțire');
  });
  it('alta grosime ceruta de firma ajunge pe desen, pe fisa, la totaluri si la lista cantului', () => {
    const r = ownProject([base()], { ...ANSWERS, construction: { bands: { thinMm: 0.8, thickMm: 1.3 } } }), k = r.construction!;
    expect(texts(draw(r, 'C1-01'))).toContain('cant 0,8 mm');
    expect(texts(draw(r, 'C1-01', { locale: 'en' }))).toContain('edge band 0.8 mm');
    const totals = edgeTotals(r.model, k), jobs = edgeJobs(r.model, r.rules.files, 'ro', k);
    expect(totals.map((t) => [t.band, t.bandMm])).toEqual([['2', 1.3], ['0.4', 0.8]]);
    expect(jobs.flatMap((j) => j.rows.flatMap((row) => [...row.sides, ...row.others])).every((s) => s.bandMm === (s.band === '2' ? 1.3 : 0.8))).toBe(true);
    const text = plain(productionSheetsHtml(r, INFO));
    expect(text).toContain('Cantul: linia groasă e de 1,3 mm, cea subțire de 0,8 mm');
    expect(text).not.toMatch(/cant(?:ul)? de (?:0,4|1|2) mm/);
  });
  it('0,4 nu mai apare nicaieri la firma cu cant de 1 mm', () => {
    for (const name of ['base', 'seen', 'chest', 'zones', 'column'] as OwnBody[]) {
      const r = ownBody(name);
      expect([name, /\b0,4\b/.test(plain(productionSheetsHtml(r, INFO).replace(/(?:width|height|x|y|cx|cy|r|d)="[^"]*"/g, ''))), /\b0,4 mm/.test(plain(productionLabelsHtml(r, INFO)))]).toEqual([name, false, false]);
    }
  });
});

describe('cum se citeste coloana de cant', () => {
  it('la corpul cu clapeta se spune si muchia ei', () => {
    const said = (r: ProductionResult) => plain(productionSheetsHtml(r, INFO)).match(/jos e muchia din față \([^)]*\)/g);
    expect(said(ownProject([corp('buc_suspendat_clapeta')], ANSWERS))).toEqual(['jos e muchia din față (la uși, cea cu balamale; la clapetă, cea din dreapta; la cutii, cea de sus)']);
    expect(said(ownProject([base()], ANSWERS))).toEqual(['jos e muchia din față (la uși, cea cu balamale; la cutii, cea de sus)']);
    expect(said(project([corp('buc_suspendat_clapeta')]))).toEqual(['jos e muchia din față (la uși, cea cu balamale)']);
  });
});

describe('masina care da ambele fete dintr-o trecere', () => {
  it('un singur program, vazut dinspre interior; gaurile de dedesubt au randul lor, cerc intrerupt si o spun', () => {
    /* fundul: prinderile lateralelor sus, gaurile picioarelor dedesubt */
    const r = ownBody('onePass'), part = partOf(r, 'C1-03'), programs = programsFor(part, r.rules.files), rows = holeTable(programs[0]);
    expect([programs.length, programs[0].faceUp, programs[0].name]).toEqual([1, 'A', part.program]);
    for (const p of r.model.parts) for (const own of programsFor(p, r.rules.files)) expect([p.id, own.faceUp, own.sides]).toEqual([p.id, 'A', 1]);
    const under = rows.filter((x) => x.below);
    expect(under.length).toBeGreaterThan(0);
    expect(under.every((x) => x.face === 'SUS' && !x.through)).toBe(true);
    /* cate gauri sunt date de dedesubt in program, atatea sunt si in randurile lor */
    expect(under.reduce((n, x) => n + x.points.length, 0)).toBe(programs[0].drills.filter((d) => d.below).length);
    const ro = draw(r, 'C1-03'), en = draw(r, 'C1-03', { locale: 'en' });
    expect(texts(ro)).toContain('Fața interioară în sus');
    expect(texts(ro)).toContain('Placa nu se întoarce: mașina dă găurile din ambele fețe dintr-o trecere.');
    expect(texts(en)).toContain('Do not turn the panel: the machine drills both faces in one go.');
    expect([texts(ro).includes(', pe fața dinspre masă, '), texts(en).includes(', on the face towards the table, ')]).toEqual([true, true]);
    expect([texts(ro).includes('de dedesubt'), texts(en).includes('from below')]).toEqual([false, false]);
    expect(ro.split('stroke-dasharray="2 1.6"').length - 1).toBeGreaterThanOrEqual(programs[0].drills.filter((d) => d.below).length);
    expect(titles(r, 'C1-03').filter((t) => t.includes(', pe fața dinspre masă'))).toHaveLength(under.length);
    expect(titles(r, 'C1-03', 'en').filter((t) => t.includes(', on the face towards the table'))).toHaveLength(under.length);
  });
  it('eticheta si fisa spun aceeasi fata, iar nimeni nu e trimis sa intoarca placa', () => {
    const r = ownBody('onePass'), text = plain(productionSheetsHtml(r, INFO));
    expect(plain(labelsOf(r).get('C1-01')!)).toContain('fața interioară în sus');
    expect(text).toContain('Verificați cotele și ce față stă în sus');
    expect(text).toContain('placa nu se întoarce: programul o vede dinspre interiorul corpului, iar mașina dă găurile din ambele fețe dintr-o trecere; altfel, răspundeți „Nu” la „Ambele fețe dintr-o trecere”');
    expect(plain(productionSheetsHtml(ownBody('all'), INFO))).toContain('dinspre interiorul corpului (fața și spatele cutiei de sertar, din exterior), iar mașina');
    expect(text).not.toMatch(/întoarceți placa|Partea 1 din 2|sensul în care se întoarce/);
  });
  it('cu masina care intoarce placa, textele raman cele cu doua parti', () => {
    const r = ownBody('turned'), text = plain(productionSheetsHtml(r, INFO));
    expect(text).toContain('sensul în care se întoarce placa');
    expect(text).not.toContain('de dedesubt:');
    expect(r.model.parts.flatMap((p) => programsFor(p, r.rules.files)).flatMap(holeTable).some((x) => x.below)).toBe(false);
  });
});

/* foaia cu regulile: [titlu, text] */
const rulesOf = (r: ProductionResult): Map<string, string> => {
  const html = productionSheetsHtml(r, INFO, ['SUMMARY']), at = html.search(/<h3>Regul[^<]*<\/h3><table>/);
  return new Map([...html.slice(at).split('</table>')[0].matchAll(/<tr><td class="nw b">([^<]*)<\/td><td>([^<]*)<\/td>/g)].map((m) => [m[1], m[2]] as const));
};
describe('foaia cu regulile firmei', () => {
  it('la pornire spune regulile dupa care e facut corpul, nu cotele grilei de 32', () => {
    const r = ownBody('start'), rows = rulesOf(r), all = [...rows.values()].join('\n');
    expect(plain(productionSheetsHtml(r, INFO))).toContain('Regulile firmei, folosite la acest proiect');
    expect(rows.get('Carcasa')).toBe('lateralele stau pe fund; la suspendate, comode și baie, laterala care se vede coboară peste capătul fundului; traversele de sus au 80 mm');
    expect(rows.get('Îmbinarea carcasei')).toBe('euroșurub 7 × 50: Ø8 prin placă, Ø4,5 × 33 mm în muchie');
    expect(rows.get('Locul îmbinărilor')).toBe('prima la 50 mm de față, ultima la 50 mm de spate, cel mult 450 mm între ele; pe traversă, la 20 mm de fiecare muchie a ei');
    expect(rows.get('Dibluri')).toBe('fără, deci fără adeziv');
    expect(rows.get('Cota de tăiere')).toBe('mașina de cant frezează 1 mm din muchie, apoi lipește: la cantul de 1 mm se taie la cota finită, la cel de 2 mm cu 1 mm mai mic pe fiecare latură cu cant');
    expect(rows.get('Polița')).toBe('cu 2 mm în spatele feței, fără joc lateral; fără sprijin la mijloc, cel mult 900 mm, la bucătărie 700 mm');
    expect(rows.get('Fronturi')).toBe('rost de 3 mm între ele, de 1,5 mm pe marginea corpului; o ușă până la 700 mm lățime de corp, două sau mai multe peste');
    expect(rows.get('Plinta')).toBe('placă în decorul ușilor; cu 2 mm mai joasă decât piciorul; în spatele feței fundului cu 70 mm la bucătărie și cu 5 mm în rest, prinsă cu clipsuri de picioare; la capătul liber se întoarce până la perete');
    expect(rows.get('Spatele')).toBe('cu 3 mm mai mic decât corpul, pe fiecare cotă');
    expect(rows.get('Lucru de mână')).toBe('spatele se prinde cu șuruburi din 100 în 100 mm; corpurile de la 1000 mm în sus se prind de perete, iar în camera copilului toate');
    expect(all).not.toMatch(/grila|confirmat|37 mm de față, ultima|undefined|NaN|null/i);
  });
  it('ce nu e in proiect nu are rand; ce e, are', () => {
    const start = rulesOf(ownBody('start')), all = rulesOf(ownBody('all'));
    for (const title of ['Unde s-ar vedea capul', 'Polița fixă', 'Sertare', 'Îmbinarea cutiei', 'Uși glisante', 'Panouri și umpleri']) expect([title, start.has(title)]).toEqual([title, false]);
    expect(all.get('Unde s-ar vedea capul')).toBe('prindere cu carcasă: Ø25 × 12,6 mm pe fața interioară, șurub Ø5 × 33 mm în muchia plăcii vecine');
    expect(all.get('Polița fixă')).toMatch(/^Rafix: locaș Ø20 × 15 mm pe fața de jos, la 9,5 mm de capăt, și bolț în gaură Ø5; câte sunt fixe: 1 la corpul mai înalt de 1500 mm, 3 la coloana cu aparat/);
    expect(all.get('Sertare')).toBe('cutie din placă, pe glisiere ascunse; găurile glisierei: MATRIX UM A30, Ø5 × 13 mm');
    expect(all.get('Balamale')).toContain('diblurile cupei: Ø8 × 13 mm');
    expect(rulesOf(ownBody('panel')).get('Panouri și umpleri')).toContain('holșuruburile lui, 4 × 30, se dau din interiorul corpului');
    expect(rulesOf(ownBody('startColumn')).get('Spatele')).toBe('cu 3 mm mai mic decât corpul, pe fiecare cotă; la coloana cu aparat lipsește în dreptul lui, iar marginea se prinde pe mijlocul poliței fixe');
    expect(rulesOf(ownBody('startChest')).get('Sertare')).toContain('găurile glisierei: după șablonul ei');
  });
  it('raspunsurile firmei schimba randurile lor', () => {
    const r = ownProject([seenBase()], {
      ...SEEN, hand: { backScrewStepMm: null, wallFixFromMm: null, countersinkMm: 10 },
      construction: { panels: { seenSide: 'SIDE' }, joints: { endMm: 60, maxStepMm: 400, railEndMm: 25 }, bands: { thinMm: 0.8, thickMm: 2, premillMm: 0 }, shelves: { frontMm: 5, sideMm: 1, maxSpanMm: 850, maxSpanKitchenMm: 600 }, fronts: { gapMm: 4, oneDoorUpToMm: 650 }, plinth: { shortMm: 3, setbackKitchenMm: 60, returns: false } },
    }), rows = rulesOf(r);
    expect(rows.get('Locul îmbinărilor')).toBe('prima la 60 mm de față, ultima la 60 mm de spate, cel mult 400 mm între ele; pe traversă, una singură, la mijlocul lățimii ei');   // la 25 de fiecare muchie, doua suruburi s-ar calca
    expect(rows.get('Cota de tăiere')).toBe('mașina de cant nu frezează muchia: la cantul de 0,8 mm se taie cu 0,8 mm mai mic pe fiecare latură cu cant, la cel de 2 mm cu 2 mm mai mic pe fiecare latură cu cant');
    expect(rows.get('Polița')).toBe('cu 5 mm în spatele feței, cu joc de 1 mm pe fiecare parte; fără sprijin la mijloc, cel mult 850 mm, la bucătărie 600 mm');
    expect(rows.get('Fronturi')).toBe('rost de 4 mm între ele, de 2 mm pe marginea corpului; o ușă până la 650 mm lățime de corp, două sau mai multe peste');
    expect(rows.get('Plinta')).toBe('placă în decorul ușilor; cu 3 mm mai joasă decât piciorul; în spatele feței fundului cu 60 mm la bucătărie și cu 5 mm în rest, prinsă cu clipsuri de picioare');
    /* null = firma nu face lucrul acela */
    expect(rows.get('Lucru de mână')).toBe('teșire la Ø10 pentru capul euroșuruburilor; în camera copilului, toate corpurile se prind de perete');
    /* carcasa cu excentrice nu are ce tesi, iar corpul fara traverse nu are blat de prins */
    const cams = rulesOf(ownProject([wardrobe()], { hand: { countersinkMm: 10, backScrewStepMm: 100, worktopFromBelow: true }, construction: { joints: { screw: 'CAM' } } }, 'dormitor'));
    expect(cams.get('Lucru de mână')).toBe('spatele se prinde cu șuruburi din 100 în 100 mm; corpurile de la 1000 mm în sus se prind de perete, iar în camera copilului toate');
  });
  it('corpul de colt e desenat din partea deschisa: se vad politele, usile si manerul; fara regulile firmei, ca pana acum', () => {
    const corner = () => corp('buc_colt', { latime: 900, latime2: 900, inaltime: 750, adancime: 530, polite: 1 }), own = ownProject([corner()], ANSWERS).model, old = project([corner()]).model;
    const hidden = (m: typeof own): string[] => { const text = texts(cabinetIsometricSvg(m, 'C1', { theme: 'print', hideFronts: true })).match(/Nu se văd în desen: ([\d, ]+)/); return text ? text[1].split(', ').map((n) => m.parts.find((p) => p.id.endsWith(`-${n.trim()}`))!.kind) : []; };
    expect(new Set(hidden(own))).toEqual(new Set(['BACK_PANEL']));
    expect(hidden(old)).toContain('SHELF');
    /* fiecare pas care pune o placa sau un maner se vede: desenul lui difera de cel dinainte */
    const c = own.cabinets[0], steps = assemblySteps(own, c.id, { hand: {} }, ownBody('base').construction), pictures = assemblyStepSvgs(own, c.id, steps);
    for (const [i, s] of steps.entries()) if (s.boards.length || s.hardwareItems.some((n) => c.hardware[n].kind === 'HANDLE')) expect(pictures[i], s.title).toContain('#8f3a12');
  });
  it('piesa care se taie la alta cota decat in plan: nici rand in foaie, nici program, iar eticheta o spune', () => {
    /* firma cere 16 mm joc, glisiera ei cere 13: cutia din plan nu e buna */
    const r = ownProject([chest(700)], { ...ANSWERS, construction: { drawers: { playMm: 16 } } }, 'dormitor'), drawer = (p: ProductionPart) => ['BOX_FRONT', 'BOX_BACK', 'BOX_BOTTOM'].includes(p.kind), other = r.model.parts.filter(drawer);
    expect([r.model.issues.some((i) => i.code === 'RUNNER_BOX_WIDTH'), other.length > 0]).toEqual([true, true]);
    const listed = new Set(sheet14(r.model, r.rules).rows.map((x) => x.part.id));
    expect(other.filter((p) => listed.has(p.id))).toEqual([]);
    const labels = productionLabelsHtml(r, INFO).split('<div class="label').slice(1), of = (p: ProductionPart) => labels.find((x) => x.includes(`<div class="code">${p.id}`))!;
    for (const p of r.model.parts.filter((x) => x.ops.length)) {
      expect([p.id, of(p).includes('fără program: cota din plan nu e bună'), of(p).includes('class="bar')]).toEqual([p.id, drawer(p), !drawer(p)]);
      if (drawer(p)) expect(of(p)).toContain('NU SE TAIE');
    }
  });
  it('masca de capat: rostul de 3 mm dintre corp si usa intra in cota din raspuns', () => {
    const said = (overFrontMm?: number): string => rulesOf(ownProject([seenBase()], overFrontMm === undefined ? {} : { construction: { panels: { overFrontMm } } })).get('Panouri și umpleri')!.split(';')[0];
    const from = (mm: number, fronts: string): string => `panoul de capăt trece de fața corpului cu ${mm} mm${fronts}`;
    expect([said(), said(3), said(10), said(0)]).toEqual([from(21, ', la nivel cu fronturile'), from(21, ', la nivel cu fronturile'), from(28, ', cu 7 mm peste fronturi'), from(18, ', cu 3 mm în spatele feței fronturilor')]);
    /* raftul nu are niciun front in fata corpului: ramane doar cota de la corp */
    /* raspunsul „panoul merge pana la podea” se citeste pe foaie doar cand exista un corp de pe podea cu panou */
    const down = { construction: { panels: { toFloor: true } } }, floor = 'la corpurile de pe podea, panoul de capăt merge până jos', rowOf = (corpuri: Record<string, unknown>[], rules: object) => rulesOf(ownProject(corpuri, rules)).get('Panouri și umpleri') ?? '';
    expect([rowOf([seenBase()], down), rowOf([seenBase()], {}), rowOf([wall()], down)].map((x) => x.includes(floor))).toEqual([true, false, false]);
    const open = rulesOf(ownProject([corp('raft', { latime: 700, optiuni: { lateralaVazutaSt: true } })], {}, 'living')).get('Panouri și umpleri');
    expect(open).toBe('panoul de capăt trece de fața corpului cu 21 mm; holșuruburile lui, 4 × 30, se dau din interiorul corpului');
    /* usa din sticla e subtire, deci panoul trece mult de ea; panoul pus ca piesa separata nu are corp de la care sa se masoare */
    const mixed = rulesOf(ownProject([seenBase(), corp('liv_vitrina', { optiuni: { lateralaVazutaSt: true } }), corp('panou_capat', { inaltime: 750, latime: 591 })], {}, 'living')).get('Panouri și umpleri');
    expect(mixed).toBe('panoul de capăt trece de fața corpului cu 21 mm, la nivel cu fronturile (C1); cu 21 mm, cu 14 mm peste fronturi (C2); holșuruburile lui, 4 × 30, se dau din interiorul corpului');
    /* si chiar asa stau placile: masca fata de fata usii */
    for (const [over, proud] of [[3, 0], [10, 7], [0, -3]]) {
      const r = ownProject([seenBase()], { construction: { panels: { overFrontMm: over } } }), front = (kind: string): number => Math.max(...r.model.parts.filter((p) => p.kind === kind).flatMap((p) => p.frames.map((frame) => boxOf({ frame, length: p.length, width: p.width, thickness: p.thickness }).max[2])));
      expect(front('END_PANEL') - front('DOOR')).toBeCloseTo(proud, 1);
    }
  });
  it('polita tine carti: limita ei e pe foaie numai cand corpul e pentru carti', () => {
    const shelf = (type: string, room = 'living'): string => rulesOf(ownProject([corp(type)], {}, room)).get('Polița')!;
    for (const type of ['liv_biblioteca', 'raft', 'bir_etajera']) expect(shelf(type)).toMatch(/, pentru cărți 600 mm$/);
    expect(shelf('dre_modul_polite')).not.toContain('cărți');
  });
  it('corpul de colt isi pastreaza carcasa, iar traversa ingusta are un singur surub', () => {
    const kitchen = rulesOf(ownProject([corp('buc_baza'), corp('buc_colt')], {}));
    expect(kitchen.get('Carcasa')).toContain('lateralele stau pe fund; la corpul de colț, fundul și capacul stau între laterale');
    expect(kitchen.get('Polița')).toMatch(/^cu 2 mm în spatele feței \(la corpul de colț, cu 30 mm\), fără joc lateral/);
    const rail = (railWidthMm: number, railEndMm: number): string => rulesOf(ownProject([corp('buc_baza')], { construction: { carcass: { railWidthMm }, joints: { railEndMm } } })).get('Locul îmbinărilor')!.split('; ')[1];
    expect([rail(70, 20), rail(80, 20), rail(80, 30)]).toEqual(['pe traversă, una singură, la mijlocul lățimii ei', 'pe traversă, la 20 mm de fiecare muchie a ei', 'pe traversă, una singură, la mijlocul lățimii ei']);
  });
  it('un proiect fara fund nu spune cum sta fundul', () => {
    expect(rulesOf(ownProject([corp('bir_birou')], {}, 'birou')).has('Carcasa')).toBe(false);
  });
  it('fara regulile de constructie ramane foaia dinainte', () => {
    const r = project([corp('buc_baza')], { hand: { countersinkMm: 10 } }), rows = rulesOf(r), text = plain(productionSheetsHtml(r, INFO));
    expect(text).toContain('Regulile de găurire folosite');
    expect(text).not.toMatch(/Regulile firmei, folosite|euroșurub|De comandat|holșuruburi 4 × 30|clipsuri/i);
    expect([...rows.keys()].slice(0, 3)).toEqual(['Îmbinarea carcasei', 'Dibluri', 'Suporți de poliță']);
    expect(rows.get('Lucru de mână')).toBe('teșire la Ø10 pentru capul confirmatelor');
  });
});

/* randul unui fel de feronerie din tabelul corpului: ultima coloana */
const fittingRow = (r: ProductionResult, name: string): string => new RegExp(`\\n${name}[^¦]*¦[^¦]*¦ ([^¦]*) ¦`).exec(plain(productionSheetsHtml(r, INFO, ['CABINETS'])))?.[1] ?? '';
const placesOf = (r: ProductionResult, i = 0): PlacedHardware[] => hardwarePlaces(r.model.cabinets[i], r.model.parts, r.rules);
const told = (r: ProductionResult, locale: DrawingLocale = 'ro'): string[] => placeTexts(placesOf(r), locale).map(({ on, text }) => [on, text].filter(Boolean).join(': '));
const boxOfPart = (r: ProductionResult, id: string, frame = 0) => { const p = partOf(r, id); return boxOf({ frame: p.frames[frame], length: p.length, width: p.width, thickness: p.thickness }); };
const n = (x: number): string => String(Math.round(x * 10) / 10).replace('.', ',');

describe('foaia cu regulile spune ce au placile de fata', () => {
  const holesOf = (r: ProductionResult, kinds: string[], purpose: HolePurpose): number => r.model.parts.filter((p) => kinds.includes(p.kind)).reduce((n, p) => n + p.ops.filter((o) => o.kind === 'HOLE' && o.purpose === purpose).length, 0);
  it('imbinarea cutiei: dibluri si euroșuruburi prin fund numai unde sunt gaurile lor', () => {
    const BOX = ['BOX_SIDE', 'BOX_FRONT', 'BOX_BACK', 'BOX_BOTTOM'], BALL: AnyRec = { ...ANSWERS, runners: { ball: 'BALL_45' }, construction: { drawers: { box: 'BALL' } } };
    for (const [name, section] of [['ascunse', ANSWERS], ['bile', BALL]] as const) {
      const r = ownProject([chest(700)], section, 'dormitor'), text = rulesOf(r).get('Îmbinarea cutiei')!;
      expect([name, text.includes('dibluri'), text.includes('prin fundul cutiei')]).toEqual([name, holesOf(r, BOX, 'DOWEL_EDGE') > 0, holesOf(r, ['BOX_BOTTOM'], 'CONFIRMAT_FACE') > 0]);
      expect(text).toBe(name === 'bile' ? 'excentric Ø15 la 34 mm de capăt' : 'excentric Ø15 la 34 mm de capăt, cu dibluri Ø8, și euroșuruburi de dedesubt, prin fundul cutiei');
    }
  });
  it('glisiera sau placa care cere alta cutie si polita coltului: regula ramane scrisa, dar randul spune ca gaurile nu sunt in program', () => {
    const thick = structuredClone(catalog), BODY = ['SIDE', 'DIVIDER'], BOX = ['BOX_SIDE', 'BOX_FRONT', 'BOX_BACK', 'BOX_BOTTOM'], CAM = 'excentric Ø15 la 34 mm de capăt', NOT = ', dar la acest proiect nu';
    for (const p of thick.pal) p.grosime = 22;
    const look = (r: ProductionResult): unknown[] => { const rows = rulesOf(r); return [holesOf(r, BODY, 'RUNNER') > 0, rows.get('Sertare')!.split('găurile glisierei: ')[1], holesOf(r, BOX, 'CAM') > 0, rows.get('Îmbinarea cutiei')]; };
    /* cutia facuta pentru alta glisiera: nici gaurile glisierei, nici ale cutiei. Eurosuruburile carcasei nu tin loc de cele ale cutiei */
    const kitchen = corp('buc_sertare', { latime: 600, inaltime: 750, adancime: 530, sertare: 3, optiuni: { tipSertar: 'bile' } }), TANDEM = { ...ANSWERS, runners: { ball: 'TANDEM_560H' } };
    expect(holesOf(ownProject([kitchen], TANDEM), ['BOTTOM'], 'CONFIRMAT_FACE')).toBeGreaterThan(0);
    for (const r of [ownProject([chest(700)], TANDEM, 'dormitor'), ownProject([kitchen], TANDEM)]) expect(look(r)).toEqual([false, `TANDEM 560H, Ø5 × 13 mm${NOT} sunt în program`, false, `${CAM}${NOT} e în program`]);
    /* laterale prea groase pentru glisiera: corpul e gaurit, cutia nu */
    expect(look(ownProject([chest(700)], ANSWERS, 'dormitor', thick))).toEqual([true, 'MATRIX UM A30, Ø5 × 13 mm', false, `${CAM}${NOT} e în program`]);
    expect(look(ownProject([chest(700)], ANSWERS, 'dormitor'))).toEqual([true, 'MATRIX UM A30, Ø5 × 13 mm', true, `${CAM}, cu dibluri Ø8, și euroșuruburi de dedesubt, prin fundul cutiei`]);
    /* sub cuptor sta doar un front: nici cutie, nici gauri de glisiera */
    const under = rulesOf(ownProject([ovenBase()], ANSWERS));
    expect([under.get('Sertare')!.endsWith(`${NOT} sunt în program`), under.has('Îmbinarea cutiei')]).toEqual([true, false]);
    for (const [name, body] of [['colt', corp('buc_colt')], ['baza', base()]] as const) {
      const r = ownProject([body], ANSWERS), pins = holesOf(r, BODY, 'SHELF_PIN') > 0;
      expect([name, pins, rulesOf(r).get('Suporți de poliță')!.endsWith(`${NOT} sunt în program`)]).toEqual([name, name === 'baza', name === 'colt']);
    }
  });
  it('traversele mai inguste, la corpul putin adanc, se spun langa cota din reguli', () => {
    const r = ownProject([base(), base({ adancime: 150, polite: 0 })], ANSWERS), widths = [...new Set(r.model.parts.filter((p) => p.codeKey === 'RAIL_FRONT').map((p) => p.width))];
    expect(widths).toEqual([80, 75]);
    expect(rulesOf(r).get('Carcasa')).toMatch(/; traversele de sus au 80 mm, iar unde corpul nu e destul de adânc, 75 mm$/);
    expect(rulesOf(ownBody('base')).get('Carcasa')).toMatch(/; traversele de sus au 80 mm$/);
  });
});

describe('bara de haine si manerele fara gauri in program', () => {
  it('bara: inaltimea peste fata de sus a fundului si distanta de la muchia din fata, din pozitia ei din model', () => {
    const r = ownBody('rail'), c = r.model.cabinets[0], bars = c.hardware.filter((h) => h.kind === 'RAIL'), bottom = boxOfPart(r, r.model.parts.find((p) => p.kind === 'BOTTOM')!.id), side = boxOfPart(r, 'C1-01');
    expect(bars.map((b) => b.drilled)).toEqual([false, false]);
    const [, y, z] = bars[0].position, text = `axul la ${n(y - bottom.max[1])} mm peste fața de sus a fundului și la ${n(side.max[2] - z)} mm de muchia din față`;
    /* a patra parte din adancime ar fi gresit: bara sta pe mijlocul corpului de 580 */
    expect([n(side.max[2] - z), y - bottom.max[1] > 1800]).toEqual(['290', true]);
    expect([fittingRow(r, 'Bară de haine'), told(r)[0]]).toEqual([text, text]);
    expect(plain(productionSheetsHtml(r, INFO, ['CABINETS']))).toContain(`Bara de haine: ${text}.`);
    expect(told(r, 'en')[0]).toBe(`axis ${n(y - bottom.max[1])} mm above the top face of the bottom panel and 290 mm from the front edge`);
  });
  it('doua bare la inaltimi diferite isi spun golul; la aceeasi inaltime nu e nevoie', () => {
    const r = ownBody('rail'), c = r.model.cabinets[0], [, second] = c.hardware.flatMap((h, i) => (h.kind === 'RAIL' ? [i] : []));
    const lower = { ...r, model: { ...r.model, cabinets: [{ ...c, hardware: c.hardware.map((h, i) => (i === second ? { ...h, position: [h.position[0], h.position[1] - 900, h.position[2]] as [number, number, number] } : h)) }] } };
    expect(told(lower).slice(0, 2).map((t) => t.split(':')[0])).toEqual(['în golul 1 din stânga', 'în golul 2 din stânga']);
    expect(told(lower, 'en')[1]).toMatch(/^in opening 2 from the left: axis /);
    expect(told(r)[0]).not.toContain('golul');
  });
  it('vederea din fata a corpului deseneaza manerul la acelasi loc, nu un semn sus pe sertar; numarul piesei nu sta peste el', () => {
    const lines = (svg: string): number[][] => [...svg.matchAll(/<line data-handle="" x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)"/g)].map((m) => m.slice(1).map(Number));
    const narrow = ownProject([corp('buc_sertare', { latime: 200, inaltime: 750, adancime: 530, usi: 0, polite: 0, sertare: 3 })], ANSWERS);
    for (const r of [ownBody('chest'), ownBody('base'), ownBody('wall'), ownBody('ovenDrawer'), narrow]) {
      const c = r.model.cabinets[0], svg = cabinetFrontSvg(r.model, c.id, { theme: 'print', widthPx: 270, maxHeightPx: 300 }), handles = c.hardware.filter((h) => h.kind === 'HANDLE'), drawn = lines(svg);
      expect([handles.length > 0, drawn.length, svg.includes('data-drawer')]).toEqual([true, handles.length, false]);
      handles.forEach((h, i) => {
        const part = r.model.parts.find((p) => p.boardKeys.includes(h.boardKey!))!, box = boxOfPart(r, part.id);
        const [x, y, wide] = new RegExp(`data-part="${part.id}"[^>]*><rect x="([^"]+)" y="([^"]+)" width="([^"]+)"`).exec(svg)!.slice(1).map(Number), scale = wide / (box.max[0] - box.min[0]);
        const cx = x + (h.position[0] - box.min[0]) * scale, cy = y + (box.max[1] - h.position[1]) * scale, half = (h.size! / 2) * scale, upright = h.dir[1] === 'Y';
        const want = upright ? [cx, cy - half, cx, cy + half] : [cx - half, cy, cx + half, cy], [x1, y1, x2, y2] = drawn[i], have = [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)];
        want.forEach((v, n) => expect(Math.abs(v - have[n]), `${part.id} ${n}`).toBeLessThan(0.3));
        for (const m of svg.matchAll(/<text x="([^"]+)" y="([^"]+)"[^>]*>(\d\d)<\/text>/g)) expect(Number(m[1]) + 6 < have[0] || Number(m[1]) - 6 > have[2] || Number(m[2]) + 1 < have[1] || Number(m[2]) - 8 > have[3], `${part.id} si numarul ${m[3]}`).toBe(true);
      });
    }
    /* fara regulile firmei: semnul de dinainte */
    const old = project([corp('dor_comoda')]), svg = cabinetFrontSvg(old.model, old.model.cabinets[0].id);
    expect([svg.includes('data-drawer'), svg.includes('data-handle')]).toEqual([true, false]);
  });
  it('usa obisnuita: prima gaura, de la muchia fara balamale si de la capatul din partea manerului', () => {
    const r = ownBody('base'), handle = r.model.cabinets[0].hardware.find((h) => h.kind === 'HANDLE')!, door = r.model.parts.find((p) => p.boardKeys.includes(handle.boardKey!))!, box = boxOfPart(r, door.id);
    const across = door.hinge === 'RIGHT' ? handle.position[0] - box.min[0] : box.max[0] - handle.position[0], down = box.max[1] - handle.position[1] - handle.size! / 2;
    expect([across, down]).toEqual([40, 40]);
    expect(told(r)).toEqual(['vertical, prima gaură la 40 mm de muchia fără balamale și la 40 mm de capătul de sus al ușii']);
    expect(told(r, 'en')).toEqual(['vertical, first hole 40 mm from the edge without hinges and 40 mm from the top end of the door']);
    expect(told(ownBody('wall'))).toEqual(['vertical, prima gaură la 40 mm de muchia fără balamale și la 40 mm de capătul de jos al ușii']);
  });
  it('doua usi suprapuse: fiecare maner isi spune usa, fiindca sta la alt capat', () => {
    const r = ownBody('column'), texts = told(r), ends = Object.fromEntries(texts.map((t) => [/capătul de (sus|jos)/.exec(t)![1], t.split(':')[0]]));
    expect(texts).toHaveLength(2);
    /* usa de jos are manerul la capatul de sus, cea de sus la capatul de jos */
    const on = Object.fromEntries(placesOf(r).map((x) => { const c = r.model.cabinets[0], y = c.hardware[x.items[0]].position[1]; return [x.place.kind === 'DOOR_END' ? x.place.end : '', y]; }));
    expect(on.TOP).toBeLessThan(on.BOTTOM);
    expect(Object.values(ends).every((t) => /^la ușa \d+/.test(t))).toBe(true);
    expect(new Set(Object.values(ends)).size).toBe(2);
    expect(fittingRow(r, 'Mâner')).toBe(texts.join('; '));
  });
  it('usa inalta: mijlocul la inaltimea mainii, masurat de la capatul ei de jos si de la podea', () => {
    const r = ownBody('wardrobe'), handle = r.model.cabinets[0].hardware.find((h) => h.kind === 'HANDLE')!, door = r.model.parts.find((p) => p.boardKeys.includes(handle.boardKey!))!, up = handle.position[1] - boxOfPart(r, door.id).min[1];
    expect(told(r).slice(1)).toEqual([`vertical, mijlocul la ${n(up)} mm de capătul de jos al ușii (1000 mm de la podea) și la 40 mm de muchia fără balamale`]);
    expect(told(r, 'en').slice(1)).toEqual([`vertical, centre ${n(up).replace(',', '.')} mm from the bottom end of the door (1000 mm from the floor) and 40 mm from the edge without hinges`]);
  });
  it('frontul de sertar si clapeta; manerul cerut sus isi spune marginea', () => {
    expect([told(ownBody('chest')), told(ownBody('chest'), 'en')]).toEqual([['orizontal, în mijlocul frontului de sertar, pe lățime și pe înălțime'], ['horizontal, in the middle of the drawer front, both ways']]);
    expect(told(ownProject([chest(700)], { ...ANSWERS, handles: { drawer: 'TOP', drawerTopMm: 45 } }, 'dormitor'))).toEqual(['orizontal, la mijlocul lățimii frontului, la 45 mm de marginea lui de sus']);
    expect([told(ownBody('flap')), told(ownBody('flap'), 'en')]).toEqual([['orizontal, la mijlocul lățimii clapetei, la 40 mm de marginea ei de jos'], ['horizontal, in the middle of the flap’s width, 40 mm from its bottom edge']]);
    expect(placeTexts([{ place: { kind: 'DOOR_END', knob: true, edge: 35, end: 'TOP', first: 60 }, items: [0], parts: ['C1-07'] }])).toEqual([{ on: '', text: 'gaura la 35 mm de muchia fără balamale și la 60 mm de capătul de sus al ușii' }]);
  });
  it('„dupa sablon” nu se mai spune la ele; la feroneria cu sablon ramane, iar gaurile din program raman pe randul lor', () => {
    for (const name of ['rail', 'base', 'chest', 'flap'] as OwnBody[]) {
      const steps = plain(productionSheetsHtml(ownBody(name), INFO, ['CABINETS'])).split('Montajul pas cu pas')[1];
      expect([name, fittingRow(ownBody(name), 'Mâner').includes('șablon'), steps.split(/\n\s*(?=\d+\. )/).filter((s) => /mâner|bar[ăe] de haine/.test(s) && s.includes('se pune după șablon')).length]).toEqual([name, false, 0]);
    }
    expect(plain(productionSheetsHtml(ownBody('startChest'), INFO, ['CABINETS']))).toContain('se pune după șablon');
    const drilled = ownProject([base()], { ...ANSWERS, handles: { holes: 'BAR', spacingMm: 160 } });
    expect([placesOf(drilled), fittingRow(drilled, 'Mâner')]).toEqual([[], 'Ø5 străpunse']);
    expect(rulesOf(ownBody('base')).get('Mânere')).toBe('fără găuri în program; locul lor e scris pe pagina corpului, la feronerie');
  });
  it('fara regulile firmei randurile raman cele dinainte', () => {
    const r = project([corp('dor_dulap')]);
    expect(placesOf(r)).toEqual([]);
    expect([fittingRow(r, 'Bară de haine'), fittingRow(r, 'Mâner')]).toEqual(['după șablon', 'după șablon']);
  });
});

describe('corpul cu nisa de aparat', () => {
  const MARK = 'provizoriu: verificați nișa pe fișa aparatului înainte de tăiere';
  it('randul corpului, pagina lui si foile de debitare spun ca e provizoriu, cu cotele nisei', () => {
    for (const name of ['column', 'fridge', 'ovenBase', 'ovenDrawer'] as OwnBody[]) {
      const r = ownBody(name), row = /\nC1 ¦[^\n]*/.exec(plain(productionSheetsHtml(r, INFO, ['SUMMARY'])))![0], page = plain(productionSheetsHtml(r, INFO, ['CABINETS'])).split('Feroneria unui corp')[0];
      expect([name, row.includes(MARK), row.includes('complet')]).toEqual([name, true, false]);
      expect(page).toMatch(/Provizoriu: verificați nișa pe fișa aparatului înainte de tăiere\. Aici nișa are 564 × \d+(?:,\d)? mm\./);
      expect(plain(productionSheetsHtml(r, INFO, ['SAW'])).split('Placa 1 din')[0]).toContain(`C1 ${MARK}.`);
    }
  });
  it('pe planul placilor, doar foile cu piese ale corpului cu nisa; celalalt corp nu se marcheaza', () => {
    const r = ownProject([ovenBase(), ...Array.from({ length: 6 }, () => wardrobe())], ANSWERS), pages = plain(productionSheetsHtml(r, INFO, ['SAW'])).split(/\n(?=Pl(?:aca|ăcile) \d)/).slice(1);
    const mine = pages.filter((p) => /\nC1-\d+/.test(p)), others = pages.filter((p) => !/\nC1-\d+/.test(p));
    expect([mine.length > 0, others.length > 0, mine.every((p) => p.includes(`C1 ${MARK}.`)), others.some((p) => p.includes('provizoriu'))]).toEqual([true, true, true, false]);
    const rows = plain(productionSheetsHtml(r, INFO, ['SUMMARY'])).match(/\nC\d ¦[^\n]*/g)!;
    expect(rows.map((x) => x.includes('provizoriu'))).toEqual([true, false, false, false, false, false, false]);
  });
  it('lista trimisa la taiat o spune la „Observații”, pe randul pieselor lui; formatele de import raman neatinse', () => {
    const r = ownProject([ovenBase(), base()], ANSWERS), rows = cutFile('supplier-csv', r.model, r).split('\r\n').slice(1).filter(Boolean).map((line) => line.split(';'));
    const noted = rows.filter((c) => c[16].includes('verificați nișa')), mine = rows.filter((c) => c[14].split(', ').includes('C1'));
    expect([mine.length > 0, noted.length < rows.length]).toEqual([true, true]);
    expect(noted.map((c) => c[1])).toEqual(mine.map((c) => c[1]));
    /* randul comun cu alt corp numeste doar piesele celui provizoriu */
    for (const c of noted) expect(c[16]).toBe(`${c[14] === 'C1' ? '' : `${c[15].split(', ').filter((id) => id.startsWith('C1-')).map((id) => id.replace(/ \(.*/, '')).join(', ')}: `}Corp provizoriu: verificați nișa pe fișa aparatului înainte de tăiere`);
    const { niche: _niche, ...plain } = r.model.cabinets[0], quiet = { ...r, model: { ...r.model, cabinets: [plain, r.model.cabinets[1]] } };
    for (const id of ['cutlist-optimizer', 'opticut', 'optimik', 'cutrite-pnx'] as const) expect(cutFile(id, r.model, r), id).toBe(cutFile(id, quiet.model, r));
    expect(cutFile('supplier-csv', quiet.model, r)).not.toContain('provizoriu');
  });
  it('corpul fara aparat si proiectul fara regulile firmei nu au nimic in plus', () => {
    expect(plain(productionSheetsHtml(ownBody('base'), INFO))).not.toMatch(/provizoriu/i);
    expect(plain(productionSheetsHtml(project([corp('buc_coloana')]), INFO))).not.toMatch(/provizoriu|deflector|Blocați/i);
  });
});

const lowFronts = (): AnyRec => corp('buc_sertare', { latime: 600, inaltime: 750, adancime: 530, sertare: 8, optiuni: { tipSertar: 'bile' } });
describe('sertarul care se loveste cand iese', () => {
  it('placile cutiei lui nu se taie la cota din lista: scrie de ce, pe foaia de debitare si in lista pentru furnizor', () => {
    /* opt fronturi de vreo 90 mm: prea joase pentru orice cutie */
    const r = ownProject([lowFronts()], { runners: { ball: 'BALL_45' }, construction: { drawers: { box: 'BALL' } } }), blocked = r.model.issues.filter((i) => i.code === 'DRAWER_BLOCKED');
    expect([blocked.length > 0, blocked.every((i) => i.severity === 'ERROR' && !!i.partId)]).toEqual([true, true]);
    const said = (id: string): string => `Nu se taie la cota din listă: când iese sertarul, placa se lovește de „${blocked.find((i) => i.partId === id)!.params!.b}”`;
    const notes = cutSizeNotes(r.model), ids = new Set(blocked.map((i) => i.partId!)), csv = cutFile('supplier-csv', r.model, r);
    for (const id of ids) expect(notes.get(id)?.join(' '), id).toContain(said(id));
    /* celelalte piese raman la cota lor */
    expect([...notes.keys()].filter((id) => !ids.has(id))).toEqual([]);
    expect(csv).toContain('Nu se taie la cota din listă: când iese sertarul');
    /* la fierastrau: codurile lor, apoi mesajul erorii la „De verificat” */
    const saw = plain(productionSheetsHtml(r, INFO, ['SAW']));
    expect([saw.match(/Nu tăiați încă ([^:]+):/)![1].split(', ').sort(), blocked.every((i) => saw.includes(i.message))]).toEqual([[...ids].sort(), true]);
    expect([...cutSizeNotes(ownBody('chest').model).values()].join(' ')).not.toContain('când iese sertarul');
  });
});

describe('cutia care nu se taie la cota din lista', () => {
  const notesOf = (r: ProductionResult): Map<string, string> => new Map(r.model.parts.filter((p) => p.kind.startsWith('BOX_')).map((p) => [p.id, (cutSizeNotes(r.model).get(p.id) ?? []).join(' | ')]));
  it('mai lunga decat corpul: aceleasi cuvinte la fiecare placa, cu cotele ei, fara locuri goale', () => {
    const r = ownProject([corp('dor_comoda', { latime: 700, inaltime: 750, adancime: 260, sertare: 3 })], ANSWERS, 'dormitor'), deep = r.model.issues.filter((i) => i.code === 'DRAWER_BLOCKED' && i.params?.reason === 'DEEP');
    expect(deep.length).toBeGreaterThan(0);
    for (const i of deep) expect(notesOf(r).get(i.partId!)).toBe(`Nu se taie la cota din listă: cutia de ${i.params!.box} mm nu încape în corpul de 260 mm; alegeți întâi o glisieră mai scurtă`);
    for (const x of [r, ownProject([corp('dor_comoda', { latime: 700, inaltime: 750, adancime: 250, sertare: 3 })], SIDE_BOX, 'dormitor')]) expect(cutFile('supplier-csv', x.model, x)).not.toContain('…');
  });
  it('facuta pentru alta glisiera decat cea din reguli: se spune la fiecare placa a ei; cu glisiera ei, nimic', () => {
    const other = ownProject([chest(700)], { ...ANSWERS, runners: { ball: 'TANDEM_560H' } }, 'dormitor'), note = 'Nu se taie la cota din listă: cutia e făcută pentru Matrix UM, iar glisiera din regulile firmei cere alta; hotărâți întâi glisiera';
    expect(other.model.issues.map((i) => i.code)).toContain('RUNNER_OTHER_BOX');
    expect([...new Set(notesOf(other).values())]).toEqual([note]);
    expect(notesOf(other).size).toBeGreaterThan(4);
    expect(plain(productionSheetsHtml(other, INFO, ['SAW']))).toContain(`: ${note}.`);
    expect([...new Set(notesOf(ownProject([chest(700)], ANSWERS, 'dormitor')).values())]).toEqual(['']);
  });
});

describe('piesa fara rand in foaia cu 14 coloane', () => {
  /* usa glisanta cu eroare; fundul si spatele sertarului metalic, la alta cota; sertarul blocat; o placa buna cu doua gauri care se ating */
  const sliding = () => ownProject([corp('dor_dulap_glisant', { latime: 2000, inaltime: 2400, adancime: 620, usi: 2, polite: 4, bara: true })], ANSWERS);
  const metal = () => ownProject([corp('dor_comoda', { latime: 700, inaltime: 750, adancime: 530, sertare: 3, optiuni: { tipSertar: 'tandembox' } })], ANSWERS, 'dormitor');
  const drawer = () => ownProject([lowFronts()], { ...ANSWERS, runners: { ball: 'BALL_45' }, construction: { drawers: { box: 'BALL' } } });
  const holes = (): ProductionResult => {
    const r = ownBody('base'), p = partOf(r, 'C1-01');
    return { ...r, model: { ...r.model, issues: [...r.model.issues, { code: 'HOLES_COLLIDE', severity: 'ERROR', partId: p.id, cabinetId: p.cabinetId, cabinetNo: p.cabinetNo, message: 'Două găuri se ating.' }] } };
  };
  /* cutia mai ingusta decat cere glisiera: piese cu gauri, taiate la alta cota */
  const narrow = () => ownProject([chest(700)], { ...ANSWERS, construction: { drawers: { playMm: 20 } } }, 'dormitor');
  it('e spusa pe fiecare hartie: planul, corpul, eticheta obisnuita si lista pentru furnizor', () => {
    const met = new Set<string>();
    for (const r of [sliding(), metal(), drawer(), holes(), narrow()]) {
      const missing = new Map(sheet14(r.model, { ...r.rules, lists: r.rules.lists! }).notes.flatMap((n) => (n.code === 'STOPPED' || n.code === 'OTHER_SIZE' ? n.parts.map((id) => [id, n.code] as const) : [])));
      expect(missing.size).toBeGreaterThan(0);
      const drilling = plain(productionSheetsHtml(r, INFO, ['DRILLING'])), [, drawn = ''] = drilling.split('Desenele de găurire');
      const saw = plain(productionSheetsHtml(r, INFO, ['SAW'])), cabinets = productionSheetsHtml(r, INFO, ['CABINETS']), labels = labelsOf(r), csv = cutFile('supplier-csv', r.model, r).split('\r\n').map((line) => line.split(';'));
      for (const p of r.model.parts) {
        const code = missing.get(p.id), row = plain(cabinets.slice(cabinets.indexOf(`<td class="b nw">${p.id}`)).split('</tr>')[0]), label = labels.get(p.id)!;
        met.add(code ?? 'buna');
        /* la corp: semnul langa cod si, in loc de cota de taiat, ce e cu ea */
        expect([p.id, row.startsWith(`${p.id} !`), row.includes(' nu încă ¦'), row.includes(' nu ca în plan ¦')]).toEqual([p.id, !!code, code === 'STOPPED', code === 'OTHER_SIZE']);
        expect([p.id, label.includes(`<div class="code">${p.id} !`), label.includes('>NU TĂIAȚI<'), label.includes('>NU SE TAIE<')]).toEqual([p.id, !!code, code === 'STOPPED', code === 'OTHER_SIZE']);
        /* fara rand in foaie = fara program si fara desen de gaurire, iar foaia de gaurire spune de ce */
        if (p.ops.length) {
          const told = new RegExp(`${code === 'STOPPED' ? 'Fără desen, au erori:' : 'Fără desen, se taie la altă cotă decât în plan:'}[^.]*\\b${p.id}\\b`).test(drawn);
          expect([p.id, / –[ ¦]*$/.test(row), told, !!p.program && row.includes(p.program)]).toEqual([p.id, !!code, !!code, !code && !!p.program]);
        }
        if (!code) continue;
        expect(saw, p.id).toMatch(new RegExp(`${code === 'STOPPED' ? 'Nu tăiați încă [^:]*' : '(?:^|\\n)[^:¦]*'}\\b${p.id}\\b[^:]*:`));
        expect(csv.find((c) => c[15]?.includes(p.id))!.at(-1), p.id).toMatch(/Nu se taie|Se taie la|Verificați întâi|Lățimea finită e de cel mult/);
      }
    }
    expect([...met].sort()).toEqual(['OTHER_SIZE', 'STOPPED', 'buna']);
  });
  it('fara regulile firmei, etichetele, tabelul corpului si lista raman cele dinainte', () => {
    const r = project([corp('dor_dulap_glisant', { latime: 2000, inaltime: 2400, adancime: 620, usi: 2, polite: 4, bara: true })]), p = r.model.parts.find((x) => x.kind === 'DIVIDER')!;
    const broken = { ...r, model: { ...r.model, issues: [...r.model.issues, { code: 'HOLES_COLLIDE', severity: 'ERROR' as const, partId: p.id, cabinetId: p.cabinetId, cabinetNo: p.cabinetNo, message: 'Două găuri se ating.' }] } };
    expect(productionLabelsHtml(broken, INFO)).not.toMatch(/NU TĂIAȚI|NU SE TAIE| !</);
    expect(plain(productionSheetsHtml(broken, INFO, ['CABINETS']))).not.toMatch(/nu încă|nu ca în plan| !/);
    expect(cutFile('supplier-csv', broken.model, broken)).not.toContain('are o eroare de corectat');
  });
});

describe('regulile spun ce se gaureste, pe locuri', () => {
  it.each([['eurosuruburi', 'EURO', 'CONFIRMAT_FACE'], ['excentrice', 'CAM', 'CAM_BOLT_FACE']] as const)('despartitorul se spune separat doar cand gaurile lui din traverse nu sunt la locul celor din laterale: %s', (_, screw, purpose) => {
    const r = ownProject([corp('buc_baza', { latime: 1200, inaltime: 750, adancime: 530, usi: 2, polite: 1 })], { ...ANSWERS, construction: { joints: { screw } } });
    const row = (x: ProductionResult) => rulesOf(x).get('Locul îmbinărilor')!, rail = (x: ProductionResult, key: string) => x.model.parts.find((p) => p.codeKey === key)!;
    const through = (o: ProductionPart['ops'][number]) => o.kind === 'HOLE' && o.purpose === purpose, places = (x: ProductionResult, key: string) => rail(x, key).ops.flatMap((o) => (o.kind === 'HOLE' && through(o) ? [o.q] : []));
    const start = 'prima la 50 mm de față, ultima la 50 mm de spate, cel mult 450 mm între ele; pe traversă, ', all = [...places(r, 'RAIL_FRONT'), ...places(r, 'RAIL_BACK')];
    expect(all.length).toBeGreaterThanOrEqual(2);
    if (all.every((q) => q === 20 || q === 60)) expect(row(r)).toBe(`${start}la 20 mm de fiecare muchie a ei`); else expect(row(r)).toContain('în despărțitor');
    /* o singura gaura in fiecare traversa, in alt loc decat la laterale */
    const at: Record<string, number> = { RAIL_FRONT: 50, RAIL_BACK: 30 };
    const moved: ProductionResult = { ...r, model: { ...r.model, parts: r.model.parts.map((p) => { const q = at[p.codeKey ?? '']; let kept = 0; return q === undefined ? p : { ...p, ops: p.ops.flatMap((o) => (!through(o) ? [o] : kept++ ? [] : [{ ...o, q } as typeof o])) }; }) } };
    expect([places(moved, 'RAIL_FRONT'), places(moved, 'RAIL_BACK')]).toEqual([[50], [30]]);
    expect(row(moved)).toBe(`${start}în laterale la 20 mm de fiecare muchie a ei, iar în despărțitor la 50 mm de muchia din față a traversei din față și la 30 mm de muchia din față a celei din spate`);
    /* desenul traversei masoara de la aceeasi muchie */
    for (const [key, q] of Object.entries(at)) expect(workPlaces(workSteps(rail(moved, key), moved.model, moved.rules).find((s) => s.purpose === purpose)!).join(' ')).toContain(`la ${q} mm de muchia din FAȚĂ`);
  });
  it('diblurile: carcasa fara, cutia sertarului cu, cate sunt gaurite in ea', () => {
    const r = ownBody('chest'), dowels = r.model.cabinets[0].hardware.filter((h) => h.kind === 'DOWEL');
    expect([dowels.length, dowels.every((h) => h.drawer !== undefined)]).toEqual([12, true]);
    expect(rulesOf(r).get('Dibluri')).toBe('carcasa: fără; cutia sertarului: Ø8, câte 4 la o cutie, fără adeziv');
    expect(rulesOf(ownBody('base')).get('Dibluri')).toBe('fără, deci fără adeziv');
    /* cutia tinuta doar de dibluri are nevoie de adeziv, ca in pasii ei */
    expect(rulesOf(ownProject([chest(700)], { ...ANSWERS, joinery: { ...ANSWERS.joinery, boxJoint: 'DOWEL' } }, 'dormitor')).get('Dibluri')).toMatch(/^carcasa: fără; cutia sertarului: Ø8, .*cu adeziv, fiindcă doar ele țin cutia$/);
  });
});

describe('hartia intreaga', () => {
  it('cu regulile firmei nu ramane niciun cuvant vechi si nicio cota lipsa, la niciun corp de proba', () => {
    for (const name of ['start', 'base', 'seen', 'panel', 'wall', 'chest', 'zones', 'column', 'fridge', 'wardrobe', 'onePass', 'all', 'startChest', 'startColumn'] as OwnBody[]) {
      const text = plain(productionSheetsHtml(ownBody(name), INFO));
      expect([name, /confirmat(?!e de)/i.exec(text)?.[0], /undefined|NaN|\bnull\b|\{\w+\}|\[object/.exec(text)?.[0]]).toEqual([name, undefined, undefined]);
    }
  });
  it('nici avertizarile motorului nu mai spun „confirmat”, la niciun tip de corp', () => {
    for (const type of Object.keys(CABINET_TYPES)) {
      const text = plain(productionSheetsHtml(ownProject([corp(type)]), INFO, ['SUMMARY']));
      expect([type, /confirmat(?!e de)/i.exec(text)?.[0], /undefined|NaN|\bnull\b|\{\w+\}|\[object/.exec(text)?.[0]]).toEqual([type, undefined, undefined]);
    }
    for (const section of ['SUMMARY', 'CABINETS'] as const) expect(plain(productionSheetsHtml(ownProject([corp('bir_birou')]), INFO, [section]))).toContain('Euroșurubul dintre „Laterală (picior)” și „Blat birou” nu se poate pune');
    expect(plain(productionSheetsHtml(project([corp('buc_baza')], { joinery: { system: 'CONFIRMAT' } }), INFO, ['SUMMARY']))).not.toContain('Euroșurub');
  });
  it('ce nu incape in masinile firmei scrie langa masina ei, inainte de prima piesa; „de mana” numai la piesa care chiar nu are fisier', () => {
    const narrow = (machine: AnyRec): ProductionResult => ownProject([corp('buc_baza', { latime: 131, inaltime: 750, adancime: 530, usi: 1, polite: 0 }), base()], { ...ANSWERS, machine });
    const all = { minLengthMm: 150, minWidthMm: 60, bandLengthMm: 100, bandWidthMm: 60 }, limits = '(de la 150 × 60 la 2800 × 1200 mm, grosime cel mult 40 mm)';
    for (const [name, machine] of [['nimic spus', {}], ['limitele spuse', all], ['doar latimea spusa', { minWidthMm: 60 }], ['doar lungimea spusa', { minLengthMm: 150 }]] as const) {
      const r = narrow(machine), text = plain(productionSheetsHtml(r, INFO, ['DRILLING'])), labels = labelsOf(r), stopped = name === 'limitele spuse' || name === 'doar lungimea spusa';
      const hand = `C1-04, C1-05: nu încap în mașina de găurit ${limits}: se găuresc de mână.`, check = `C1-04, C1-05: în afara limitelor puse de noi pentru mașina de găurit ${limits}: au program; verificați dacă mașina dumneavoastră le ia.`;
      expect([name, text.includes(hand), text.includes(check)]).toEqual([name, stopped, !stopped]);
      /* eticheta hotaraste la fel: ori text, ori cod de bare */
      for (const id of ['C1-04', 'C1-05']) expect([name, id, labels.get(id)!.includes('class="bar"'), plain(labels.get(id)!).includes('se găurește de mână')]).toEqual([name, id, !stopped, stopped]);
    }
    expect(plain(productionSheetsHtml(ownProject([base()], { ...ANSWERS, machine: all }), INFO, ['DRILLING']))).not.toMatch(/de mână: |puse de noi|se găuresc de mână/);
    /* o singura piesa */
    expect(plain(productionSheetsHtml(ownProject([base()], { ...ANSWERS, machine: { maxWidthMm: 590 } }), INFO, ['DRILLING']))).toMatch(/\nC1-0\d: nu încape în mașina de găurit \(de la 150 × 60 la 2800 × 590 mm, grosime cel mult 40 mm\): se găurește de mână\./);
  });
  it('la circular si la cantuitoare la fel: limita firmei e o regula, cea pusa de noi cere o verificare; si in lista pentru furnizor', () => {
    const r = ownProject([corp('buc_baza', { latime: 131, inaltime: 750, adancime: 530, usi: 1, polite: 0 })], ANSWERS), m = r.rules.machine!;
    const saw = (machine: AnyRec): string => plain(productionSheetsHtml({ ...r, rules: { ...r.rules, machine: { ...m, ...machine } } }, INFO, ['SAW']));
    const ours = saw({ cutWidthMm: 90, assumed: ['cutWidthMm', 'bandLengthMm'] }), said = saw({ cutWidthMm: 90, assumed: [] });
    expect(ours).toContain('C1-04, C1-05: sub limita pusă de noi pentru circular (70 × 90 mm): verificați dacă al dumneavoastră le taie direct la cotă.');
    expect(ours).toContain('C1-04, C1-05: sub limita pusă de noi pentru mașina de cant (100 × 60 mm): dacă a dumneavoastră nu le ia, hotărâți cum le cantuiți înainte să le tăiați.');
    expect(said).toContain('C1-04, C1-05: sub cota cea mai mică a circularului (70 × 90 mm): nu se taie direct la cotă.');
    expect(said).toContain('C1-04, C1-05: sub cota cea mai mică a mașinii de cant (100 × 60 mm): hotărâți cum le cantuiți înainte să le tăiați.');
    expect([/puse? de noi pentru (?:circular|mașina de cant) \(/.test(said), /cota cea mai mică a/.test(ours)]).toEqual([false, false]);
    const remarks = (x: ProductionResult): string[] => cutFile('supplier-csv', x.model, x).trimEnd().split('\r\n').map((l) => l.split(';')).filter((c) => c[2].startsWith('Traversă')).map((c) => c.at(-1)!);
    const answered = ownProject([corp('buc_baza', { latime: 131, inaltime: 750, adancime: 530, usi: 1, polite: 0 })], { ...ANSWERS, machine: { bandLengthMm: 100 } });
    expect(new Set(remarks(r))).toEqual(new Set(['Dacă mașina de cant nu ia piesa: cantul se pune pe o bucată mai mare, care se taie apoi la cotă']));
    expect(new Set(remarks(answered))).toEqual(new Set(['Se cantuiește pe o bucată mai mare, apoi se taie la cotă']));
  });
  it('piesa a carei latura e deja in nume nu o mai spune o data', () => {
    const r = ownBody('seen'), html = plain(productionLabelsHtml(r, INFO));
    expect(html).toContain('Retur plintă stânga\n');
    expect(html).not.toContain('Retur plintă stânga · stânga');
    expect(html).toContain('Laterală · stânga');
  });
  it('glisierele ascunse: ce se monteaza, codul dupa lungime si articolul din pret', () => {
    const r = ownBody('narrow'), page = plain(productionSheetsHtml(r, INFO, ['CABINETS']));
    expect(page).toContain('Glisiere ascunse, 500 mm, 433.03.755');
    expect(page).toMatch(/Glisiere ascunse, 500 mm, 433\.03\.755.*¦ 3 perechi ¦/);
    const priced = { ...r, model: { ...r.model, cabinets: r.model.cabinets.map((c) => ({ ...c, runnerArticle: 'Glisieră bile 500' })) } } as ProductionResult;
    expect(plain(productionSheetsHtml(priced, INFO, ['CABINETS']))).toContain('în preț: Glisieră bile 500');
    const template = plain(productionSheetsHtml(ownBody('startChest'), INFO, ['CABINETS']));
    expect(template).toMatch(/Glisiere ascunse, 500 mm(cod lipsă: [^¦]+)?(în preț: [^¦]+)?\s*¦ 3 perechi ¦ găurile glisierei: după șablonul ei/);
    /* fara regulile firmei: glisiera dinainte, pe bucati */
    expect(plain(productionSheetsHtml(project([chest() as never]), INFO, ['CABINETS']))).toMatch(/Glisieră \d+ mm ¦ 6 buc\./);
  });
});
