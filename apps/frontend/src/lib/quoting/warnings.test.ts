import { describe, expect, it } from 'vitest';
import { CABINET_TYPES, DEFAULT_CABINET_OPTIONS, priceOfferV2 } from '@marketplace/pricing';
import baseCatalog from '../../../../../packages/pricing/test/fixtures/catalog.snapshot.json';
import { affectsPrice, sortWarnings } from './warnings';

// R9: avertizarile care schimba pretul primele in rezumatul panoului — pe textele reale ale motorului
type AnyRec = Record<string, unknown>;
const types = CABINET_TYPES as unknown as Record<string, { nume: string; dims: Record<string, number>; implicite?: AnyRec }>;
const defaults = DEFAULT_CABINET_OPTIONS as unknown as AnyRec;
const catalog = JSON.parse(JSON.stringify(baseCatalog)) as AnyRec & { pal: { id: string }[] };
function warningsOf(tip: string, over: AnyRec = {}): string[] {
  const def = types[tip];
  const imp = def.implicite ?? {};
  const optiuni: AnyRec = {};
  for (const k of Object.keys(defaults)) optiuni[k] = k in imp ? imp[k] : defaults[k];
  const { optiuni: os, ...rest } = over as { optiuni?: AnyRec };
  const corp = { id: 'c1', tip, nume: def.nume, latime: def.dims.latime, inaltime: def.dims.inaltime, adancime: def.dims.adancime, polite: imp.polite ?? 0, usi: imp.usi ?? 0, sertare: imp.sertare ?? 0, optiuni: { ...optiuni, ...(os ?? {}) }, palId: catalog.pal[0].id, palFrontId: catalog.pal[0].id, cantitate: 1, ...rest };
  const totals = priceOfferV2({ camere: [], corpuri: [corp], extra: [], ajustari: {} } as never, catalog as never, { today: '2026-07-22' }) as unknown as { rezultate: { r: { avertizari: string[] } }[] };
  return totals.rezultate[0].r.avertizari;
}

describe('avertizarile care schimba pretul (R9)', () => {
  it('motorul real: sertarele care nu incap si blatul inlocuit = schimba pretul; sfaturile de montaj nu', () => {
    const low = warningsOf('buc_baza', { sertare: 9, usi: 0, inaltime: 400 });
    const drawers = low.find((w) => /sertarele NU au fost incluse/.test(w));
    expect(drawers).toBeDefined();
    expect(affectsPrice(drawers!)).toBe(true);
    // blatul nesetat: s-a calculat cu altul din catalog
    const worktop = low.find((w) => /s-a calculat cu „/.test(w));
    expect(worktop).toBeDefined();
    expect(affectsPrice(worktop!)).toBe(true);
    const wall = warningsOf('buc_suspendat', { latime: 1300 });
    expect(wall.length).toBeGreaterThan(1);
    expect(wall.filter(affectsPrice)).toEqual([]);
    // ordinea din panou pe un corp real: sertarele (pret) inaintea oricarui sfat
    expect(affectsPrice(sortWarnings([...wall, ...low])[0])).toBe(true);
  });

  it('textele de pret ale motorului (catalog incomplet) sunt recunoscute; sfaturile nu', () => {
    for (const w of [
      'Feroneria „x” lipsește din catalog — 4 buc NU au fost incluse în preț.',
      'Consumabilul „y” nu are preț valid în catalog — cantitatea 2 NU a fost inclusă în preț.',
      'Bandoul LED: articolul „z” lipsește din catalog sau nu are preț — NU a fost inclus.',
      'Cantul „k” lipsește din catalog — s-a calculat cu 0 lei.',
      'Blatul „b” nu are preț valid pentru contrablat în catalog — contrablatul s-a calculat cu 0.',
      'Materialul corpului „m” nu există în catalog — s-a calculat cu „PAL alb”.',
      'Uși suprapuse cu sistem glisant nu există — s-au calculat cu balamale.',
      'Prețul fronturilor de sticlă (Catalog → Parametri) lipsește — s-a folosit 482.92 RON/m².',
      'Există repere cu dimensiuni ≤ 0 mm — verificați dimensiunile corpului; reperele invalide nu au fost adunate la preț.',
    ])
      expect([w, affectsPrice(w)]).toEqual([w, true]);
    for (const w of ['Corp suspendat lat — prindeți în minim 3 puncte pe perete.', 'Fronturi peste 2350 mm — necesită 5 balamale și PAL perfect drept.', 'Corp jolly: lățimea uzuală este 150–350 mm.'])
      expect([w, affectsPrice(w)]).toEqual([w, false]);
  });

  it('ordinea: cele de pret primele, restul in ordinea motorului', () => {
    const a = 'Corp suspendat lat — prindeți în minim 3 puncte pe perete.';
    const b = 'Corp prea îngust (150 mm) pentru 3 uși — ușile NU au fost incluse în preț.';
    const c = 'Fronturi peste 2350 mm — necesită 5 balamale și PAL perfect drept.';
    const d = 'Cantul „k” lipsește din catalog — s-a calculat cu 0 lei.';
    expect(sortWarnings([a, b, c, d])).toEqual([b, d, a, c]);
  });
});

// fiecare sablon de avertizare al motorului (packages/pricing/src/v2: engine.js, recipes.ts), cu valori de exemplu: un
// text care schimba pretul si scapa clasificarii ar cobori sub sfaturi fara sa se vada
describe('toate sabloanele motorului (R9)', () => {
  const price = [
    'Bandoul LED: articolul „LED_X" lipsește din catalog sau nu are preț — NU a fost inclus.',
    'Blatul are 2 îmbinări, dar articolul „JOINT_X" lipsește din catalog sau nu are preț — NU a fost inclus.',
    'Blatul „Blat X" nu are preț valid pentru contrablat în catalog — contrablatul s-a calculat cu 0.',
    'Blatul „Blat X" nu are preț valid în catalog.',
    'Blatul „blat_lipsa" nu există în catalog — s-a calculat cu „Blat X".',
    'Cantul „Cant X" nu are preț valid în catalog.',
    'Cantul „cant_lipsa" lipsește din catalog — s-a calculat cu 0 lei.',
    'Cele 9 sertare (3 × 120 mm) nu încap în zona disponibilă (300 mm) — sertarele NU au fost incluse în preț.',
    'Consumabilul „Surub" e inactiv în catalog — cantitatea 12 NU a fost inclusă în preț.',
    'Consumabilul „Surub" nu are preț valid în catalog — cantitatea 12 NU a fost inclusă în preț.',
    'Consumabilul „surub_x" lipsește din catalog — cantitatea 12 NU a fost inclusă în preț.',
    'Corp prea îngust (150 mm) pentru 3 uși — ușile NU au fost incluse în preț.',
    'Feroneria „Balama" e inactivă în catalog — 4 buc NU au fost incluse în preț.',
    'Feroneria „Balama" nu are preț valid în catalog — 4 buc NU au fost incluse în preț.',
    'Feroneria „balama_x" lipsește din catalog — 4 buc NU au fost incluse în preț.',
    'Materialul corpului „pal_lipsa" nu există în catalog — s-a calculat cu „PAL alb".',
    'Materialul corpului „PAL alb" nu are preț valid în catalog.',
    'Materialul fronturilor „MDF X" nu are preț valid în catalog.',
    'Materialul fronturilor „mdf_lipsa" nu există în catalog — s-a calculat cu materialul corpului.',
    'Materialul fronturilor „mdf_lipsa" nu există în catalog — s-a calculat cu „PAL alb".',
    'Materialul „mat_lipsa" ales pentru cornișă nu există în catalog — s-a folosit materialul fronturilor.',
    'Materialul „mat_lipsa" ales pentru panou lateral nu există în catalog — s-a calculat cu materialul fronturilor.',
    'Materialul „PAL alb" (soclu) nu are preț valid în catalog.',
    'Nu există blaturi în catalog — blatul (2.4 ml) NU a fost inclus în preț.',
    'Opțiuni care nu se aplică tipului „Corp bază" — ignorate: bara, nisa.',
    'Rolul „HINGE" nu are articol ales — 4 buc NU au fost incluse în preț.',
    'Rolul „HINGE" nu e definit — 4 buc NU au fost incluse în preț.',
    'Rolul „HINGE": articolul „balama_x" lipsește sau e inactiv și nu există altul activ cu același rol — 4 buc NU au fost incluse în preț.',
    'Rolul „HINGE": articolul „balama_x" lipsește sau e inactiv — s-a folosit „Balama Y".',
    'Rolul „HINGE": articolul „balama_x" nu e activ în lista rolului (A) — 4 buc NU au fost incluse în preț.',
    'Rolul „EDGE" nu are articol de cant ales — s-a calculat cu 0 lei.',
    'Sertare prea joase (90 mm fiecare, minim 150 mm pentru cutie PAL de 150 mm) — reduceți numărul de sertare; sertarele NU au fost incluse în preț.',
    '„surub_x" lipsește din catalog — inclus cu preț 0 (de verificat).',
    '„Surub" e inactiv — inclus cu preț 0 (de verificat).',
    '… și încă 3 articole din rețetele camerei lipsesc sau sunt inactive (peste primele 20) — NU au fost incluse.',
  ];
  const advice = [
    '6 uși pe 4 compartimente — ușile batante nu se aliniază cu despărțitoarele; folosiți un multiplu de 4.',
    'Adâncime prea mică pentru sertare (300 mm) — cele mai scurte glisiere au 350 mm; măriți adâncimea la minim 380 mm.',
    'Blatul „Blat X" e folosit și în altă cameră — plăcile, îmbinările și restul de placă sunt taxate o singură dată, la „Bucătărie".',
    'Blatul „Blat X": contrablatul e mai scump pe ml decât blatul — verificați prețul din catalog.',
    'Cantul „Cant X" este marcat inactiv în catalog, dar e necesar la calcul — verificați catalogul.',
    'Corp de 1200 mm cu decupaj (chiuvetă/plită): nu s-a pus panou median — verificați sprijinul peste 900 mm.',
    'Corp de colț: ambele lățimi (900 / 900 mm) trebuie să fie mai mari decât adâncimea (560 mm).',
    'Latura stânga e marcată văzută și are și umplere — de obicei e una sau alta (perete sau capăt liber).',
    'Nișa (900 mm) depășește înălțimea corpului.',
    'Polițe late de 1100 mm — peste 900 mm se încovoaie; activați compartimentarea (Catalog → Parametri) sau adăugați rigidizare.',
    'Sertare foarte înalte (450 mm) — verificați dacă nu lipsesc polițe sau uși.',
    'Sertare prea joase (120 mm fiecare, minim 150 mm pentru tandembox) — reduceți numărul de sertare.',
    'Umplere stânga de 150 mm — peste 100 mm e mai bine un corp mai lat sau un corp suplimentar.',
    'Uși glisante de 2800 mm — profilul mâner ÄDOOR EASY U-18 are bare de 2700 mm.',
    'Uși glisante de 400 mm — ÄDOOR EASY cere minim 500 mm pe ușă.',
    'Uși late de 650 mm — peste 600 mm brațul e mare, risc de lăsare în balamale.',
    'Uși înguste (200 mm) — verificați numărul de uși.',
    'Înălțimile cerute pe fronturile de sertar (800 mm cu rosturi) depășesc zona disponibilă (700 mm) — s-a împărțit egal.',
    '„Dulap" are și kit LED propriu — cu bandoul LED al camerei riscați să plătiți iluminarea de două ori.',
    '… și încă 2 avertizări nu sunt afișate.',
    '… și încă 2 avertizări de la rețete (peste primele 20) nu sunt afișate.',
  ];
  it.each(price)('schimba pretul: %s', (w) => expect(affectsPrice(w)).toBe(true));
  it.each(advice)('sfat, nu schimba pretul: %s', (w) => expect(affectsPrice(w)).toBe(false));
});
