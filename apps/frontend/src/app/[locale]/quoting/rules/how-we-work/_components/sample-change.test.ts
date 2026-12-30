import { describe, expect, it } from 'vitest';
import { firmRules, questionById, type Draft, type RuleKey } from './registry';
import { sampleModel } from './sample-cabinet';
import { sampleChange, type ChangeRow, type Fact } from './sample-change';

// „Ce se schimba la corpul de proba”: cifrele vin din motorul adevarat, pe drumul proiectelor vii (regulile firmei cu tot cu constructie).

const q = (id: string) => questionById(id)!;
const firm = (production: unknown = {}, advanced: unknown = {}) => firmRules(production, advanced);
const said = (f: Fact | null): string => {
  if (!f) return '–';
  switch (f.kind) {
    case 'SIZE': return `${f.count} × ${f.sizes.join(' / ')}${f.cut.join() === f.sizes.join() ? '' : ` (${f.cut.join(' / ')})`}`;
    case 'BANDS': return f.bands.join('/');
    case 'HOLES': return `${f.count} × ${f.holes.map((h) => `Ø${h.d}${h.through ? '' : `x${h.depth}`}`).join('/')}`;
    case 'PLACE': return f.at.join('/');
    default: return String(f.count);
  }
};
const lines = (rows: ChangeRow[]) => rows.map((r) => `${[r.part, r.hole, r.from].filter(Boolean).join(' ')}: ${said(r.before)} → ${said(r.after)}`);
const change = (id: string, draft: Draft = {}, stored: unknown = {}, advanced: Record<string, unknown> = {}) => { const c = sampleChange(firm(stored, advanced), q(id), draft, advanced); return c && { ...c, rows: lines(c.rows) }; };

describe('corpul de proba', () => {
  it('fiecare corp de proba se face cu motorul adevarat, cu regulile de constructie', () => {
    for (const kind of ['base', 'wide', 'drawers', 'lift', 'chest', 'sink', 'oven', 'tall', 'seen'] as const) {
      const model = sampleModel(kind, {});
      expect(model, kind).not.toBeNull();
      expect(model!.parts.length, kind).toBeGreaterThan(4);
      expect(model!.issues.filter((i) => i.severity === 'ERROR'), kind).toEqual([]);
    }
    const parts = Object.fromEntries(sampleModel('base', {})!.parts.map((p) => [p.position ? `${p.kind} ${p.position}` : p.kind, `${p.length} × ${p.width}`]));
    expect(parts).toMatchObject({ 'SIDE LEFT': '732 × 530', BOTTOM: '600 × 530', 'RAIL FRONT': '564 × 80', SHELF: '564 × 528', DOOR: '747 × 597', BACK_PANEL: '747 × 597', 'PLINTH FRONT': '118 × 600' });
  });
});

describe('ce se schimba', () => {
  it('rostul de 2 pe latura: usa scade, restul ramane; cat timp firma nu a raspuns, „inainte” e pornirea', () => {
    const c = change('fronts.gapMm', { 'construction.fronts.gapMm': 4 })!;
    expect([c.sample, c.mode]).toEqual(['base', 'CHANGED']);
    expect(c.rows[0]).toBe('DOOR: 1 × 747 × 597 (745 × 595) → 1 × 746 × 596 (744 × 594)');
    expect(c.rows.filter((r) => !/DOOR|HINGE/.test(r))).toEqual([]);
  });
  it('raspunsul egal cu pornirea: cotele care ies din el, fara „inainte” inventat', () => {
    const c = change('fronts.gapMm')!;
    expect(c.mode).toBe('SAME');
    expect(c.rows[0]).toMatch(/→ 1 × 747 × 597 \(745 × 595\)$/);
  });
  it('fundul intre laterale: lateralele cresc, fundul scade', () => {
    const c = change('carcass.bottom', { 'construction.carcass.bottom': 'BETWEEN_SIDES' })!;
    expect(c.rows).toEqual(expect.arrayContaining(['SIDE: 2 × 732 × 530 → 2 × 750 × 530', 'BOTTOM: 1 × 600 × 530 → 1 × 564 × 530']));
  });
  it('gaurile legate de o marca: „inainte” nu le are, „dupa” le are', () => {
    expect(change('hinges.fix')!.rows).toContain('DOOR HINGE_SCREW: – → 4 × Ø8x13');
    expect(change('legs.holes')!.rows).toContain('BOTTOM LEG: – → 16 × Ø10x12');
  });
  it('raspunsul „fara” se vede ca „fara”, nu ca o proba lipsa', () => {
    const none = sampleChange(firm(), q('hinges.fix'), { 'hinges.screwPattern': 'NONE' })!;
    expect(none.mode).toBe('SAME');
    expect(none.rows.find((r) => r.hole === 'HINGE_SCREW')).toMatchObject({ part: 'DOOR', after: null });
    expect(sampleChange(firm(), q('carcass.noBack'), {})!.rows).toEqual([expect.objectContaining({ part: 'BACK_PANEL', after: null })]);
  });
  it('locul unei gauri: de la fata, de la capat, de la muchia cu balamale', () => {
    expect(change('shelves.rowMm', { 'shelves.frontMm': 37 })!.rows).toEqual(['SIDE SHELF_PIN FRONT: 50/480 → 37/480']);
    expect(change('hinges.cupCentreMm', { 'hinges.cupEdgeMm': 5 })!.rows).toContain('DOOR HINGE_CUP HINGE_EDGE: 23 → 22.5');
    /* picioarele din fata urmeaza plinta */
    expect(change('plinth.setbackKitchenMm', { 'construction.plinth.setbackKitchenMm': 50 })!.rows).toEqual(expect.arrayContaining(['PLINTH FRONT: 70 → 50', 'LEG FRONT: 130 → 110']));
  });
  it('se trece pe corpul pe care se vede: piciorul celorlalte camere pe dulap, usa care se ridica pe corpul ei', () => {
    expect(change('legs.otherMm', { 'construction.legs.otherMm': 100 })).toMatchObject({ sample: 'tall', mode: 'CHANGED' });
    expect(change('carcass.top', { 'construction.carcass.lowTop': 'BETWEEN_SIDES' })!.sample).toBe('chest');
    expect(change('carcass.top', { 'construction.carcass.liftTop': 'BETWEEN_SIDES' })!.sample).toBe('lift');
    expect(change('carcass.noBack', { 'construction.carcass.sinkBack': true })).toMatchObject({ sample: 'sink' });
  });
  it('politele fixe: la dulap se vad pe dulap, la coloana pe coloana, cu tot cu cele de la aparat', () => {
    const tall = change('shelves.fixedCount', { 'construction.shelves.fixedTall': 2 })!, column = change('shelves.fixedCount', { 'construction.shelves.fixedColumn': 4 })!;
    expect([tall.sample, column.sample]).toEqual(['tall', 'oven']);
    expect(tall.rows).toEqual(expect.arrayContaining([expect.stringMatching(/^FIXED_SHELF: 1 × .* → 2 × /), expect.stringMatching(/^SHELF: 3 × .* → 2 × /)]));
    expect(column.rows).toEqual(expect.arrayContaining([expect.stringMatching(/^FIXED_SHELF: 3 × .* → 4 × /)]));
  });
  it('cotele cutiei se vad chiar daca firma nu a confirmat inca glisiera', () => {
    const c = change('drawers.sideHeightsMm', { 'construction.drawers.sideHeightsMm': [90, 150] })!;
    expect(c.sample).toBe('drawers');
    expect(c.rows.some((r) => r.startsWith('BOX_SIDE:'))).toBe(true);
  });
  it('cate usi primeste un corp nou si ce cutie are sertarul se vad pe proba', () => {
    expect(change('fronts.oneDoorUpToMm', { 'construction.fronts.oneDoorUpToMm': 1000 })).toMatchObject({ sample: 'sink', rows: expect.arrayContaining(['DOOR: 2 × 747 × 397 (745 × 395) → 1 × 747 × 797 (745 × 795)']) });
    expect(change('fronts.oneDoorUpToMm', { 'construction.fronts.oneDoorUpToMm': 500 })).toMatchObject({ sample: 'base', rows: expect.arrayContaining(['DOOR: 1 × 747 × 597 (745 × 595) → 2 × 747 × 297 (745 × 295)']) });
    expect(change('drawers.kind', { 'construction.drawers.box': 'BALL' })!.rows.some((r) => r.startsWith('BOX_BOTTOM:'))).toBe(true);
    expect(change('drawers.kind', { 'construction.drawers.box': 'METAL' })!.mode).toBe('CHANGED');
    expect(change('drawers.runner')!.rows.some((r) => /^SIDE RUNNER: – → /.test(r))).toBe(true);
  });
  it('cate picioare are corpul se vede in ambele parti: sub 1000 creste, peste scade', () => {
    expect(change('legs.count', { 'construction.legs.fourUpToMm': 700 })).toMatchObject({ sample: 'sink', rows: expect.arrayContaining(['LEG: 4 → 6']) });
    expect(change('legs.count', { 'construction.legs.fourUpToMm': 1100 })).toMatchObject({ sample: 'chest', rows: expect.arrayContaining(['LEG: 6 → 4']) });
  });
  it('plinta intoarsa se vede si cand e profil la metru, si cand mastile coboara pana la podea', () => {
    const off = { 'construction.plinth.returns': false };
    const profile = change('plinth.returns', off, { construction: { plinth: { kitchen: 'PVC', other: 'PVC' } } })!, before = profile.rows.find((r) => r.startsWith('PLINTH: '))!;
    expect([profile.sample, before]).toEqual(['seen', expect.stringMatching(/^PLINTH: 2 × \d+ \/ \d+ → 1 × \d+$/)]);
    expect(change('plinth.returns', off, { construction: { panels: { toFloor: true } } })).toMatchObject({ sample: 'chest', mode: 'CHANGED' });
  });
  it('cantul plintei se spune pe muchia pe care chiar se lipeste: sus, nu in fata', () => {
    const plinth = (place: string) => change('bands.where', { ['construction.bands.plinth' as RuleKey]: place })!.rows.find((r) => r.startsWith('PLINTH: ') && !r.includes(' × '));
    /* la raspunsul egal cu pornirea randul poate lipsi */
    const words = ['NONE', 'FRONT', 'FRONT_ENDS', 'ALL'].map((place) => plinth(place)?.split(' → ')[1]);
    expect(words.filter(Boolean)).toEqual(['NONE', 'TOP', 'TOP_ENDS', 'ALL'].filter((_, i) => words[i]));
    expect(words.filter(Boolean).length).toBeGreaterThan(2);
  });
  it('valorile vechi din „Avansat” intra in proba', () => {
    expect(change('hinges.endMm', {}, {}, { frontGapMm: 6 })!.mode).toBe('SAME');
    expect(sampleModel('base', {}, { frontGapMm: 6 })!.parts.find((p) => p.kind === 'DOOR')).toMatchObject({ length: 744, width: 594 });
  });
  it('o regula mai veche din fila cu toate cotele: proba o arata cat timp raspunsul ramane, iar un raspuns nou nu o mai asculta', () => {
    const cams = { joinery: { system: 'ECCENTRIC' } }, screw = (value: string, stored: unknown) => change('joints.hidden', { 'construction.joints.screw': value }, stored)!;
    expect(change('joints.hidden', {}, cams)!.rows).toContain('CAM: – → 12');
    expect(screw('EURO', cams)).toMatchObject({ mode: 'CHANGED', rows: expect.arrayContaining(['CONFIRMAT: – → 12', 'CAM: 12 → –']) });
    /* de acord cu ea: regula ramane, deci proba e chiar ce se face si acum */
    expect(screw('CAM', cams)).toEqual(change('joints.hidden', {}, cams));
    /* pe grila de 32 de prinderi sunt mai putine; alta cota le trece la distante egale */
    const grid = { joinery: { grid: 'SNAP32' } }, first = { 'construction.joints.endMm': 60 };
    expect(change('joints.endMm', {}, grid)).toMatchObject({ mode: 'SAME', rows: expect.arrayContaining(['CONFIRMAT: 12 → 8']) });
    expect(change('joints.endMm', first, grid)!.rows).toContain('CONFIRMAT: 8 → 12');
  });
  it('firma care a raspuns deja: se compara cu ce face ea acum, nu cu pornirea', () => {
    const saved = { hinges: { endMm: 110 } }, cups = (rows: string[]) => rows.filter((r) => /HINGE_CUP END/.test(r));
    expect(cups(change('hinges.endMm', { 'hinges.endMm': 120 }, saved)!.rows)).toEqual(['DOOR HINGE_CUP END: 110/637 → 120/627']);
    /* deschisa din nou, fara nimic schimbat: ce iese, nu „100 devine 110” */
    expect(change('hinges.endMm', {}, saved)!.mode).toBe('SAME');
    /* inapoi la pornire e tot o schimbare */
    expect(cups(change('hinges.endMm', { 'hinges.endMm': 100 }, saved)!.rows)).toEqual(['DOOR HINGE_CUP END: 110/637 → 100/647']);
    /* corpul firmei pe excentrice, cu dibluri la traverse: le are si inainte, si dupa, deci nu apar ca noi */
    const cams = { joinery: { system: 'ECCENTRIC', grid: 'SNAP32', dowels: 'RAILS' } }, rows = change('joints.hidden', { 'construction.joints.screw': 'EURO' }, cams)!.rows;
    expect(rows.some((r) => /^CAM: \d+ → –$/.test(r)) && rows.some((r) => /^CONFIRMAT: – → \d+$/.test(r))).toBe(true);
    expect(rows.filter((r) => /^DOWEL: – → /.test(r))).toEqual([]);
  });
  it('regulile gresite nu opresc pagina', () => {
    expect(() => change('legs.kitchenMm', { ['construction.legs.kitchenMm' as RuleKey]: 'text' })).not.toThrow();
  });
});
