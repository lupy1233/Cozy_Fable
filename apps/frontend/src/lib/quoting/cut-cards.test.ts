import { production } from '@marketplace/pricing';
import { describe, expect, it } from 'vitest';
import { boardPlan, boardsOf, findOnBoards, markedPart, momentOf, nextStopOf, type BoardPlan, type CutCard } from './cut-cards';
import { NO_EDGES, STOPPED, cutProject } from './cut-fixture';
import { sampleProduction } from './production-fixture';
import { productionIndex } from './production-model';

// docs/23: cardurile nu taie nimic in plus si nu ascund nicio taietura cu masura; o piesa marcata nu isi arata niciodata
// cota din plan ca numar mare
const cutsOf = (plan: BoardPlan): CutCard[] => plan.cards.flatMap((c) => (c.kind === 'CUT' ? [c] : []));

describe('cardurile de taiere', () => {
  it.each([[4, 10], [0, 0], [3.2, 15]])('panza de %s mm, margine de %s mm: toate taieturile si toate piesele, o singura data', (kerfMm, marginMm) => {
    const index = cutProject([], { kerfMm, marginMm, minOffcutMm: 250 });
    const boards = boardsOf(index);
    expect(boards.length).toBeGreaterThan(1);
    let freed = 0;
    for (const { sheet } of boards) {
      const plan = boardPlan(index, sheet)!;
      const shown = cutsOf(plan).flatMap((c) => [...c.trims, c.step]);
      expect(shown.map((s) => s.index)).toEqual(plan.steps.map((s) => s.index));
      // doar dreptarea capatului se strange in taietura de dupa ea; o taietura cu masura are mereu cardul ei
      for (const c of cutsOf(plan)) expect(c.trims.every((s) => s.stop === null)).toBe(true);
      const last = momentOf(plan, plan.cards.length - 1);
      expect(last.freed.size).toBe(sheet.pieces.length);
      freed += last.freed.size * sheet.repeat;
      expect(plan.numbered).toBe(sheet.cuts.filter((c) => c.stage > 0).length);
    }
    expect(freed).toBe(index.totals.pieces);
  });

  it('fara piese marcate placa incepe direct cu prima taietura; la fiecare pas piesele sunt libere, in maini sau asteapta', () => {
    const index = cutProject();
    const { sheet } = boardsOf(index)[0];
    const plan = boardPlan(index, sheet)!;
    expect(sheet.repeat).toBe(1);
    expect(plan.cards[0].kind).toBe('CUT');
    expect(plan.cards.at(-1)!.kind).toBe('DONE');
    let before = 0;
    plan.cards.forEach((c, i) => {
      const now = momentOf(plan, i);
      expect(now.freed.size).toBeGreaterThanOrEqual(before);
      before = now.freed.size;
      if (c.kind !== 'CUT') return;
      for (const piece of now.out) expect(now.held.has(piece)).toBe(true);
      for (const piece of now.held) expect(now.freed.has(piece)).toBe(false);
    });
  });

  it('aceeasi masura la rand se numara, iar fasia pusa deoparte isi spune taietura', () => {
    const index = cutProject();
    const all = boardsOf(index).flatMap(({ sheet }) => cutsOf(boardPlan(index, sheet)!));
    const runs = all.filter((c) => c.same);
    expect(runs.length).toBeGreaterThan(1);
    all.forEach((c, i) => {
      if (!c.same || c.same.k === 1) return;
      expect(all[i - 1].step.stop).toBe(c.step.stop);
      expect(all[i - 1].same).toEqual({ k: c.same.k - 1, n: c.same.n });
    });
    const taken = all.filter((c) => c.take);
    expect(taken.length).toBeGreaterThan(0);
    // bucata luata e chiar una dintre cele puse deoparte la taietura ei
    for (const c of taken) expect(c.take!.rest.some((b) => b.next === (c.trims[0] ?? c.step).index)).toBe(true);
  });
});

describe('piesele care nu se taie ca in plan', () => {
  it('nicio taietura care ar da cota piesei oprite nu isi arata masura; placa incepe cu lista', () => {
    const index = cutProject([STOPPED]);
    let stops = 0;
    for (const { sheet } of boardsOf(index)) {
      const plan = boardPlan(index, sheet)!;
      const here = sheet.pieces.some((p) => p.partId === 'C1-04');
      expect(plan.cards[0].kind).toBe(here || sheet.repeat > 1 ? 'OPEN' : 'CUT');
      expect(plan.marked.map((m) => m.partId)).toEqual(here ? ['C1-04'] : []);
      for (const c of cutsOf(plan)) {
        const out = c.step.off.flatMap((o) => (o.kind === 'PIECE' && o.measured ? [sheet.pieces[o.piece].partId] : []));
        if (out.includes('C1-04')) {
          expect(c.stop).toEqual(['C1-04']);
          stops += 1;
        } else if (out.length) expect(c.stop).toEqual([]);
        // o piesa oprita sta ori la „nu taia”, ori la „asteapta”, niciodata nespusa
        const named = [...c.step.off.flatMap((o) => (o.kind === 'PIECE' ? [o.piece] : [])), ...c.step.rest.filter((b) => b.measured).flatMap((b) => b.pieces)].map((i) => sheet.pieces[i].partId);
        if (named.includes('C1-04')) expect([...c.stop, ...c.waits]).toContain('C1-04');
      }
    }
    expect(stops).toBe(3);
  });

  it('„se taie altfel” doar cand se stie cota buna; o eroare, o hotarare sau un cod necunoscut inseamna „nu tăia încă”', () => {
    const own = (code: string, severity: 'WARN' | 'ERROR' = 'WARN') => markedPart(cutProject([{ code, severity, partId: 'C1-04', params: { d: 5 } }]), 'C1-04');
    expect(own('HOLE_OUTSIDE', 'ERROR').other).toBe(false);
    // un cod pe care pagina nu il stie
    expect(own('COD_NOU', 'ERROR').other).toBe(false);
    const index = cutProject();
    const fake = (issues: production.ProductionIssue[]) => markedPart({ ...index, cutIssues: () => issues }, 'C1-04').other;
    const issue = (code: string) => ({ code, severity: 'WARN', message: '' }) as production.ProductionIssue;
    expect(fake([issue('SLIDING_SHELF_DEPTH')])).toBe(true);
    expect(fake([issue('SLIDING_SHELF_DEPTH'), issue('BOX_SYSTEM_TEMPLATE')])).toBe(false);
    expect(fake([issue('COD_NOU')])).toBe(false);
    expect(fake([])).toBe(false);
  });
});

describe('placile din player', () => {
  it('numarul si totalul sunt cele de pe etichete: placile taiate la fel se numara si ele', () => {
    const index = cutProject([], production.DEFAULT_CUT_SETTINGS, {}, [[2100, 900, 14], [564, 540, 5], [716, 396, 4]]);
    const [plan] = index.dto.plan.materials;
    const boards = boardsOf(index);
    expect(plan.sheetCount).toBeGreaterThan(plan.sheets.length);
    expect(new Set(boards.map((b) => b.of))).toEqual(new Set([plan.sheetCount]));
    let next = 1;
    for (const { sheet, no } of boards) {
      expect(no).toBe(sheet.repeat > 1 ? `${next}–${next + sheet.repeat - 1}` : String(next));
      next += sheet.repeat;
    }
    expect(next - 1).toBe(plan.sheetCount);
  });
});

describe('cautarea unei piese si drumul ei', () => {
  it('codul scanat duce la taietura din care iese piesa, intai pe placa deschisa', () => {
    const index = cutProject();
    const boards = boardsOf(index);
    boards.forEach((open, from) => {
      const partId = open.sheet.pieces[0].partId;
      const hit = findOnBoards(index, boards, from, partId)!;
      expect(hit.board).toBe(from);
      const card = boardPlan(index, boards[hit.board].sheet)!.cards[hit.at];
      expect(card.kind === 'CUT' && card.step.off.some((o) => o.kind === 'PIECE' && boards[hit.board].sheet.pieces[o.piece].partId === partId)).toBe(true);
    });
    expect(findOnBoards(index, boards, 0, 'C9-99')).toBeNull();
  });

  it('dupa fierastrau: cantul, apoi gaurirea; invers cand programele sunt pentru placa fara cant', () => {
    const index = productionIndex(sampleProduction());
    const part = (id: string) => index.parts.get(id)!;
    expect(nextStopOf(index, part('C1-01'))).toBe('edge');
    expect(nextStopOf(index, { ...part('C1-01'), edges: NO_EDGES })).toBe('drill');
    expect(nextStopOf(index, { ...part('C1-03'), edges: NO_EDGES })).toBe('assemble');
    const files = { ...index.dto.rules.files, programSize: 'CUT' as const };
    expect(nextStopOf({ ...index, dto: { ...index.dto, rules: { ...index.dto.rules, files } } }, part('C1-01'))).toBe('drill');
  });

  it('o placa care nu se potriveste cu pasii ramane fara player', () => {
    const index = productionIndex(sampleProduction());
    expect(boardPlan(index, index.dto.plan.materials[0].sheets[0])).toBeNull();
  });
});
