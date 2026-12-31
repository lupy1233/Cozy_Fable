import type { production } from '@marketplace/pricing';
import { answerBody, applyAnswers, choicesNow, conditionPaths, fieldsNow, isGiven, isOldValue, olderRule, readWith, sameAnswer, shownValue, startValue, type Draft, type FirmRules, type Question, type QuestionField, type QuestionSample, type ReadAnswer, type RuleKey } from './registry';
import { sampleModel } from './sample-cabinet';

// Ce se schimba la corpul de proba: doua calcule ale motorului, comparate pe feluri de piese. Aici sunt doar cifre; cuvintele le
// pune pagina. Un raspuns egal cu pornirea nu are „inainte”: se arata cotele care ies din el, gasite schimband raspunsul.
type Model = production.ProductionModel;
type Part = production.ProductionPart;
export type BandWord = 'NONE' | 'FRONT' | 'FRONT_ENDS' | 'ENDS_PART' | 'TOP' | 'TOP_ENDS' | 'TOP_ENDS_PART' | 'ALL' | 'OTHER';
export type Fact =
  | { kind: 'SIZE'; sizes: string[]; cut: string[]; count: number }
  | { kind: 'BANDS'; bands: BandWord[] }
  | { kind: 'HOLES'; count: number; holes: { d: number; depth: number; through: boolean }[] }
  | { kind: 'PLACE'; at: number[] }
  | { kind: 'COUNT'; count: number };
/** `part` = felul piesei sau al feroneriei; `hole` = rostul gaurii; `from` = de unde se masoara */
export interface ChangeRow { part: string; hole?: string; from?: 'FRONT' | 'END' | 'BACK' | 'SIDE' | 'HINGE_EDGE'; before: Fact | null; after: Fact | null }

const round = (n: number): number => Math.round(n * 10) / 10;
const distinct = <T,>(list: T[]): T[] => [...new Map(list.map((x) => [JSON.stringify(x), x])).values()];
const sorted = (list: number[]): number[] => distinct(list.map(round)).sort((a, b) => a - b);

/* la plinta si la cutia de sertar, muchia care se vede e cea de sus */
const TOP_EDGE: ReadonlySet<string> = new Set(['PLINTH', 'BOX_SIDE', 'BOX_FRONT', 'BOX_BACK']);
function bandWord({ kind, frames, edges: { L1, L2, W1, W2 } }: Part): BandWord {
  /* fibra plintei e verticala: muchiile ei lungi sunt W1 si W2, iar care e sus o spune asezarea placii */
  const [front, back, a, b] = kind !== 'PLINTH' ? [L1, L2, W1, W2] : frames[0]?.u === '+Y' ? [W2, W1, L1, L2] : [W1, W2, L1, L2], ends = Number(!!a) + Number(!!b), top = TOP_EDGE.has(kind);
  if (front && back && ends === 2) return 'ALL';
  if (!back && front) return ends === 2 ? (top ? 'TOP_ENDS' : 'FRONT_ENDS') : ends === 1 ? (top ? 'TOP_ENDS_PART' : 'ENDS_PART') : top ? 'TOP' : 'FRONT';
  return front || back || ends ? 'OTHER' : 'NONE';
}
/* gaura din placa si pereche ei din cantul vecin spun acelasi lucru: se arata doar cea din placa */
const HIDDEN_HOLES = new Set<string>(['CAM_BOLT_EDGE', 'DOWEL_EDGE']);
/* feroneria numarata in cuvinte; restul se vede din gauri */
const COUNTED = ['CONFIRMAT', 'CAM', 'DOWEL', 'SEEN_JOINT', 'RAFIX', 'HINGE', 'RUNNER', 'LEG'] as const;

type Facts = Map<string, { row: Omit<ChangeRow, 'before' | 'after'>; fact: Fact }>;
function factsOf(model: Model): Facts {
  const out: Facts = new Map(), byKind = new Map<string, Part[]>();
  for (const p of model.parts) { const list = byKind.get(p.kind); if (list) list.push(p); else byKind.set(p.kind, [p]); }
  const put = (row: Omit<ChangeRow, 'before' | 'after'>, fact: Fact) => out.set([fact.kind, row.part, row.hole ?? '', row.from ?? ''].join('|'), { row, fact });
  for (const [part, list] of byKind) {
    put({ part }, { kind: 'SIZE', sizes: distinct(list.map((p) => `${round(p.length)} × ${round(p.width)}`)), cut: distinct(list.map((p) => `${round(p.cutLength)} × ${round(p.cutWidth)}`)), count: list.reduce((n, p) => n + p.perCabinet, 0) });
    if (list.some((p) => p.mat !== 'pfl')) put({ part }, { kind: 'BANDS', bands: distinct(list.map(bandWord)) });
    const holes = new Map<string, { part: Part; op: production.HoleOp }[]>();
    for (const p of list) for (const op of p.ops) if (op.kind === 'HOLE' && !HIDDEN_HOLES.has(op.purpose)) { const own = holes.get(op.purpose); if (own) own.push({ part: p, op }); else holes.set(op.purpose, [{ part: p, op }]); }
    for (const [hole, all] of holes) {
      put({ part, hole }, { kind: 'HOLES', count: all.reduce((n, x) => n + x.part.perCabinet, 0), holes: distinct(all.map(({ op }) => ({ d: round(op.d), depth: round(op.depth), through: !!op.through }))) });
      /* stanga si dreapta sunt in oglinda: locul se citeste pe o singura piesa. La picioare il spun axele lor, mai jos */
      const one = all.filter((x) => x.part === all[0]!.part && (x.op.face === 'A' || x.op.face === 'B')), front = part === 'DOOR' ? 'HINGE_EDGE' : 'FRONT';
      if (!one.length || hole === 'LEG') continue;
      put({ part, hole, from: front }, { kind: 'PLACE', at: sorted(one.map((x) => x.op.q)) });
      put({ part, hole, from: 'END' }, { kind: 'PLACE', at: sorted(one.map((x) => x.op.p)) });
    }
  }
  for (const c of model.cabinets) {
    for (const kind of COUNTED) { const count = c.hardware.filter((h) => h.kind === kind).length; if (count) put({ part: kind }, { kind: 'COUNT', count }); }
    const legs = c.hardware.filter((h) => h.kind === 'LEG').map((h) => h.position);
    if (legs.length) {
      put({ part: 'LEG', from: 'FRONT' }, { kind: 'PLACE', at: [round(c.D / 2 - Math.max(...legs.map((p) => p[2])))] });
      put({ part: 'LEG', from: 'BACK' }, { kind: 'PLACE', at: [round(c.D / 2 + Math.min(...legs.map((p) => p[2])))] });
      put({ part: 'LEG', from: 'SIDE' }, { kind: 'PLACE', at: [round(c.W / 2 + Math.min(...legs.map((p) => p[0])))] });
    }
    /* plinta din profil nu e o placa: se vad bucatile ei, cu tot cu cele intoarse */
    if (c.plinthProfile) { const mm = distinct(c.plinthProfile.pieces.map((p) => String(round(p.mm)))); put({ part: 'PLINTH' }, { kind: 'SIZE', sizes: mm, cut: mm, count: c.plinthProfile.pieces.length }); }
    const plinth = model.parts.find((p) => p.kind === 'PLINTH' && p.position === 'FRONT')?.frames[0];
    /* fata plintei, fata de fata corpului: placa sta in picioare, cu normala spre fata sau spre spate */
    if (plinth) put({ part: 'PLINTH', from: 'FRONT' }, { kind: 'PLACE', at: [round(c.D / 2 - (plinth.n === '+Z' ? plinth.origin[2] + (model.parts.find((p) => p.kind === 'PLINTH')?.thickness ?? 0) : plinth.origin[2]))] });
  }
  return out;
}

const ORDER: Fact['kind'][] = ['SIZE', 'BANDS', 'HOLES', 'PLACE', 'COUNT'];
/* numarul de balamale si gaurile lor spun acelasi lucru: randul cu gauri ajunge */
const TOLD_BY: Record<string, string> = { HINGE: 'HINGE_CUP', LEG: 'LEG', RUNNER: 'RUNNER', RAFIX: 'RAFIX_HOUSING', SEEN_JOINT: 'SEEN_CUP' };
export function changesOf(before: Model, after: Model): ChangeRow[] {
  const a = factsOf(before), b = factsOf(after), rows: { kind: Fact['kind']; row: ChangeRow }[] = [];
  for (const key of new Set([...a.keys(), ...b.keys()])) {
    const x = a.get(key), y = b.get(key);
    if (JSON.stringify(x?.fact) === JSON.stringify(y?.fact)) continue;
    rows.push({ kind: (y ?? x)!.fact.kind, row: { ...(y ?? x)!.row, before: x?.fact ?? null, after: y?.fact ?? null } });
  }
  const whole = new Set(rows.filter((r) => r.kind === 'SIZE' && (!r.row.before || !r.row.after)).map((r) => r.row.part));
  const drilled = new Set(rows.filter((r) => r.kind === 'HOLES').map((r) => `${r.row.part}|${r.row.hole}`)), purposes = new Set(rows.filter((r) => r.kind === 'HOLES').map((r) => r.row.hole));
  return rows
    .filter(({ kind, row }) => {
      if (kind === 'SIZE') return true;
      /* o piesa aparuta sau disparuta: randul ei spune tot */
      if (whole.has(row.part)) return false;
      if (kind === 'PLACE') return !!row.before && !!row.after && !drilled.has(`${row.part}|${row.hole}`);
      return kind !== 'COUNT' || !purposes.has(TOLD_BY[row.part]);
    })
    .sort((x, y) => ORDER.indexOf(x.kind) - ORDER.indexOf(y.kind))
    .map((r) => r.row);
}

/* ------------------------------ proba unui raspuns ------------------------------ */
export interface SampleChange {
  sample: QuestionSample;
  /** CHANGED = fata de cum lucreaza firma acum (cat timp nu a raspuns, fata de pornire); SAME = raspunsul e chiar cel de acum: conteaza
      doar `after`, iar lipsa lui inseamna „fara” */
  mode: 'CHANGED' | 'SAME';
  rows: ChangeRow[];
}
/* cu ce se compara un raspuns egal cu pornirea: o alta valoare posibila, oricare la care se vede ceva */
function otherValues(f: QuestionField, value: unknown, read: ReadAnswer): unknown[] {
  switch (f.kind) {
    case 'CHOICE': return choicesNow(f, read).filter((c) => c !== value);
    case 'SWITCH': return [!value];
    case 'NUMBER': { const [min, max] = f.limits ?? [0, 0], n = Number(value); return distinct([Math.min(max, n + Math.max(1, (max - min) / 10)), min, max]).filter((v) => v !== n); }
    case 'NUMBERS': return [[f.limits?.[0] ?? 0]];
    case 'HINGES': return [(value as { maxHeightMm: number | null; hinges: number }[]).map((r) => ({ ...r, hinges: r.hinges + 1 }))];
    default: return [];
  }
}
/** ce se vede pe corpurile de proba ale intrebarii; null = nimic pe niciunul */
export function sampleChange(firm: FirmRules, q: Question, draft: Draft, advanced: Record<string, unknown> = {}): SampleChange | null {
  const read = readWith(firm, draft), fields = fieldsNow(q, read);
  /* intrebarea conteaza doar la o alegere (de ex. glisiera ascunsa): proba o are, chiar daca firma n-a raspuns inca la ea */
  const stored = conditionPaths(q.when).reduce((s, path) => applyAnswers(s, oneRule(path, shownValue(firm, path))), firm.stored as Record<string, unknown>);
  /* pornirea e fara regulile mai vechi ale intrebarii (prinderea fortata, grila de 32), chiar daca firma le are inca */
  const older = q.paths.flatMap((p) => olderRule(firm, p)?.path ?? []);
  const run = (sample: QuestionSample, answer: ReadAnswer, fromStart = false) => {
    const { production: said, unset = [] } = answerBody(firm, q, answer);
    return sampleModel(sample, applyAnswers(stored, { production: said, unset: fromStart ? [...unset, ...older] : unset }), advanced);
  };
  /* raspunsul pe care firma il are deja, aici, in „Avansat” sau in fila cu toate cotele */
  const own = older.length > 0 || q.paths.some((p) => isGiven(firm, p) || isOldValue(firm, p));
  const start = (p: RuleKey) => startValue(p, firm.construction), same = fields.every((f) => sameAnswer(read(f.path), own ? shownValue(firm, f.path) : start(f.path)));
  for (const sample of q.samples) {
    const after = run(sample, read);
    if (!after) continue;
    if (!same) {
      const before = own ? sampleModel(sample, stored, advanced) : run(sample, (p) => (q.paths.includes(p) ? start(p) : read(p)), true), rows = before ? changesOf(before, after) : [];
      if (rows.length) return { sample, mode: 'CHANGED', rows };
      continue;
    }
    for (const f of fields) for (const value of otherValues(f, read(f.path), read)) {
      const other = run(sample, (p) => (p === f.path ? value : read(p))), rows = other ? changesOf(other, after) : [];
      /* intai ce are corpul, apoi ce nu are */
      if (rows.length) return { sample, mode: 'SAME', rows: [...rows.filter((r) => r.after), ...rows.filter((r) => !r.after)] };
    }
  }
  return null;
}
const oneRule = (path: string, value: unknown) => ({ production: path.split('.').reduceRight<unknown>((v, k) => ({ [k]: v }), value) as Record<string, unknown> });
