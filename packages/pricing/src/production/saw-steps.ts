/* Productie: ordinea de la fierastrau, o taietura pe rand (docs/23). Porneste de la planul de debitare gata facut si spune, la
   fiecare taietura: ce bucata e in maini, la cat se pune opritorul, ce iese si ce mai ramane de taiat. Planul nu se schimba.
   Singurul loc cu algoritmul acesta: il folosesc pagina, etichetele in ordinea taierii si hartiile.

   Nu ghiceste niciodata: fiecare taietura trebuie sa imparta exact un dreptunghi, fiecare piesa iese o data, fiecare rest de
   pastrat se regaseste. Daca ceva nu se potriveste arunca eroare, iar pagina ramane la desenul intreg al placii.

   Cotele sunt in mm, in sistemul planului (types.ts): originea jos in stanga, x si l pe lungimea placii, y si w pe latimea ei. */
import type { CutSettings, CutSheet } from './types';

export interface SawRect { x: number; y: number; l: number; w: number }

/* `measured` = bucata dintre opritor si panza: latura ei de-a curmezisul taieturii e chiar `stop`. Cealalta (false) e dincolo
   de panza: poate fi si ea o piesa, dar cota ei NU e cea de la opritor. La indreptarea marginii amandoua sunt false. */
export type SawOff = { rect: SawRect; measured: boolean } & (
  | { kind: 'PIECE'; piece: number }       // indicele in sheet.pieces
  | { kind: 'OFFCUT'; offcut: number }     // indicele in sheet.offcuts (cota de pastrat); rect = bucata adevarata, cu marginea nedreptata pe ea
  | { kind: 'WASTE' }
);
/* o bucata care se mai taie: fasia pusa deoparte sau ce ramane pe masa */
export interface SawBoard {
  rect: SawRect;
  measured: boolean;
  pieces: number[];            // piesele din ea (indici in sheet.pieces)
  next: number;                // pasul care o ia in lucru; index + 1 = ramane la fierastrau, altfel se pune deoparte
}

export interface SawStep {
  index: number;               // acelasi cu locul in sheet.cuts: steps[i] = sheet.cuts[i]
  /* numarul de pe desenul placii (cutSheetSvg) si de pe hartie; null = taietura care nu are numar acolo (stage 0). Fara numar NU
     inseamna ca se poate sari: ultima taietura a unei fasii n-are numar, dar da cota piesei */
  number: number | null;
  stage: number;               // ca in plan: 0 = dreptarea marginii, 1 = fasii, 2 = bucati, 3 = retaieri
  phase: number;               // 1 / 2 / 3 si la taieturile cu stage 0: din ce faza fac parte
  axis: 'X' | 'Y';             // X = de-a lungul placii, la y = cut.at; Y = de-a curmezisul, la x = cut.at
  front: boolean;              // indreapta marginea din fabrica; nu da nicio cota
  stop: number | null;         // cat e intre opritor si panza; null doar la front
  hold: SawRect;               // bucata din maini, inainte de taietura
  pieces: number[];            // piesele din ea (indici in sheet.pieces)
  source: number | null;       // pasul din care a iesit bucata; null = placa intreaga
  cut: { at: number; from: number; to: number };   // at = muchia pastrata; panza sta dincolo de ea (la front: inaintea ei)
  off: SawOff[];               // ce iese de tot: 0, 1 sau 2 bucati; intai cea de la opritor
  rest: SawBoard[];            // ce se mai taie: 0, 1 sau 2 bucati; intai cea de la opritor
}

/* cotele din plan sunt rotunjite la sutime */
const EPS = 0.02;
const round = (x: number): number => Math.round(x * 100) / 100;
const inside = (a: SawRect, b: SawRect): boolean =>
  a.x >= b.x - EPS && a.y >= b.y - EPS && a.x + a.l <= b.x + b.l + EPS && a.y + a.w <= b.y + b.w + EPS;
const same = (a: SawRect, b: SawRect): boolean => inside(a, b) && inside(b, a);

/** taieturile unei placi, pe rand. Placa fara nicio taietura (o piesa cat placa) da o lista goala: vezi `sawOrder` */
export function sawSteps(sheet: CutSheet, settings: Pick<CutSettings, 'kerfMm' | 'marginMm'>): SawStep[] {
  const { kerfMm, marginMm } = settings, { pieces, offcuts, cuts } = sheet;
  const fail = (what: string): never => { throw new Error(`fierastrau: placa ${sheet.index}, ${what}`); };
  const whole: SawRect = { x: 0, y: 0, l: sheet.length, w: sheet.width };
  pieces.forEach((p, i) => { if (!inside(p, whole)) fail(`piesa ${i + 1} iese din placa`); });
  if (!cuts.length) return pieces.length === 1 && same(pieces[0], whole) ? [] : fail('piese fara taieturi');

  /* bucatile care mai au piese de scos; `source` = pasul din care au iesit */
  const live: { board: SawBoard; source: number | null }[] = [{ board: { rect: whole, measured: false, pieces: pieces.map((_, i) => i), next: 0 }, source: null }];
  const found = new Set<number>(), steps: SawStep[] = [];
  let number = 0;

  cuts.forEach((c, index) => {
    const at = `taietura ${index + 1}`;
    /* p, s = locul si marimea de-a curmezisul taieturii; o, t = de-a lungul ei */
    const [p, s, o, t] = c.axis === 'X' ? (['y', 'w', 'x', 'l'] as const) : (['x', 'l', 'y', 'w'] as const);
    const hits = live.filter(({ board: { rect: r } }) => Math.abs(r[o] - c.from) <= EPS && Math.abs(r[o] + r[t] - c.to) <= EPS && c.at > r[p] + EPS && c.at < r[p] + r[s] - EPS);
    if (hits.length !== 1) fail(`${at}: ${hits.length} bucati potrivite`);
    const { board, source } = hits[0], hold = board.rect, end = hold[p] + hold[s];
    live.splice(live.indexOf(hits[0]), 1);
    board.next = index;

    const front = c.stage === 0 && hold[p] <= EPS && Math.abs(c.at - marginMm) <= EPS;
    if (c.stage === 0 && !front && end - c.at > marginMm + EPS) fail(`${at}: nici margine, nici capat`);
    const low: SawRect = { ...hold, [s]: round((front ? c.at - kerfMm : c.at) - hold[p]) };
    const from = round(front ? c.at : c.at + kerfMm), high: SawRect = { ...hold, [p]: from, [s]: round(end - from) };

    const off: SawOff[] = [], rest: SawBoard[] = [];
    let kept = 0, stop: number | null = front ? null : low[s];
    for (const rect of [low, high]) {
      if (rect[s] <= EPS) continue;                 // panza a luat tot ce mai era
      const measured = !front && rect === low, own = board.pieces.filter((i) => inside(pieces[i], rect));
      kept += own.length;
      if (own.length === 1 && same(pieces[own[0]], rect)) {
        off.push({ kind: 'PIECE', piece: own[0], rect, measured });
        if (measured) stop = pieces[own[0]][s];     // cota intreaga din plan, fara rotunjirea locului
      } else if (own.length) {
        const again: SawBoard = { rect, measured, pieces: own, next: -1 };
        rest.push(again);
        live.push({ board: again, source: index });
      } else {
        if (measured) fail(`${at}: nicio piesa la opritor`);
        const listed = offcuts.flatMap((x, i) => (inside(x, rect) ? [i] : []));
        if (listed.length > 1) fail(`${at}: doua resturi in aceeasi bucata`);
        listed.forEach((i) => found.add(i));
        off.push(listed.length ? { kind: 'OFFCUT', offcut: listed[0], rect, measured } : { kind: 'WASTE', rect, measured });
      }
    }
    if (kept !== board.pieces.length) fail(`${at}: trece printr-o piesa`);
    steps.push({
      index, number: c.stage === 0 ? null : ++number, stage: c.stage, phase: c.stage || (c.axis === cuts[0].axis ? 1 : 2), axis: c.axis,
      front, stop, hold, pieces: board.pieces, source, cut: { at: c.at, from: c.from, to: c.to }, off, rest,
    });
  });
  if (live.length) fail(`raman ${live.reduce((n, { board }) => n + board.pieces.length, 0)} piese netaiate`);
  if (found.size !== offcuts.length) fail('un rest de pastrat nu iese din taieturi');
  return steps;
}

/** piesele placii (indici in sheet.pieces) in ordinea in care ies de la fierastrau; aceeasi pentru pagina si pentru etichete */
export function sawOrder(sheet: CutSheet, settings: Pick<CutSettings, 'kerfMm' | 'marginMm'>): number[] {
  if (!sheet.cuts.length) { sawSteps(sheet, settings); return [0]; }
  return sawSteps(sheet, settings).flatMap((s) => s.off.flatMap((o) => (o.kind === 'PIECE' ? [o.piece] : [])));
}
