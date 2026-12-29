import { production } from '@marketplace/pricing';
import { issueGroupOf } from './production-flow';
import { boardNo, type Issue, type Part, type ProductionIndex } from './production-model';

// docs/23: taierea pe rand. Ordinea si masurile vin gata din motor (saw-steps.ts); aici se hotaraste doar ce scrie pe
// cardul din fata omului: dreptarea capatului intra in taietura de dupa ea, o piesa care nu se taie ca in plan opreste
// masura cea mare, iar o placa cu astfel de piese incepe cu lista lor. Functii pure, fara React.

export type SawStep = production.SawStep;
type Sheet = production.CutSheet;

export interface CutCard {
  kind: 'CUT';
  step: SawStep;
  /** capetele care se indreapta chiar inaintea taieturii */
  trims: SawStep[];
  /** aceeasi masura de mai multe ori la rand: a cata din cate */
  same: { k: number; n: number } | null;
  /** piesele marcate a caror cota ar fi chiar masura taieturii: numarul cel mare nu se arata */
  stop: string[];
  /** celelalte piese marcate din bucata care iese acum */
  waits: string[];
  /** bucata pusa deoparte mai devreme, care se ia acum: taietura din care a iesit */
  take: SawStep | null;
}
export type BoardCard = { kind: 'OPEN' } | CutCard | { kind: 'DONE' };

/** o piesa marcata si de ce: `other` = cota buna se stie, dar planul are alta; altfel se asteapta o hotarare */
export interface MarkedPart { partId: string; other: boolean; issues: Issue[] }
export interface BoardPlan {
  steps: SawStep[];
  cards: BoardCard[];
  /** cate taieturi au numar, ca pe desenul placii si pe hartie */
  numbered: number;
  marked: MarkedPart[];
}

const unique = (ids: string[]): string[] => [...new Set(ids)];
const EPS = 0.02;

/** cardurile taieturilor unei placi; `markOf` = piesa nu se taie cum e desenata */
export function cutCards(steps: readonly SawStep[], sheet: Pick<Sheet, 'pieces'>, markOf: (partId: string) => unknown): CutCard[] {
  const idOf = (piece: number): string => sheet.pieces[piece].partId;
  const across = (piece: number, axis: SawStep['axis']): number => (axis === 'X' ? sheet.pieces[piece].w : sheet.pieces[piece].l);
  const cards: CutCard[] = [];
  let trims: SawStep[] = [];
  for (const step of steps) {
    // dreptarea nu da nicio cota: se spune odata cu taietura de dupa ea. Daca scoate ea o piesa, are cardul ei
    if (step.front && step.off.every((o) => o.kind === 'WASTE')) {
      trims.push(step);
      continue;
    }
    const aside = step.rest.filter((b) => b.measured).flatMap((b) => b.pieces);
    const out = step.off.flatMap((o) => (o.kind === 'PIECE' ? [o] : []));
    // piesele care primesc chiar masura asta: cea dintre opritor si panza sau, la o fasie, cele cat latimea ei
    const sized = [...out.filter((o) => o.measured).map((o) => o.piece), ...aside.filter((i) => step.stop !== null && Math.abs(across(i, step.axis) - step.stop) <= EPS)];
    const stop = sized.length && sized.every((i) => markOf(idOf(i))) ? unique(sized.map(idOf)) : [];
    const waits = unique([...out.map((o) => o.piece), ...aside].map(idOf)).filter((id) => markOf(id) && !stop.includes(id));
    const first = trims[0] ?? step;
    cards.push({ kind: 'CUT', step, trims, same: null, stop, waits, take: first.source !== null && first.source !== first.index - 1 ? steps[first.source] : null });
    trims = [];
  }
  // opritorul ramane pe loc: aceeasi masura, una dupa alta, din aceeasi bucata
  const goesOn = (a: CutCard, b: CutCard): boolean =>
    a.step.stop !== null && b.step.stop === a.step.stop && b.step.axis === a.step.axis && !b.trims.length && !b.take && a.stop.join() === b.stop.join();
  for (let from = 0; from < cards.length; ) {
    let to = from;
    while (to + 1 < cards.length && goesOn(cards[to], cards[to + 1])) to += 1;
    if (to > from) for (let i = from; i <= to; i += 1) cards[i].same = { k: i - from + 1, n: to - from + 1 };
    from = to + 1;
  }
  return cards;
}

/** o piesa care nu se taie ca in plan. „Se taie altfel” se spune doar cand se stie sigur cota buna; orice cod necunoscut
    inseamna „nu taia inca” */
export function markedPart(index: ProductionIndex, partId: string): MarkedPart {
  const issues = index.cutIssues(partId);
  return { partId, issues, other: issues.length > 0 && issues.every((i) => i.severity === 'WARN' && issueGroupOf(i.code) === 'size') };
}

/** placa pe rand; null = pasii nu se potrivesc cu planul, deci se vede doar placa intreaga (nu se ghiceste nimic) */
export function boardPlan(index: ProductionIndex, sheet: Sheet): BoardPlan | null {
  let steps: SawStep[];
  try {
    steps = production.sawSteps(sheet, index.dto.plan.settings);
  } catch {
    return null;
  }
  const marked = unique(sheet.pieces.map((p) => p.partId)).filter((id) => index.cutMark(id)).map((id) => markedPart(index, id));
  const cards = cutCards(steps, sheet, index.cutMark);
  return {
    steps,
    numbered: steps.filter((s) => s.number !== null).length,
    marked,
    // placa cu piese marcate, taiata de mai multe ori sau fara nicio taietura incepe cu un card al ei
    cards: [...(marked.length || sheet.repeat > 1 || !cards.length ? [{ kind: 'OPEN' as const }] : []), ...cards, { kind: 'DONE' }],
  };
}

/* ------------------------------ ce se vede pe desen la un pas ------------------------------ */
export interface BoardMoment {
  /** piesele iesite inainte de pasul acesta */
  freed: ReadonlySet<number>;
  /** piesele care ies acum */
  out: ReadonlySet<number>;
  /** piesele din bucata din maini */
  held: ReadonlySet<number>;
  card: CutCard | null;
}
export function momentOf(plan: BoardPlan, at: number): BoardMoment {
  const card = plan.cards[at];
  const cut = card?.kind === 'CUT' ? card : null;
  const until = cut ? cut.step.index : card?.kind === 'DONE' ? plan.steps.length : 0;
  const outOf = (list: readonly SawStep[]) => new Set(list.flatMap((s) => s.off.flatMap((o) => (o.kind === 'PIECE' ? [o.piece] : []))));
  const out = cut ? outOf([cut.step]) : new Set<number>();
  return { freed: outOf(plan.steps.slice(0, until)), out, held: new Set(cut ? cut.step.pieces : []), card: cut };
}

/* ------------------------------ toate placile, la rand ------------------------------ */
export interface BoardAt { materialId: string; sheet: Sheet; /** a cata din materialul ei, ca pe etichete: „3” sau „4–5” */ no: string; /** cate placi are materialul */ of: number }
export function boardsOf(index: ProductionIndex): BoardAt[] {
  return index.dto.plan.materials.flatMap((m) => m.sheets.map((sheet) => ({ materialId: m.materialId, sheet, no: boardNo(m, sheet), of: m.sheetCount })));
}

/** placa si cardul la care iese piesa cautata: intai de pe placa deschisa, apoi prima din plan */
export function findOnBoards(index: ProductionIndex, boards: readonly BoardAt[], from: number, partId: string): { board: number; at: number } | null {
  const order = boards.map((_, i) => (i + from) % boards.length);
  for (const board of order) {
    const { sheet } = boards[board];
    if (!sheet.pieces.some((p) => p.partId === partId)) continue;
    const plan = boardPlan(index, sheet);
    const at = plan?.cards.findIndex((c) => c.kind === 'CUT' && c.step.off.some((o) => o.kind === 'PIECE' && sheet.pieces[o.piece].partId === partId)) ?? -1;
    return { board, at: Math.max(0, at) };
  }
  return null;
}

/* ------------------------------ ce urmeaza cu piesa ------------------------------ */
export type NextStop = 'edge' | 'drill' | 'assemble';
/** unde merge piesa de la fierastrau. Ordinea dintre cant si gaurire e regula firmei (cotele programelor) */
export function nextStopOf(index: ProductionIndex, part: Pick<Part, 'id' | 'edges' | 'ops'>): NextStop {
  const edge = Object.values(part.edges).some((b) => b !== '');
  const drill = part.ops.length > 0;
  const first = index.dto.rules.files.programSize === 'CUT' ? (['drill', 'edge'] as const) : (['edge', 'drill'] as const);
  return first.find((k) => (k === 'edge' ? edge : drill)) ?? 'assemble';
}
