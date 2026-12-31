/* Montajul pas cu pas la corpul facut dupa regulile firmei (docs/23 §11): lateralele stau pe fund, laterala vizibila se prinde din
   interior, politele fixe vin odata cu a doua laterala, plinta sta in clipsuri. Fara regulile firmei pasii raman cei dinainte. */
import { describe, expect, it } from 'vitest';
import { CABINET_TYPES } from '../src/index';
import { productionSheetsHtml } from '../src/production/export/documents';
import {
  ASSEMBLY_NOTE_ORDER, ASSEMBLY_NOTES, ASSEMBLY_NOTES_MAX, ASSEMBLY_STEP_KINDS, ASSEMBLY_TITLES, assemblySteps, backStopsAtShelf, fixedToWall, type AssemblyNote, type AssemblyStep, type AssemblyStepKind,
} from '../src/production/steps';
import { HARDWARE_KINDS, type ProductionResult } from '../src/production/types';
import { ANSWERS, base, chest, ownBody, partOf, SEEN, wall, wardrobe } from './own-bodies';
import { ownProject } from './own-construction';
import { pageText } from './page-text';
import { corp, project } from './production-fixtures';

const stepsOf = (r: ProductionResult, i = 0): AssemblyStep[] => assemblySteps(r.model, r.model.cabinets[i].id, r.rules, r.construction);
const of = (r: ProductionResult, kind: AssemblyStepKind): AssemblyStep => { const s = stepsOf(r).find((x) => x.kind === kind); if (!s) throw new Error(`lipseste pasul ${kind}`); return s; };
const ids = (s: AssemblyStep): string[] => s.boards.map((b) => b.partId.split('-')[1]);
const fittings = (s: AssemblyStep) => Object.fromEntries(s.hardware.map((h) => [h.kind, h.count]));
const joins = (s: AssemblyStep): string[] => (s.joins ?? []).map((j) => `${j.count} ${j.kind} ${j.from.split('-')[1]}>${j.into.split('-')[1]}`);
/* notele vechi care ar minti la corpul firmei */
const OLD_ONLY: AssemblyNote[] = ['SCREWS_FLUSH', 'COUNTERSINK', 'PLINTH_AFTER_FEET', 'END_PANELS_LAST', 'DOWELS_GLUE'];

const INFO = { projectNumber: 'OF-2026-0001', versionNo: 1, day: '2026-12-25', companyName: 'Firma de probă' };
const paper = (r: ProductionResult): string =>
  pageText(productionSheetsHtml(r, INFO, ['CABINETS']).split('<section').filter((s) => s.includes('Montajul pas cu pas</h2>')).join(''), (tag) => (/^<\/(?:h\d|p|div)>$/.test(tag) ? '\n' : ''), { drawings: false }).replace(/&nbsp;/g, ' ');

describe('corpul 600 × 530 × 750, cu lateralele pe fund', () => {
  it('fundul se prinde de jos in sus, traversele intre laterale; 12 eurosuruburi, niciun diblu, deci nimic despre adeziv', () => {
    const r = ownBody('base'), frame = of(r, 'FRAME'), close = of(r, 'CLOSE');
    expect([partOf(r, 'C1-01').length, partOf(r, 'C1-03').length, partOf(r, 'C1-04').length]).toEqual([732, 600, 564]);
    expect(ids(frame)).toEqual(['01', '03', '04', '05']);
    expect(joins(frame)).toEqual(['2 CONFIRMAT 01>04', '2 CONFIRMAT 01>05', '2 CONFIRMAT 03>01']);
    expect(frame.notes).toEqual(['SIDES_ON_BOTTOM', 'PLATES_FLUSH', 'EURO_FLUSH']);
    expect(ids(close)).toEqual(['02']);
    expect(joins(close)).toEqual(['2 CONFIRMAT 02>04', '2 CONFIRMAT 02>05', '2 CONFIRMAT 03>02']);
    expect([fittings(frame), fittings(close)]).toEqual([{ CONFIRMAT: 6 }, { CONFIRMAT: 6 }]);
    expect(stepsOf(r).flatMap((s) => s.notes).filter((n) => n.includes('DOWEL'))).toEqual([]);
  });
  it('spatele din 100 in 100, picioarele la 120, plinta in clipsuri la 70 in spatele fundului; fara prindere de perete la 870', () => {
    const r = ownBody('base');
    expect([of(r, 'BACK').notes, of(r, 'BACK').params]).toEqual([['CHECK_DIAGONALS', 'BACK_CORNERS_FIRST', 'BACK_SCREW_STEP'], { BACK_SCREW_STEP: { mm: 100 } }]);
    expect([of(r, 'FEET').notes, of(r, 'FEET').params]).toEqual([['FEET_HEIGHT', 'PLINTH_CLIPS'], { FEET_HEIGHT: { mm: 120 }, PLINTH_CLIPS: { mm: 70 } }]);
  });
  it.each([['FRONT', 'placă în decorul ușilor'], ['BODY', 'placă în decorul corpului'], ['PVC', 'profil la metru']] as const)('plinta, dupa raspunsul firmei: %s', (from, answer) => {
    const own = (cabinet: ReturnType<typeof base>, room?: string) => ownProject([cabinet], { ...ANSWERS, construction: { plinth: { kitchen: from, other: from } } }, room), row = (r: ProductionResult): string => /<td class="nw b">Plinta<\/td><td>([^<]*)/.exec(productionSheetsHtml(r, INFO, ['SUMMARY']))![1];
    const plain = own(base()), free = own(base({ optiuni: { lateralaVazutaDr: true } })), corner = own(corp('buc_colt')), low = own({ ...wardrobe(), optiuni: { ...wardrobe().optiuni, soclu: 'plinta' } }, 'dormitor');
    expect([row(plain).startsWith(`${answer}; `), row(plain).includes('cu 2 mm mai joasă decât piciorul'), row(plain).includes('în spatele feței fundului cu 70 mm la bucătărie și cu 5 mm în rest')]).toEqual([true, from !== 'PVC', true]);
    expect([plain, free, corner, low].map((r) => of(r, 'FEET').title)).toEqual(['FEET', 'FEET', 'FEET', 'FEET']);
    if (from !== 'PVC') {
      expect([of(free, 'FEET').notes, of(free, 'FEET').params]).toEqual([['FEET_HEIGHT', 'PLINTH_CLIPS', 'PLINTH_RETURN'], { FEET_HEIGHT: { mm: 120 }, PLINTH_CLIPS: { mm: 70 } }]);
      expect(paper(free)).not.toContain('profil');
      return;
    }
    /* profilul nu e o placa: lungimile lui sunt in pas, cu retragerea; metrii din pret raman aceiasi */
    expect([plain, free, corner, low].map((r) => r.model.parts.some((p) => p.kind === 'PLINTH'))).toEqual([false, false, false, false]);
    expect([of(plain, 'FEET').notes, of(plain, 'FEET').params]).toEqual([['FEET_HEIGHT', 'PLINTH_PROFILE'], { FEET_HEIGHT: { mm: 120 }, PLINTH_PROFILE: { mm: 70, front: 600 } }]);
    expect([of(free, 'FEET').notes, of(free, 'FEET').params]).toEqual([['FEET_HEIGHT', 'PLINTH_PROFILE', 'PLINTH_PROFILE_END'], { FEET_HEIGHT: { mm: 120 }, PLINTH_PROFILE: { mm: 70, front: 600 }, PLINTH_PROFILE_END: { mm: 482 } }]);
    expect(of(corner, 'FEET').params?.PLINTH_PROFILE).toEqual({ mm: 70, front: 410, arm: 428 });
    expect(of(low, 'FEET').params?.PLINTH_PROFILE).toEqual({ mm: 5, front: 600 });
    expect(paper(free)).toContain('Plinta e profil la metru, 600 mm la corpul acesta: după ce corpul stă drept, se prinde cu clipsuri de picioarele din față, la 70 mm în spatele feței fundului.');
    expect(paper(free)).toContain('La fiecare capăt liber, o bucată de 482 mm din același profil merge din spatele celei din față până la perete.');
    expect(paper(corner)).toContain('Plinta e profil la metru, 410 + 428 mm la corpul acesta:');
  });
  it('plinta: cand bucataria si restul camerelor au raspunsuri diferite, se spun amandoua; corpul fara plinta nu are randul', () => {
    const row = (cabinet: ReturnType<typeof base>): string | undefined => /<td class="nw b">Plinta<\/td><td>([^<]*)/.exec(productionSheetsHtml(ownProject([cabinet], { ...ANSWERS, construction: { plinth: { kitchen: 'BODY', other: 'PVC' } } }), INFO, ['SUMMARY']))?.[1];
    expect(row(base())).toMatch(/^la bucătărie placă în decorul corpului, în rest profil la metru; placa e cu 2 mm mai joasă decât piciorul; /);
    expect(row(wall())).toBeUndefined();
  });
  it('la corpul de colt retragerea plintei se masoara pe primul brat: 70, ca la celelalte', () => {
    expect(of(ownProject([corp('buc_colt')]), 'FEET').params?.PLINTH_CLIPS).toEqual({ mm: 70 });
  });
  it('acelasi lucru pe hartie, in cuvinte; „confirmat” nu mai apare', () => {
    const text = paper(ownBody('base'));
    for (const line of [
      'câte 2 euroșuruburi 7 × 50 prin 01 în 04 și în 05; 2 euroșuruburi 7 × 50 prin 03 în 01', 'Lateralele stau pe fund: euroșuruburile lui se dau de jos în sus, iar capul rămâne sub corp.',
      'Euroșuruburile: turație mică, opriți când capul e la nivel.', 'Puneți șuruburile spatelui (de exemplu 2,5 × 25) din 100 în 100 mm, cam 28 de bucăți de jur împrejur.', 'Reglați toate picioarele la 120 mm.',
      'După ce corpul stă drept, plinta se prinde cu clipsuri de picioarele din față, la 70 mm în spatele feței fundului.',
    ]) expect(text).toContain(line);
    expect(text).not.toMatch(/confirmat|adeziv|undefined|NaN|\{\w+\}/i);
  });
  it('merge si fara niciun raspuns al firmei: aceiasi pasi, iar ce nu e in program se spune', () => {
    const r = ownBody('start');
    expect([joins(of(r, 'FRAME')), of(r, 'FEET').notes]).toEqual([joins(of(ownBody('base'), 'FRAME')), ['FEET_HEIGHT', 'PLINTH_CLIPS', 'TEMPLATE']]);
  });
});

describe('laterala vizibila', () => {
  it('e chiar laterala: se prinde din interior, iar plinta se intoarce pe langa ea', () => {
    const r = ownBody('seen'), frame = of(r, 'FRAME'), close = of(r, 'CLOSE');
    expect(joins(frame)).toEqual(['2 CONFIRMAT 03>01', '2 SEEN_JOINT 01>04', '2 SEEN_JOINT 01>05']);
    expect(of(r, 'PREPARE').notes).toContain('SIDES_DIFFER');
    expect(close.notes).toEqual(['SEEN_FROM_INSIDE']);
    expect(of(r, 'FEET').notes).toEqual(['FEET_HEIGHT', 'PLINTH_CLIPS', 'PLINTH_RETURN']);
    expect(paper(r)).toContain('câte 2 prinderi cu carcasă Ø25 prind 04 și 05 de 01');
    expect(paper(r)).toContain('pe fața vizibilă nu rămâne niciun șurub.');
  });
  it('e un panou pus peste laterala: vine la urma, cu holsuruburile date dinauntru', () => {
    const r = ownBody('panel'), finish = of(r, 'FINISH');
    expect(of(r, 'PREPARE').notes).toEqual(['MIRRORED_SIDES']);
    expect(finish.notes).toContain('PANELS_FROM_INSIDE');
    expect(finish.boards.map((b) => partOf(r, b.partId).kind)).toEqual(['END_PANEL']);
    expect(paper(r)).toContain('Panoul de capăt se pune la urmă și se prinde din interiorul corpului, cu holșuruburi 4 × 30.');
  });
  it('la corpul suspendat acopera fundul: doar cealalta sta pe el', () => {
    const r = ownBody('wall'), [left, right] = [partOf(r, 'C1-01'), partOf(r, 'C1-02')];
    expect(left.length - right.length).toBe(18);
    expect(joins(of(r, 'FRAME'))).toEqual(['2 SEEN_JOINT 01>03', '2 SEEN_JOINT 01>04']);
    expect(joins(of(r, 'CLOSE'))).toEqual(['2 CONFIRMAT 02>04', '2 CONFIRMAT 03>02']);
    expect(of(r, 'CLOSE').notes).toEqual(['SCREWS_FROM_BELOW', 'EURO_FLUSH', 'SEEN_FROM_INSIDE']);
    expect(of(r, 'BACK').notes).toContain('HANG_ON_WALL');
  });
});

describe('politele fixe', () => {
  it('cu Rafix vin odata cu a doua laterala: bolturile intai, polita de sus pe ele', () => {
    const r = ownBody('zones'), close = of(r, 'CLOSE');
    expect(ids(of(r, 'FRAME'))).toEqual(['01', '03', '04', '10']);
    expect(ids(close)).toEqual(['02', '05', '07']);
    expect(joins(close)).toEqual(['2 CONFIRMAT 02>04', '2 CONFIRMAT 03>02', '2 RAFIX 01>05', '2 RAFIX 02>07', '2 RAFIX 10>05', '2 RAFIX 10>07']);
    expect(close.notes).toContain('RAFIX_DROP_IN');
    expect(paper(r)).toContain('polița fixă se lasă de sus pe ele și se strânge de dedesubt.');
  });
  it('prinse ca restul carcasei raman la primul pas, nu la „Puneți polițele”', () => {
    const r = ownBody('startColumn'), frame = of(r, 'FRAME');
    expect(frame.boards.filter((b) => partOf(r, b.partId).kind === 'FIXED_SHELF')).toHaveLength(3);
    expect(fittings(frame)).toEqual({ CONFIRMAT: 15 });
    expect(of(r, 'INSIDE').boards.every((b) => partOf(r, b.partId).kind === 'SHELF')).toBe(true);
  });
  it('dulapul de 2320: polita fixa la carcasa, celelalte pe suporti, odata cu bara', () => {
    const r = ownBody('wardrobe');
    expect(of(r, 'CLOSE').boards.map((b) => partOf(r, b.partId).kind).sort()).toEqual(['FIXED_SHELF', 'SIDE']);
    expect(fittings(of(r, 'CLOSE')).RAFIX).toBe(6);
    expect([of(r, 'INSIDE').title, of(r, 'INSIDE').boards.length]).toEqual(['INSIDE_BOTH', 3]);
    expect(of(r, 'BACK').notes).not.toContain('BACK_NICHE');
  });
});

describe('coloana cu aparat', () => {
  it('spatele e din doua bucati, prinse pe mijlocul politelor fixe; dreptul aparatului ramane liber', () => {
    const r = ownBody('column'), back = of(r, 'BACK');
    expect(back.boards.map((b) => partOf(r, b.partId).name)).toEqual(['Spate PFL jos', 'Spate PFL sus']);
    expect(back.notes).toEqual(['CHECK_DIAGONALS', 'BACK_CORNERS_FIRST', 'BACK_SCREW_STEP', 'BACK_NICHE']);
    expect(backStopsAtShelf(r.model.parts)).toBe(true);
    expect(paper(r)).toContain('În dreptul aparatului nu e spate: marginea spatelui se prinde acolo pe mijlocul poliței fixe.');
    /* marginea care nu mai cade pe polita nu mai e a unei coloane cu aparat */
    const moved = r.model.parts.map((p) => (p.kind === 'BACK_PANEL' ? { ...p, frames: p.frames.map((f) => ({ ...f, origin: [f.origin[0], f.origin[1] + 40, f.origin[2]] as [number, number, number] })) } : p));
    expect(backStopsAtShelf(moved)).toBe(false);
  });
  it('la fel la frigider; la celelalte corpuri nu se spune nimic', () => {
    expect(of(ownBody('fridge'), 'BACK').notes).toContain('BACK_NICHE');
    for (const name of ['base', 'seen', 'chest', 'zones'] as const) expect([name, of(ownBody(name), 'BACK').notes.includes('BACK_NICHE'), backStopsAtShelf(ownBody(name).model.parts)]).toEqual([name, false, false]);
  });
});

describe('sertarele', () => {
  it('cutia: excentricele intai, eurosuruburile de dedesubt, diblurile fara adeziv; glisiera se prinde si de ea', () => {
    const s = of(ownBody('chest'), 'DRAWERS');
    expect(s.notes).toEqual(['EURO_FLUSH', 'BOX_DOWELS_DRY', 'BOX_FROM_BELOW', 'RUNNER_BOX_HOLES']);
    expect(fittings(s)).toEqual({ CAM: 24, CAM_BOLT: 24, CONFIRMAT: 12, DOWEL: 12 });
    const text = paper(ownBody('chest'));
    expect(text).toContain('3 perechi de glisiere ascunse');
    expect(text).toContain('Diblurile cutiei se pun fără adeziv: o țin excentricele.');
    expect(text).not.toContain('Puneți adeziv');
  });
  it('fara raspuns la imbinarea cutiei: se spune ca nu e in program', () => {
    const s = of(ownBody('startChest'), 'DRAWERS');
    expect(s.notes).toEqual(['BOX_JOINT_BY_HAND', 'RUNNER_BOX_HOLES']);
  });
  it('frontul: doua bucse, cu locul lor scris si codul spus ca lipseste; la sertarul metalic nu', () => {
    const s = of(ownBody('chest'), 'DRAWER_FRONTS');
    expect(s.notes).toEqual(['EVEN_GAPS', 'FRONT_BUSHINGS']);
    expect(paper(ownBody('chest'))).toContain('Fiecare front se prinde de cutie cu 2 bucșe Ø20 × 11,5 (cod lipsă), de mână: Ø5 prin fața interioară a cutiei, la 60 mm de capetele ei și la mijlocul înălțimii, apoi bucșele în dosul frontului, în dreptul găurilor.');
    const metal = ownProject([corp('dor_comoda', { latime: 700, inaltime: 750, adancime: 530, sertare: 3, optiuni: { tipSertar: 'tandembox' } })], ANSWERS, 'dormitor');
    expect(of(metal, 'DRAWER_FRONTS').notes).not.toContain('FRONT_BUSHINGS');
  });
  it('sub cuptorul de sub blat cutia nu e in lista: pasul frontului spune intai ce e de facut', () => {
    const r = ownBody('ovenBase');
    expect([stepsOf(r).some((s) => s.kind === 'DRAWERS'), of(r, 'DRAWER_FRONTS').notes]).toEqual([false, ['OVEN_DRAWER_BOX', 'EVEN_GAPS', 'HEAT_DEFLECTOR']]);
    expect(paper(r)).toContain('Cutia sertarului de sub cuptor nu e în lista de debitare: faceți-o după fișa glisierei cerute furnizorului, apoi prindeți frontul de ea.');
    for (const name of ['chest', 'ovenDrawer'] as const) expect([name, stepsOf(ownBody(name)).some((s) => s.notes.includes('OVEN_DRAWER_BOX'))]).toEqual([name, false]);
  });
  it('comoda sub inaltimea de prindere se poate totusi rasturna', () => {
    expect(of(ownBody('chest'), 'FEET').notes).toEqual(['FEET_HEIGHT', 'DRAWERS_TIP']);
    expect(paper(ownBody('chest'))).toContain('Cu sertarele deschise, corpul se poate răsturna: prindeți-l de perete.');
  });
});

describe('corpul agatat, frigiderul si vecinii', () => {
  it('coltarele de suspendare vin inaintea spatelui, care se decupeaza in dreptul lor; o pereche, in cele doua colturi de sus', () => {
    const r = ownBody('wall'), c = r.model.cabinets[0], back = of(r, 'BACK'), hangers = c.hardware.filter((h) => h.kind === 'HANGER');
    expect(back.notes).toEqual(['HANGERS_FIRST', 'CHECK_DIAGONALS', 'BACK_CORNERS_FIRST', 'BACK_SCREW_STEP', 'HANG_ON_WALL']);
    expect([fittings(back).HANGER, hangers.every((h) => h.drilled === false), hangers.map((h) => h.dir).sort()]).toEqual([2, true, ['+X', '-X']]);
    /* pe fata din interior a lateralelor, sub placa de sus, langa spate */
    for (const h of hangers) expect([Math.abs(h.position[0]), h.position[1] < c.H + c.plinth - c.G, h.position[2] < 0]).toEqual([c.W / 2 - c.G, true, true]);
    expect(paper(r)).toContain('Întâi colțarele de suspendare, în cele două colțuri de sus din spate, după șablonul lor. Decupați spatele în dreptul lor, abia apoi prindeți-l.');
    for (const name of ['base', 'column', 'chest', 'wardrobe'] as const) expect([name, ownBody(name).model.cabinets[0].hardware.some((h) => h.kind === 'HANGER')]).toEqual([name, false]);
  });
  it('coloana frigiderului cere aer jos si sus; nisa cuptorului nu', () => {
    const at = (name: Parameters<typeof ownBody>[0]) => stepsOf(ownBody(name)).filter((s) => s.notes.includes('NICHE_AIR')).map((s) => s.kind);
    expect([at('fridge'), at('column'), at('ovenBase'), at('ovenDrawer'), at('base')]).toEqual([['FEET'], [], [], [], []]);
    expect(paper(ownBody('fridge'))).toContain('Frigiderul are nevoie de aer: lăsați deschideri de 200 cm² jos și 200 cm² sus, acolo unde le cere fișa lui.');
  });
  it('corpurile de bucatarie se leaga de vecini, la ultimul pas; dulapul si comoda nu', () => {
    for (const [name, wanted] of [['base', true], ['wall', true], ['fridge', true], ['chest', false], ['wardrobe', false]] as const) {
      const steps = stepsOf(ownBody(name));
      expect([name, steps.filter((s) => s.notes.includes('JOIN_NEIGHBOURS')).map((s) => s.kind)]).toEqual([name, wanted ? [steps[steps.length - 1].kind] : []]);
    }
    expect(paper(ownBody('base'))).toContain('La client, legați corpurile vecine între ele, prin laterale: șurub cu piuliță și holșuruburi 4 × 30.');
    /* corpul vazut din ambele parti nu are vecin; cel vazut dintr-o parte are, in cealalta */
    const told = (optiuni: Record<string, unknown>, section = ANSWERS) => stepsOf(ownProject([corp('buc_baza', { latime: 600, inaltime: 750, adancime: 530, usi: 1, polite: 1, optiuni })], section)).some((s) => s.notes.includes('JOIN_NEIGHBOURS'));
    const itself = { ...ANSWERS, construction: { panels: { seenSide: 'SIDE' } } } as typeof ANSWERS;
    expect([told({ lateralaVazutaSt: true }), told({ lateralaVazutaSt: true, lateralaVazutaDr: true })]).toEqual([true, false]);
    expect([told({ lateralaVazutaSt: true }, itself), told({ lateralaVazutaSt: true, lateralaVazutaDr: true }, itself)]).toEqual([true, false]);
    /* partea inchisa spre perete cu o umplere nu are vecin nici ea */
    expect([told({ umplereSt: 40 }), told({ umplereSt: 40, lateralaVazutaDr: true }), told({ umplereSt: 40, umplereDr: 40 })]).toEqual([true, false, false]);
    /* corpul de colt: capatul celui de-al doilea brat e partea lui din dreapta */
    const corner = (optiuni: Record<string, unknown>) => stepsOf(ownProject([corp('buc_colt', { optiuni })], ANSWERS)).some((s) => s.notes.includes('JOIN_NEIGHBOURS'));
    expect([corner({}), corner({ lateralaVazutaSt: true }), corner({ lateralaVazutaSt: true, lateralaVazutaDr: true })]).toEqual([true, true, false]);
  });
  it('panoul de capat al corpului cu sertare se prinde inaintea cutiilor: dupa ele nu se mai ajunge la laterala', () => {
    const r = ownProject([corp('dor_noptiera', { latime: 500, inaltime: 450, adancime: 400, sertare: 2, optiuni: { lateralaVazutaSt: true, lateralaVazutaDr: true } })], ANSWERS, 'dormitor');
    const kinds = stepsOf(r).map((s) => s.kind), panels = of(r, 'PANELS');
    expect([kinds.indexOf('PANELS') < kinds.indexOf('DRAWERS'), panels.title, panels.notes]).toEqual([true, 'PANELS', ['PANELS_BEFORE_DRAWERS']]);
    expect(panels.boards.map((b) => partOf(r, b.partId).kind)).toEqual(expect.arrayContaining(['END_PANEL']));
    expect(stepsOf(r).flatMap((s) => s.notes)).not.toContain('PANELS_FROM_INSIDE');
    expect(paper(r)).toMatch(/\d+\. Prindeți panourile de capăt/);
    /* fara sertare ramane la urma */
    expect(stepsOf(ownBody('panel')).map((s) => s.kind)).not.toContain('PANELS');
  });
  it('umplerea de la perete are de ce se prinde, scris in pas', () => {
    const r = ownProject([base({ optiuni: { umplereSt: 50 } })], ANSWERS);
    expect(of(r, 'FINISH').notes).toContain('FILLER_TRIM');
    expect(paper(r)).toContain('Se prinde pe o șipcă din placă, fixată pe laterala corpului; șipca nu e în listă.');
  });
});

describe('polita mobila si cuptorul', () => {
  const inside = (r: ProductionResult) => of(r, 'INSIDE').notes;
  it('polita se blocheaza la corpul suspendat, la coloana si la corpul fara spate; la celelalte nu se spune nimic', () => {
    expect([inside(ownBody('wall')), inside(ownBody('column'))]).toEqual([['PINS_LEVEL', 'SHELVES_LOCK'], ['PINS_LEVEL', 'SHELVES_LOCK']]);
    const open = ownProject([corp('buc_chiuveta', { latime: 800, inaltime: 750, adancime: 530, polite: 1 })], ANSWERS);
    expect([open.model.parts.some((p) => p.kind === 'BACK_PANEL'), inside(open).includes('SHELVES_LOCK')]).toEqual([false, true]);
    for (const name of ['base', 'zones', 'wardrobe', 'panel'] as const) expect([name, inside(ownBody(name)).includes('SHELVES_LOCK')]).toEqual([name, false]);
    expect(paper(ownBody('column'))).toContain('Blocați polițele pe suporții lor, ca să nu poată aluneca.');
  });
  it('deflectorul de caldura: la pasul fiecarui front de langa cuptor; frigiderul si corpul fara aparat nu il au', () => {
    const at = (r: ProductionResult) => stepsOf(r).filter((s) => s.notes.includes('HEAT_DEFLECTOR')).map((s) => s.kind);
    expect([at(ownBody('column')), at(ownBody('ovenBase')), at(ownBody('ovenDrawer')), at(ownBody('fridge')), at(ownBody('base')), at(ownBody('chest'))]).toEqual([['DOORS'], ['DRAWER_FRONTS'], ['DRAWER_FRONTS', 'DOORS'], [], [], []]);
    expect(paper(ownBody('ovenBase'))).toContain('Puneți și deflectorul de căldură, pe marginea dinspre cuptor: apără frontul de lângă el.');
  });
});

describe('ce se pune dupa cote, nu dupa sablon', () => {
  const at = (r: ProductionResult, note: AssemblyNote) => stepsOf(r).filter((s) => s.notes.includes(note)).map((s) => s.kind);
  it('bara si manerele au locul lor in milimetri; sablon cere doar feroneria care are unul', () => {
    expect([at(ownBody('rail'), 'BY_MEASURE'), at(ownBody('rail'), 'TEMPLATE')]).toEqual([['INSIDE', 'FINISH'], []]);
    expect([at(ownBody('base'), 'BY_MEASURE'), at(ownBody('base'), 'TEMPLATE')]).toEqual([['FINISH'], []]);
    /* glisiera fara cote si picioarele au chiar sablonul lor; manerul din acelasi corp, nu */
    expect([at(ownBody('startChest'), 'BY_MEASURE'), at(ownBody('startChest'), 'TEMPLATE')]).toEqual([['FINISH'], ['PREPARE', 'FEET']]);
    expect(paper(ownBody('rail'))).not.toContain('se pune după șablon');
  });
  it('fara regulile firmei ramane sfatul dinainte', () => {
    const r = project([corp('dor_dulap')]);
    expect([at(r, 'BY_MEASURE'), at(r, 'TEMPLATE')]).toEqual([[], ['FEET', 'INSIDE', 'FINISH']]);
  });
});

describe('prinderea de perete', () => {
  const at = (H: number, over = {}) => ({ suspended: false, H, plinth: 0, roomName: 'Camera', ...over });
  it('de la inaltimea din reguli in sus; null = firma nu prinde; fara reguli, ca pana acum, de la 1500', () => {
    expect([999, 1000].map((h) => fixedToWall(at(h), { wallFixFromMm: 1000 }, true))).toEqual([false, true]);
    expect([1499, 1500].map((h) => fixedToWall(at(h)))).toEqual([false, true]);
    expect([fixedToWall(at(2400), { wallFixFromMm: null }, true), fixedToWall(at(2400, { suspended: true }), { wallFixFromMm: 1000 }, true)]).toEqual([false, false]);
    /* se masoara de la podea: cu tot cu picioare */
    expect(fixedToWall(at(950, { plinth: 80 }), { wallFixFromMm: 1000 }, true)).toBe(true);
  });
  it('in camera copilului mereu, oricat de jos e corpul si orice ar spune inaltimea; doar la corpul firmei', () => {
    for (const roomName of ['Camera copilului', 'Dormitor copii', 'Cameră copil 2', 'camera bebelușului', 'Kids room', "Child's room", 'Nursery']) {
      expect([roomName, fixedToWall(at(500, { roomName }), { wallFixFromMm: null }, true), fixedToWall(at(500, { roomName }), { wallFixFromMm: 1000 })]).toEqual([roomName, true, false]);
    }
    for (const roomName of ['Dormitor', 'Bucătărie', 'Birou', 'Hol']) expect([roomName, fixedToWall(at(500, { roomName }), { wallFixFromMm: 1000 }, true)]).toEqual([roomName, false]);
    const r = ownProject([chest()], ANSWERS, 'dormitor');
    const child = { ...r, model: { ...r.model, cabinets: r.model.cabinets.map((c) => ({ ...c, roomName: 'Camera copilului' })) } };
    expect(of(child, 'FEET').notes).toEqual(['FEET_HEIGHT', 'FIX_TO_WALL']);
    expect(paper(child)).toContain('Prindeți corpul de perete, ca să nu se răstoarne.');
  });
});

describe('la orice corp', () => {
  it('cu regulile firmei, fiecare placa si fiecare piesa de feronerie e intr-un singur pas; cel mult cinci note, niciuna din cele vechi care ar minti', () => {
    for (const type of Object.keys(CABINET_TYPES)) for (const section of [{}, SEEN]) {
      const r = ownProject([corp(type)], section), label = `${type} ${section === SEEN ? 'cu raspunsuri' : 'de pornire'}`;
      for (const [i, c] of r.model.cabinets.entries()) {
        const steps = stepsOf(r, i), wanted = r.model.parts.filter((p) => p.cabinetId === c.id && c.partIds.includes(p.id)).flatMap((p) => p.frames.map((_, f) => `${p.id}|${f}`)).sort();
        expect(steps.flatMap((s) => s.boards.map((b) => `${b.partId}|${b.frame}`)).sort(), label).toEqual(wanted);
        if (wanted.length) expect(steps.flatMap((s) => s.hardwareItems).sort((a, b) => a - b), label).toEqual(c.hardware.map((_, k) => k));
        for (const s of steps) {
          expect([ASSEMBLY_STEP_KINDS.includes(s.kind), ASSEMBLY_TITLES.includes(s.title), s.notes.length <= ASSEMBLY_NOTES_MAX, new Set(s.notes).size], `${label} ${s.kind}`).toEqual([true, true, true, s.notes.length]);
          expect(s.notes.filter((n) => OLD_ONLY.includes(n)), `${label} ${s.kind}`).toEqual([]);
          /* o cota se scrie doar la nota ei, iar nota care are nevoie de cota o are */
          expect(Object.keys(s.params ?? {}).every((n) => s.notes.includes(n as AssemblyNote)), label).toBe(true);
          for (const n of ['FEET_HEIGHT', 'PLINTH_CLIPS', 'BACK_SCREW_STEP', 'FILLER_TRIM', 'EURO_COUNTERSINK'] as const) if (s.notes.includes(n)) expect(s.params?.[n]?.mm, `${label} ${n}`).toBeGreaterThan(0);
        }
      }
    }
  });
  it('fiecare conector numarat la imbinari e si in feroneria pasului', () => {
    for (const name of ['base', 'seen', 'wall', 'chest', 'zones', 'column', 'wardrobe'] as const) for (const s of stepsOf(ownBody(name))) {
      for (const kind of HARDWARE_KINDS) {
        const joined = (s.joins ?? []).filter((j) => j.kind === kind).reduce((n, j) => n + j.count, 0);
        if (joined) expect([name, s.kind, kind, joined]).toEqual([name, s.kind, kind, fittings(s)[kind]]);
      }
    }
  });
  it('chiuveta si lavoarul: spatele si sertarul se decupeaza dupa instalatie, iar fisa o spune; chiuveta fara spate nu are ce decupa', () => {
    const own = (type: string, over = {}, rules = ANSWERS) => ownProject([corp(type, over)], rules, type.startsWith('bai') ? 'baie' : 'bucatarie'), wet = (r: ProductionResult) => stepsOf(r).flatMap((s) => s.notes.filter((n) => n === 'PIPES' || n === 'SIPHON_DRAWER').map((n) => `${s.kind} ${n}`));
    const hung = own('bai_masca_suspendata', { latime: 800, inaltime: 510, adancime: 460 });
    expect(wet(hung)).toEqual(['BACK PIPES', 'DRAWERS SIPHON_DRAWER']);
    expect(wet(own('bai_masca', { latime: 800, inaltime: 700, adancime: 460 }))).toEqual(['BACK PIPES']);
    expect(wet(own('buc_chiuveta'))).toEqual([]);
    expect(wet(own('buc_chiuveta', {}, { ...ANSWERS, construction: { carcass: { sinkBack: true } } }))).toEqual(['BACK PIPES']);
    for (const type of ['buc_baza', 'bai_coloana', 'bai_oglinda', 'dor_comoda']) expect([type, wet(own(type))]).toEqual([type, []]);
    expect(paper(hung)).toContain('Decupați spatele în dreptul robinetelor și, unde trec țevile sau sifonul, și fundul: decupajele nu sunt în program.');
    expect(paper(hung)).toContain('Sertarul din dreptul sifonului se decupează în U, după sifonul cumpărat: în lista de debitare, plăcile lui sunt întregi.');
  });
  it('sertarele care se deschid prin apasare: cat ramane intre front si corp', () => {
    const drawers = (deschidere: string) => of(ownProject([{ ...chest(700), optiuni: { deschidere } }], ANSWERS, 'dormitor'), 'DRAWER_FRONTS');
    expect([drawers('push').notes[0], drawers('push').params?.PUSH_GAP]).toEqual(['PUSH_GAP', { mm: 4 }]);
    expect(drawers('manere').notes).not.toContain('PUSH_GAP');
  });
  it('fara regulile firmei niciuna din notele noi nu apare, oricare ar fi corpul', () => {
    const fresh = ASSEMBLY_NOTES.slice(ASSEMBLY_NOTES.indexOf('SIDES_DIFFER'));
    expect(fresh).toHaveLength(30);
    expect([...ASSEMBLY_NOTE_ORDER].sort()).toEqual([...ASSEMBLY_NOTES].sort());
    for (const type of Object.keys(CABINET_TYPES)) {
      const r = project([corp(type)], { hand: { countersinkMm: 10, backScrewStepMm: 150, wallFixFromMm: 1800, worktopFromBelow: true } });
      expect([type, stepsOf(r).flatMap((s) => s.notes).filter((n) => fresh.includes(n))]).toEqual([type, []]);
    }
  });
  it('tesirea ceruta de firma: la euroșurub, pe pagina corpului', () => {
    const r = ownProject([base(), wardrobe()], { ...ANSWERS, hand: { countersinkMm: 10 } });
    expect(of(r, 'PREPARE').params).toEqual({ EURO_COUNTERSINK: { mm: 10 } });
    expect(paper(r)).toContain('Teșiți găurile euroșuruburilor la Ø10, pe fața în care intră capul.');
  });
});
