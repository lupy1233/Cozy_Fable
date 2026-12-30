import { production } from '@marketplace/pricing';
import type { ProductionStation } from '@/stores/quoting-workspace-store';
import { programPlan, type ProgramPlan } from './production-files';
import { boardNo, cabinetChoices, cabinetRooms, doorPlace, isAssumed, issueGroups, pieceCount, RULE_ISSUES, type Cabinet, type Issue, type IssueGroup, type Part, type ProductionIndex } from './production-model';

// docs/23 — fluxul de lucru: ce e de hotarat inainte de taiere, cele sapte statii si ce fapte arata fiecare. Totul iese din
// raspunsul de productie (nimic salvat, nicio bifa): aceeasi intrare, aceeasi pagina. Functii pure, testate separat.

/** un calcul greu se face o singura data pe raspuns, oricate locuri din pagina il cer */
function once<T>(make: (index: ProductionIndex) => T): (index: ProductionIndex) => T {
  const known = new WeakMap<ProductionIndex, { value: T }>();
  return (index) => {
    let hit = known.get(index);
    if (!hit) {
      hit = { value: make(index) };
      known.set(index, hit);
    }
    return hit.value;
  };
}

/* ------------------------------ felul avertizarilor ------------------------------ */
/** decide = cota buna nu se stie inca; size = se stie, dar planul are piesa din oferta; cut / drill = de verificat inainte de
    acel lucru; done = planul are deja cota buna; fit = se rezolva la montaj */
export type WarnGroup = 'decide' | 'size' | 'cut' | 'drill' | 'done' | 'fit';
export const WARN_GROUPS: readonly WarnGroup[] = ['decide', 'size', 'cut', 'drill', 'done', 'fit'];
export const ISSUE_GROUPS: Readonly<Record<WarnGroup, readonly string[]>> = {
  decide: ['BOX_SYSTEM_TEMPLATE', 'SLIDING_DIVIDER_DEPTH', 'DRAWER_BOX_DEEP', 'DRAWER_BOX_TIGHT', 'RUNNER_BOX_SIDES', 'RUNNER_OTHER_BOX'],
  size: ['BOX_SYSTEM_SIZES', 'BOX_SYSTEM_BOARDS', 'RUNNER_BOX_WIDTH', 'RUNNER_BOX_DEPTH', 'SLIDING_SHELF_DEPTH'],
  cut: [
    // primul: usa fara placa la balamale e o greseala de constructie, nu un amanunt (constatarea F19 a tamplarului)
    'HINGE_NO_PANEL', 'DISHWASHER_PLACE', 'FRIDGE_FRONTS', 'TALL_TO_RAISE', 'TALLER_THAN_ROOM', 'BOARDS_OVERLAP', 'CORNER_INVALID', 'NICHE_AT_BOTTOM', 'NICHE_AT_TOP', 'NICHE_WITH_DRAWERS', 'SHELVES_NO_ROOM', 'SHORT_DIVIDER', 'SLIDING_TRACK_SUPPORT',
    'DRAWER_BOX_JOINT_SIZE', 'RUNNER_ARTICLE_MISMATCH', 'RUNNER_CODE_MISSING', 'HINGE_THIN_DOOR', 'RUNNER_NO_ROOM', 'PART_BAND_SMALL',
  ],
  drill: [
    'HANDLE_NO_ROOM', 'HINGE_OVERLAY', 'HINGES_DIFFER', 'HOLES_CLOSE', 'HOLE_DEPTH_CUT', 'RUNNER_LENGTH', 'SHELF_PIN_NO_ROOM',
    // ce nu incape in masina firmei sau pentru ce nu are burghiu
    'PART_DRILL_SMALL', 'PART_DRILL_BIG', 'DRILL_BIT_MISSING', 'EDGE_BIT_MISSING', 'EDGE_HOLE_DEEP',
  ],
  done: ['DRAWER_BOTTOM_SIZE', 'CORNER_DOORS_CUT', 'CORNER_PLINTH_CUT', 'SLIDING_DOOR_CUT'],
  // LEG_MOVED si SHELF_ROW_MOVED sunt stiri: firma a cerut o cota, iar aici piciorul sau suportul sta in alt loc
  fit: ['HINGE_NO_ROOM', 'JOINT_NO_ROOM', 'LEG_NO_ROOM', 'LEG_MOVED', 'RAIL_NO_ROOM', 'SHELF_ON_HINGE', 'SHELF_ROW_MOVED', 'SHELF_UNSUPPORTED', 'THIN_BOARD_JOINT'],
};
const GROUP_OF = new Map(WARN_GROUPS.flatMap((g) => ISSUE_GROUPS[g].map((code) => [code, g] as const)));
/** un cod pe care pagina nu il stie se verifica inainte de taiere: grupa cea mai sigura */
export const issueGroupOf = (code: string): WarnGroup => GROUP_OF.get(code) ?? 'cut';

/* ------------------------------ ce piese atinge un mesaj ------------------------------ */
// patru coduri spun ceva despre cota, dar planul e deja bun, deci motorul nu le leaga de piese: se iau dupa felul placii
const PARTS_BY_KIND: Readonly<Record<string, production.BoardKind>> = {
  DRAWER_BOTTOM_SIZE: 'BOX_BOTTOM',
  CORNER_DOORS_CUT: 'DOOR',
  SLIDING_DOOR_CUT: 'SLIDING_DOOR',
  CORNER_PLINTH_CUT: 'PLINTH',
};
/** piesele despre care vorbeste mesajul, ca legatura sa ajunga chiar la ele; gol = corpul intreg */
export function partsOfIssue(index: ProductionIndex, issue: Issue): Part[] {
  const own = issue.partId ? index.parts.get(issue.partId) : undefined;
  if (own) return [own];
  const cabinet = issue.cabinetId ? index.cabinets.get(issue.cabinetId) : undefined;
  if (!cabinet) return [];
  const no = Number(issue.params?.door);
  if (no >= 1) {
    const code = doorPlace(cabinet, no - 1).code;
    const door = code ? index.parts.get(code) : undefined;
    if (door) return [door];
  }
  const parts = index.partsOf(cabinet.id);
  if (issue.severity !== 'INFO') {
    // o eroare a corpului opreste toate piesele lui: legatura duce la corp, nu la prima piesa din lista
    if (issue.severity === 'ERROR') return [];
    const marked = parts.filter((p) => index.cutIssues(p.id).includes(issue));
    if (marked.length) return marked;
  }
  const kind = PARTS_BY_KIND[issue.code];
  return kind ? parts.filter((p) => p.kind === kind) : [];
}

/** piesele care asteapta: cele oprite de o eroare (a lor, a corpului sau a proiectului) sau cele a caror cota nu se stie inca */
function heldBy(index: ProductionIndex, issue: Issue): Part[] {
  if (issue.severity !== 'ERROR') return partsOfIssue(index, issue);
  return index.dto.model.parts.filter((p) => index.cutIssues(p.id).includes(issue));
}

/** placile din plan (cu tot cu cele repetate) pe care sta macar una dintre piese */
export function boardsWith(index: ProductionIndex, ids: ReadonlySet<string>): number {
  let n = 0;
  for (const m of index.dto.plan.materials) for (const s of m.sheets) if (s.pieces.some((p) => ids.has(p.partId))) n += s.repeat;
  return n;
}
/** placile din plan pe care sta o piesa: `sheets` = cheile asezarilor (cu ele se deschide placa), `numbers` = numerele de aratat,
    ca pe etichete, `boards` = cate placi sunt, cu tot cu cele taiate la fel */
export function sheetsOfPart(index: ProductionIndex, partId: string): { materialId: string; sheets: number[]; numbers: string[]; boards: number }[] {
  return index.dto.plan.materials.flatMap((m) => {
    const own = m.sheets.filter((s) => s.pieces.some((p) => p.partId === partId));
    return own.length ? [{ materialId: m.materialId, sheets: own.map((s) => s.index), numbers: own.map((s) => boardNo(m, s)), boards: own.reduce((n, s) => n + s.repeat, 0) }] : [];
  });
}

/* ------------------------------ hotararile ------------------------------ */
export type Topic = 'sliding' | 'drawers' | 'holes' | 'part';
export function topicOf(code: string): Topic {
  if (code.startsWith('SLIDING_')) return 'sliding';
  if (/^(BOX_|RUNNER_|DRAWER_)/.test(code)) return 'drawers';
  if (/^(HOLE|JOINT_|HINGE|CONFIRMAT_)/.test(code)) return 'holes';
  return 'part';
}
export type IssueRow = IssueGroup['rows'][number];
export interface DecisionLine { code: string; severity: Issue['severity']; row: IssueRow }
export interface Decision {
  topic: Topic;
  lines: DecisionLine[];
  cabinets: Cabinet[];
  parts: Part[];
  /** cate placi din plan si cate bucati asteapta raspunsul */
  boards: number;
  pieces: number;
}
export interface Decisions {
  list: Decision[];
  boards: number;
  pieces: number;
  held: ReadonlySet<string>;
}

/** ce trebuie sa hotarasca firma inainte ca planul sa fie bun: erorile si avertizarile a caror cota buna nu se stie. Cele
    cu cota stiuta (grupa `size`) nu intra aici: raman si dupa ce firma a ales, deci pasul 1 nu s-ar incheia niciodata.
    Piesele care nu incap pe placa (index.tooBig) se adauga in decisionsOf: motorul nu are un cod pentru ele */
export const isDecision = (i: Issue): boolean => i.severity === 'ERROR' || (i.severity === 'WARN' && issueGroupOf(i.code) === 'decide');

export const decisionsOf = once((index): Decisions => {
  const open = [...index.dto.model.issues.filter(isDecision), ...index.tooBig];
  const byTopic = new Map<Topic, Decision & { ids: Set<string> }>();
  const cardOf = (topic: Topic) => {
    let card = byTopic.get(topic);
    if (!card) {
      card = { topic, lines: [], cabinets: [], parts: [], boards: 0, pieces: 0, ids: new Set() };
      byTopic.set(topic, card);
    }
    return card;
  };
  // erorile intai: si cardurile, si randurile din ele vin in ordinea asta (issueGroups le pune asa)
  for (const g of issueGroups(open)) for (const row of g.rows) cardOf(topicOf(g.code)).lines.push({ code: g.code, severity: g.severity, row });
  for (const issue of open) {
    const card = cardOf(topicOf(issue.code));
    const cabinet = issue.cabinetId ? index.cabinets.get(issue.cabinetId) : undefined;
    if (cabinet && !card.cabinets.includes(cabinet)) card.cabinets.push(cabinet);
    for (const p of heldBy(index, issue)) card.ids.add(p.id);
  }
  const partsIn = (ids: ReadonlySet<string>) => index.dto.model.parts.filter((p) => ids.has(p.id));
  const list = [...byTopic.values()].map(({ ids, ...card }): Decision => {
    const parts = partsIn(ids);
    return { ...card, parts, boards: boardsWith(index, ids), pieces: pieceCount(parts) };
  });
  const held = new Set(list.flatMap((d) => d.parts.map((p) => p.id)));
  return { list, boards: boardsWith(index, held), pieces: pieceCount(partsIn(held)), held };
});

/* ------------------------------ unde se rezolva un mesaj ------------------------------ */
export type RuleGroupKey = 'joinery' | 'shelves' | 'hinges' | 'sliding' | 'runners' | 'handles' | 'railsLegs' | 'files';
export type Fix =
  /** o regula a firmei; `advanced` = o regula a pretului, deci schimba si oferta */
  | { at: 'rules'; tab: 'production' | 'advanced'; group: RuleGroupKey | null; word: 'size' | 'system' | 'rule' | 'answer'; question?: string }
  /** partea balamalelor, chiar in pagina asta */
  | { at: 'hinges' }
  /** corpul, in spatiul de lucru */
  | { at: 'project' };

const RULE_GROUP: Readonly<Record<string, RuleGroupKey>> = {
  BOX_SYSTEM_TEMPLATE: 'runners', DRAWER_BOX_JOINT: 'joinery', RUNNER_TEMPLATE: 'runners', HANDLE_TEMPLATE: 'handles', HANDLE_NO_ROOM: 'handles', SLIDING_DOOR_SIZE: 'sliding', HINGE_SCREW_TEMPLATE: 'hinges', LEG_TEMPLATE: 'railsLegs', SEEN_JOINT_OPEN: 'joinery', RUNNER_ARTICLE_MISMATCH: 'runners',
  CONFIRMAT_LOOSE: 'joinery', RUNNER_OTHER_BOX: 'runners',
};
/** mesajele care pleaca daca firma raspunde la o anume intrebare din „Cum lucrează firma”: butonul duce chiar la ea */
export const ISSUE_QUESTION: Readonly<Record<string, string>> = {
  DRAWER_BOX_JOINT: 'drawers.boxJoint', RUNNER_TEMPLATE: 'drawers.runnerHoles', HINGE_SCREW_TEMPLATE: 'hinges.fix', LEG_TEMPLATE: 'legs.holes', SEEN_JOINT_OPEN: 'joints.visible', RUNNER_ARTICLE_MISMATCH: 'drawers.kind',
  CONFIRMAT_LOOSE: 'joints.euroHoles', RUNNER_OTHER_BOX: 'drawers.runner', RUNNER_BOX_WIDTH: 'drawers.boxSizes',
};
/** limitele masinii pe care firma nu le-a spus inca */
export const MACHINE_QUESTION: Readonly<Record<string, string>> = {
  PART_BAND_SMALL: 'machine.minPartMm', PART_DRILL_SMALL: 'machine.minPartMm', PART_DRILL_BIG: 'machine.maxDrillMm', DRILL_BIT_MISSING: 'machine.bits', EDGE_BIT_MISSING: 'machine.bits', EDGE_HOLE_DEEP: 'machine.depths',
};
const PURPOSE_GROUP: Readonly<Partial<Record<production.HolePurpose, RuleGroupKey>>> = {
  SHELF_PIN: 'shelves', HINGE_CUP: 'hinges', HINGE_SCREW: 'hinges', HINGE_PLATE: 'hinges', RUNNER: 'runners', HANDLE: 'handles', RAIL: 'railsLegs', LEG: 'railsLegs',
};
/** o gaura prea adanca: grupa de reguli dupa la ce foloseste gaura */
function groupOfHole(index: ProductionIndex, issue: Issue): RuleGroupKey {
  const part = issue.partId ? index.parts.get(issue.partId) : undefined;
  const op = part?.ops.find((o) => o.kind === 'HOLE' && o.d === Number(issue.params?.d) && o.depth === Number(issue.params?.depth));
  return (op?.kind === 'HOLE' && PURPOSE_GROUP[op.purpose]) || 'joinery';
}

export function fixOf(index: ProductionIndex, issue: Issue): Fix {
  if (issue.code === 'SLIDING_DIVIDER_DEPTH') return { at: 'rules', tab: 'advanced', group: null, word: 'rule' };
  const unsaid = isAssumed(issue) ? MACHINE_QUESTION[issue.code] : undefined;
  if (unsaid) return { at: 'rules', tab: 'production', group: null, word: 'answer', question: unsaid };
  const question = index.dto.construction ? ISSUE_QUESTION[issue.code] : undefined;
  if (question) return { at: 'rules', tab: 'production', group: RULE_GROUP[issue.code] ?? null, word: 'answer', question };
  if (RULE_ISSUES.has(issue.code)) {
    const word = issue.code === 'SLIDING_DOOR_SIZE' ? 'size' : issue.code === 'BOX_SYSTEM_TEMPLATE' ? 'system' : 'rule';
    return { at: 'rules', tab: 'production', group: RULE_GROUP[issue.code] ?? groupOfHole(index, issue), word };
  }
  if (issue.code === 'HINGE_NO_PANEL') {
    const cabinet = issue.cabinetId ? index.cabinets.get(issue.cabinetId) : undefined;
    if (cabinet && cabinetChoices(cabinet, {})?.hinges.length) return { at: 'hinges' };
  }
  return { at: 'project' };
}
export const rulesHref = (fix: Extract<Fix, { at: 'rules' }>): string =>
  fix.question ? `/quoting/rules/how-we-work?q=${fix.question}` : `/quoting/rules?tab=${fix.tab}${fix.group ? `&group=${fix.group}` : ''}`;

/* ------------------------------ statiile ------------------------------ */
export const programsOnce = once((index): ProgramPlan => programPlan(index));

/** corpurile inalte se prind de perete, ca sa nu se rastoarne: aceeasi regula ca in pasii montajului (steps.ts, FIX_TO_WALL),
    cu inaltimea de la podea; firma poate cere alta, iar dupa regulile ei de constructie (`own`) orice corp din camera copilului. Fronturile singure si produsele cumparate sunt CUT_ONLY, deci nu intra;
    nici biroul, care are cadrul lui */
export const isTall = (c: Cabinet, { hand }: Pick<production.ProductionRules, 'hand'>, own = false): boolean =>
  c.support !== 'CUT_ONLY' && c.shape !== 'masa' && production.fixedToWall(c, hand, own);

const EDGES = ['L1', 'L2', 'W1', 'W2'] as const;
/** ce scrie pe fiecare statie; sumele de comandat si de cantuit sunt cele din motor (orderList, edgeTotals) */
export interface FlowFacts {
  boards: number | null;
  /** bucatile de pe placi, nu toate piesele proiectului: cele cerute gata facute si cele care nu incap nu se taie */
  pieces: number;
  cutLengthM: number;
  /** bucati care se taie la alta cota (sau din alta placa) decat in plan */
  otherwise: number;
  /** bucati care nu se taie din placa (sticla, MDF vopsit): se cer gata facute */
  readyMade: number;
  edge: { metres: number; pieces: number; edges: number };
  drill: { programs: number; pieces: number; /** coduri cu gauri, oprite de o eroare */ left: number };
  cabinets: number;
  byHand: number;
  rooms: number;
  wall: number;
  tall: number;
}
export const flowFacts = once((index): FlowFacts => {
  const { model, plan } = index.dto;
  const programs = programsOnce(index);
  const count = (list: readonly Cabinet[]) => list.reduce((s, c) => s + c.quantity, 0);
  const bands = production.edgeTotals(model);
  const fromSheet = new Set(model.materials.filter((m) => m.sheet !== null).map((m) => m.id));
  return {
    boards: index.totals.boards,
    pieces: plan.materials.reduce((s, m) => s + m.pieceCount, 0),
    cutLengthM: plan.materials.reduce((s, m) => s + m.cutLengthM, 0),
    otherwise: pieceCount(model.parts.filter((p) => index.otherSizes.has(p.id))),
    readyMade: pieceCount(model.parts.filter((p) => p.materialId === null || !fromSheet.has(p.materialId))),
    edge: { metres: bands.reduce((s, b) => s + b.metres, 0), edges: bands.reduce((s, b) => s + b.edges, 0), pieces: pieceCount(model.parts.filter((p) => EDGES.some((k) => p.edges[k] !== ''))) },
    drill: { programs: programs.programs, pieces: programs.pieces, left: programs.left.length },
    cabinets: index.totals.cabinets,
    byHand: count(model.cabinets.filter((c) => c.support !== 'FULL' && index.stateOf(c.id) !== 'BOUGHT')),
    rooms: cabinetRooms(index, '', false).length,
    wall: count(model.cabinets.filter((c) => c.suspended)),
    tall: count(model.cabinets.filter((c) => isTall(c, index.dto.rules, !!index.dto.construction))),
  };
});

/** DECIDE = ceva de hotarat (statia 1); WAIT = dupa ce se hotaraste; DRAFT = nimic deschis, dar versiunea nu e inghetata;
    READY = gata de lucru; PART = gata, dar o parte se face manual; NONE = nu e nimic de facut aici */
export type StationState = 'DECIDE' | 'WAIT' | 'DRAFT' | 'READY' | 'PART' | 'NONE';
export interface Station { id: ProductionStation; no: number; state: StationState }

/** programele facute pentru placa fara cant cer gaurirea inaintea cantului */
export const stationOrder = (rules: Pick<production.ProductionRules, 'files'>): ProductionStation[] =>
  rules.files.programSize === 'CUT' ? ['check', 'order', 'cut', 'drill', 'edge', 'assemble', 'deliver'] : ['check', 'order', 'cut', 'edge', 'drill', 'assemble', 'deliver'];

export const stationsOf = once((index): Station[] => {
  const facts = flowFacts(index);
  const open = decisionsOf(index).list.length > 0;
  const draft = index.dto.source === 'DRAFT';
  const nothing: Partial<Record<ProductionStation, boolean>> = {
    cut: !index.dto.plan.materials.some((m) => m.sheetCount > 0),
    edge: facts.edge.edges === 0,
    drill: facts.drill.programs + facts.drill.left === 0,
  };
  const partly: Partial<Record<ProductionStation, boolean>> = { cut: facts.otherwise > 0, drill: facts.drill.left > 0, assemble: facts.byHand > 0 };
  return stationOrder(index.dto.rules).map((id, i): Station => {
    const state: StationState = id === 'check'
      ? open ? 'DECIDE' : draft ? 'DRAFT' : 'READY'
      : nothing[id] ? 'NONE' : open ? 'WAIT' : draft ? 'DRAFT' : partly[id] ? 'PART' : 'READY';
    return { id, no: i + 1, state };
  });
});

/** statia cu singurul buton principal: intai hotararile si inghetarea (statia 1), apoi lucrul, de unde a ramas omul */
export function currentStation(index: ProductionIndex, last?: { station: ProductionStation; fingerprint: string }): ProductionStation {
  const stations = stationsOf(index);
  if (stations[0].state !== 'READY') return 'check';
  const left = last && last.fingerprint === index.dto.fingerprint ? stations.find((s) => s.id === last.station && s.id !== 'check' && s.state !== 'NONE') : undefined;
  return left?.id ?? 'order';
}

/** hotararile care nu mai sunt dupa un calcul nou (pentru „Rezolvat: …”); o versiune aleasa in locul ciornei nu rezolva nimic */
export function solvedSince(before: ProductionIndex, now: ProductionIndex): Decision[] {
  if (before.dto.source !== now.dto.source || before.dto.versionNo !== now.dto.versionNo) return [];
  const open = new Set(decisionsOf(now).list.map((d) => d.topic));
  return decisionsOf(before).list.filter((d) => !open.has(d.topic) && d.cabinets.every((c) => now.cabinets.has(c.id)));
}
