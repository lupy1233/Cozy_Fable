import { production } from '@marketplace/pricing';

// docs/23 — ce arata pagina Productie, scos o singura data din raspunsul serverului: piesele pe corp, starea fiecarui corp,
// piesele fara fisier pentru masina si programele de gaurire. Functii pure (fara React), testate separat.

export type Part = production.ProductionPart;
export type Cabinet = production.ProductionCabinet;
export type Issue = production.ProductionIssue;
export type Program = production.CncProgram;
/** BOUGHT = produs cumparat gata (canapea, lavoar): nu are nicio piesa de taiat sau de gaurit */
export type CabinetState = 'READY' | 'WARN' | 'ERROR' | 'CUT_ONLY' | 'BOUGHT';
/** piesa nu se taie asa cum e desenata: are o eroare, sau se taie la alta cota (din alta placa) */
export type CutMark = 'ERROR' | 'WARN';

export interface HoleCounts {
  total: number;
  face: number;
  edge: number;
  grooves: number;
}

export interface ProductionTotals {
  cabinets: number;
  pieces: number;
  holes: number;
  // null = planul de debitare nu e facut (nu se arata „0 placi”)
  boards: number | null;
  errors: number;
  warnings: number;
}

export interface ProductionIndex {
  dto: production.ProductionDto;
  cabinets: Map<string, Cabinet>;
  parts: Map<string, Part>;
  partsOf: (cabinetId: string) => Part[];
  issuesOf: (cabinetId: string) => Issue[];
  issuesOfPart: (partId: string) => Issue[];
  stateOf: (cabinetId: string) => CabinetState;
  /** erorile care opresc fisierele de masina ale piesei (gol = are voie) */
  blockers: (partId: string) => Issue[];
  /** programele piesei, cu regulile firmei: aceleasi in desen, in tabel si in fisiere */
  programsOf: (partId: string) => Program[];
  /** felul placii cu numele dat (parametrii avertizarilor au nume, nu coduri) */
  kindOfName: (name: string) => production.BoardKind | undefined;
  /** piesele care se taie la alta cota decat cea din lista, cu ce scrie la „Observații” */
  otherSizes: Map<string, string[]>;
  cutMark: (partId: string) => CutMark | null;
  /** la firma cu regulile ei: piesa se taie la alta cota decat in plan, deci nu are inca program si nici desen de gaurit
      (gaurile masurate pe placa din plan ar iesi gresite) */
  held: (partId: string) => boolean;
  /** de ce nu se taie asa: erorile piesei si avertizarile care ii ating cota (gol = se taie cum e desenata) */
  cutIssues: (partId: string) => Issue[];
  /** piesele care nu incap pe placa materialului lor: lipsesc din planul de debitare, iar motorul nu scrie nimic despre ele. Nu sunt mereu
      mai mari decat ea: din placa se taie marginea, iar piesa cu fibra nu se intoarce */
  tooBig: Issue[];
  /** corpurile cu aparat, la firma cu regulile ei: nisa e scrisa de mana, deci raman provizorii pana o verifica omul pe fisa
      aparatului. Motorul o spune doar pe hartie; pe pagina e o avertizare ca oricare alta */
  provisional: Issue[];
  totals: ProductionTotals;
}

export function holeCounts(part: Pick<Part, 'ops'>): HoleCounts {
  let face = 0;
  let edge = 0;
  let grooves = 0;
  for (const o of part.ops) {
    if (o.kind === 'GROOVE') grooves += 1;
    else if (o.face === 'A' || o.face === 'B') face += 1;
    else edge += 1;
  }
  return { total: face + edge, face, edge, grooves };
}

/** bucatile adevarate ale unor piese: un cod poate insemna doua usi la fel */
export const pieceCount = (parts: readonly Pick<Part, 'quantity'>[]): number => parts.reduce((s, p) => s + p.quantity, 0);

const EMPTY_PARTS: Part[] = [];
const EMPTY_ISSUES: Issue[] = [];
const push = <K, V>(map: Map<K, V[]>, key: K, value: V) => {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
};

export function productionIndex(dto: production.ProductionDto): ProductionIndex {
  const { model, plan } = dto;
  const cabinets = new Map(model.cabinets.map((c) => [c.id, c]));
  const parts = new Map(model.parts.map((p) => [p.id, p]));
  const byCabinet = new Map<string, Part[]>();
  for (const p of model.parts) push(byCabinet, p.cabinetId, p);
  const issuesByCabinet = new Map<string, Issue[]>();
  const issuesByPart = new Map<string, Issue[]>();
  // o eroare fara piesa opreste tot corpul; una fara corp opreste tot proiectul (nu stim ce atinge)
  const cabinetErrors = new Map<string, Issue[]>();
  const projectErrors: Issue[] = [];
  for (const i of model.issues) {
    if (i.cabinetId) push(issuesByCabinet, i.cabinetId, i);
    if (i.partId) push(issuesByPart, i.partId, i);
    if (i.severity !== 'ERROR' || i.partId) continue;
    if (i.cabinetId) push(cabinetErrors, i.cabinetId, i);
    else projectErrors.push(i);
  }
  // cine e oprit hotaraste motorul (aceeasi regula ca pe fise si pe etichete); aici se aduna doar motivele
  const blocked = production.blockedParts(model);
  // o piesa oprita deja de o eroare nu se mai spune o data. Mesajul e corpul ei, ca piesele aceluiasi corp sa stea pe un singur
  // rand (issueGroups aduna mesajele la fel); pe ecran ajunge textul din `pageIssues`, niciodata mesajul
  const tooBig = plan.materials.flatMap((m) =>
    m.unplaced.flatMap((u): Issue[] => {
      const p = parts.get(u.partId);
      return p && !blocked.has(p.id) ? [{ code: 'PART_TOO_BIG', severity: 'WARN', ...(p.cabinetId ? { cabinetId: p.cabinetId } : {}), cabinetNo: p.cabinetNo, partId: p.id, message: p.cabinetId }] : [];
    }),
  );
  // se spune si pe pagina piesei, unde duce apasarea pe codul ei
  for (const i of tooBig) push(issuesByPart, i.partId!, i);
  const provisional = model.cabinets.flatMap((c): Issue[] => {
    const niche = production.nicheSize(c);
    return niche ? [{ code: 'NICHE_UNCHECKED', severity: 'WARN', cabinetId: c.id, cabinetNo: c.no, params: { ...niche }, message: `Corp provizoriu: ${production.NICHE_CHECK}. Aici nișa are ${niche.w} × ${niche.h} mm.` }] : [];
  });
  const programs = new Map<string, Program[]>();
  const programsOf = (partId: string): Program[] => {
    const known = programs.get(partId);
    if (known) return known;
    const part = parts.get(partId);
    const list = part ? production.programsFor(part, dto.rules.files) : [];
    programs.set(partId, list);
    return list;
  };
  const blockers = (partId: string): Issue[] => {
    const part = parts.get(partId);
    if (!part || !blocked.has(partId)) return EMPTY_ISSUES;
    const own = (issuesByPart.get(partId) ?? EMPTY_ISSUES).filter((i) => i.severity === 'ERROR');
    const cabinet = cabinetErrors.get(part.cabinetId) ?? EMPTY_ISSUES;
    return [...own, ...cabinet, ...projectErrors];
  };
  const stateOf = (cabinetId: string): CabinetState => {
    const list = issuesByCabinet.get(cabinetId) ?? EMPTY_ISSUES;
    if (list.some((i) => i.severity === 'ERROR')) return 'ERROR';
    if (!byCabinet.has(cabinetId)) return 'BOUGHT';
    const c = cabinets.get(cabinetId);
    if (c?.support === 'CUT_ONLY') return 'CUT_ONLY';
    if (c?.support === 'PARTIAL' || c?.niche || list.some((i) => i.severity === 'WARN') || tooBig.some((i) => i.cabinetId === cabinetId)) return 'WARN';
    return 'READY';
  };
  const kinds = new Map(model.parts.map((p) => [p.name, p.kind]));
  const otherSizes = new Map<string, string[]>();
  for (const line of production.cutLines(model)) for (const n of line.notes) for (const id of n.parts) push(otherSizes, id, n.text);
  // avertizarile despre cota sunt ale corpului, iar ce placi ating stie doar motorul: i se da cate una pe rand. Rar si doar
  // la cerere (o piesa aleasa), deci se tine minte pe piesa
  const sizeIssues = new Map<string, Issue[]>();
  const sizeIssuesOf = (part: Part): Issue[] => {
    const known = sizeIssues.get(part.id);
    if (known) return known;
    const list = !otherSizes.has(part.id)
      ? EMPTY_ISSUES
      : // si o eroare a altei piese din corp poate opri piesa asta (cutia sertarului care nu incape in spatele usilor glisante)
        model.issues.filter((i) => (i.partId === part.id || (!!i.cabinetId && i.cabinetId === part.cabinetId)) && production.cutLines({ ...model, parts: [part], issues: [i] }).some((line) => line.notes.length > 0));
    sizeIssues.set(part.id, list);
    return list;
  };
  const boards = plan.materials.reduce((s, m) => s + m.sheetCount, 0);
  return {
    dto,
    cabinets,
    parts,
    partsOf: (id) => byCabinet.get(id) ?? EMPTY_PARTS,
    issuesOf: (id) => issuesByCabinet.get(id) ?? EMPTY_ISSUES,
    issuesOfPart: (id) => issuesByPart.get(id) ?? EMPTY_ISSUES,
    stateOf,
    blockers,
    programsOf,
    kindOfName: (name) => kinds.get(name),
    otherSizes,
    cutMark: (id) => (blocked.has(id) ? 'ERROR' : otherSizes.has(id) ? 'WARN' : null),
    held: (id) => !!dto.construction && otherSizes.has(id),
    cutIssues: (id) => {
      const part = parts.get(id);
      return part ? [...new Set([...blockers(id), ...sizeIssuesOf(part)])] : EMPTY_ISSUES;
    },
    tooBig,
    provisional,
    totals: {
      cabinets: model.cabinets.reduce((s, c) => s + c.quantity, 0),
      pieces: pieceCount(model.parts),
      holes: model.parts.reduce((s, p) => s + holeCounts(p).total * p.quantity, 0),
      boards: plan.materials.length ? boards : null,
      errors: model.issues.filter((i) => i.severity === 'ERROR').length,
      warnings: model.issues.filter((i) => i.severity === 'WARN').length + tooBig.length + provisional.length,
    },
  };
}

/** numarul placii ca pe etichete si pe hartie, unde se numara si placile taiate la fel: „3”, „4–5”. `sheet.index` ramane doar
    cheia asezarii (a cata asezare din planul materialului), deci nu se arata omului */
export function boardNo(m: production.CutMaterialPlan, sheet: production.CutSheet): string {
  let before = 0;
  for (const s of m.sheets) {
    if (s.index === sheet.index) break;
    before += s.repeat;
  }
  return sheet.repeat > 1 ? `${before + 1}–${before + sheet.repeat}` : String(before + 1);
}

/* ------------------------------ cotele si usile unui corp ------------------------------ */
/** corpul de colt are doi pereti: al doilea se masoara pe placile lui (acelasi din ciorna si dintr-o versiune); null = un perete */
export function secondWallWidth(index: ProductionIndex, c: Cabinet): number | null {
  if (c.shape !== 'colt') return null;
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of index.partsOf(c.id)) {
    if (p.kind !== 'SIDE' && p.kind !== 'BOTTOM' && p.kind !== 'TOP') continue;
    for (const frame of p.frames) {
      const box = production.boxOf({ frame, length: p.length, width: p.width, thickness: p.thickness });
      lo = Math.min(lo, box.min[2]);
      hi = Math.max(hi, box.max[2]);
    }
  }
  return hi > lo ? Math.round(hi - lo) : null;
}

export interface DoorPlace {
  /** codul piesei usii; null = usa nu are piesa in model */
  code: string | null;
  row: 'top' | 'bottom' | null;
  /** 1 = prima din stanga; null = o singura usa pe randul ei */
  column: { n: number; of: number } | null;
}
/** care usa e, dupa locul ei pe corp: „de sus”, „din stânga”; o singura usa nu are nevoie de loc */
export function doorPlace(c: Cabinet, door: number): DoorPlace {
  const code = c.motions.find((m) => m.key === `door-${door}`)?.instances[0]?.partId ?? null;
  const own = c.doors.find((d) => d.index === door);
  if (!own) return { code, row: null, column: null };
  const middle = (d: { y0: number; y1: number }) => (d.y0 + d.y1) / 2;
  const beside = c.doors.filter((d) => middle(d) > own.y0 && middle(d) < own.y1).sort((a, b) => a.x0 - b.x0);
  const above = c.doors.some((d) => middle(d) > own.y1);
  const below = c.doors.some((d) => middle(d) < own.y0);
  return {
    code,
    row: below && !above ? 'top' : above && !below ? 'bottom' : null,
    column: beside.length > 1 ? { n: beside.indexOf(own) + 1, of: beside.length } : null,
  };
}

/* ------------------------------ regulile inghetate ------------------------------ */
/** avertizarile care se rezolva dintr-o regula: textul lor trimite omul la „Reguli” (testul le compara cu textele) */
export const RULE_ISSUES: ReadonlySet<string> = new Set([
  'BOX_SYSTEM_TEMPLATE', 'DRAWER_BOX_JOINT', 'RUNNER_TEMPLATE', 'HANDLE_TEMPLATE', 'HOLE_TOO_DEEP', 'SLIDING_DOOR_SIZE', 'SLIDING_DIVIDER_DEPTH', 'HANDLE_NO_ROOM', 'HINGE_SCREW_TEMPLATE', 'LEG_TEMPLATE', 'SEEN_JOINT_OPEN', 'RUNNER_ARTICLE_MISMATCH', 'CONFIRMAT_LOOSE', 'RUNNER_OTHER_BOX',
]);
/** limita e pusa de noi, nu spusa de firma: fisierul se da, iar raspunsul ei la intrebarea despre masina scoate atentionarea */
export const isAssumed = (issue: Pick<Issue, 'params'>): boolean => issue.params?.reason === 'ASSUMED';
/** mesajul pleaca daca firma schimba o regula sau raspunde la o intrebare */
export const asksRules = (issue: Issue): boolean => RULE_ISSUES.has(issue.code) || isAssumed(issue);
/** versiunea are regulile inghetate in ea si ceva de reparat: o regula schimbata acum nu mai ajunge la ea, trebuie o versiune
    noua. O versiune veche, fara reguli in ea, se calculeaza cu cele de azi ale firmei: acolo nu e nevoie */
export function rulesAreStuck(index: ProductionIndex): boolean {
  const { source, rulesSource, model } = index.dto;
  return source === 'VERSION' && rulesSource === 'VERSION' && model.issues.some((i) => i.severity === 'ERROR' || (i.severity === 'WARN' && RULE_ISSUES.has(i.code)));
}

/* ------------------------------ lista corpurilor ------------------------------ */
export const plainText = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** „bifold” e cuvantul motorului (numele randului din oferta); pentru om foaia e pliabila */
export const shownName = (name: string): string => name.replace(/\bbifold\b/gi, 'pliant');

/** numele spune deja care din doua e piesa („Traversă sus față”, „Fund (jos) — piesa 2”): partea nu se mai repeta dupa el */
export const nameTellsPlace = (name: string, place: string): boolean => plainText(name).includes(plainText(place)) || / \d+$/.test(name);

export interface RoomGroup {
  key: string;
  name: string;
  cabinets: Cabinet[];
}

// „C15-08”, „15-8”, „c15 8”, „C15-08_2”: codul de pe eticheta unei piese; numarul corpului e in fata
const PART_CODE = /^c?0*(\d+)\s*[-. ]\s*\d+(?:_[12])?$/;

/** corpurile pe camere, in ordinea proiectului; cautarea se face in numar, nume si camera, fara diacritice. Codul unei piese
    gaseste corpul ei */
export function cabinetRooms(index: ProductionIndex, search: string, onlyProblems: boolean, nameOf: (c: Cabinet) => string = (c) => c.name): RoomGroup[] {
  const wanted = plainText(search.trim());
  const owner = PART_CODE.exec(wanted)?.[1];
  // „PL_ST0101”, scris sau citit de pe eticheta: numele programului, la firma cu regulile ei
  const program = wanted.replace(/^\*+|\*+$/g, '').replace(/_[12]$/, '');
  const named = program ? index.dto.model.parts.find((p) => p.program && plainText(p.program) === program)?.cabinetId : undefined;
  const groups: RoomGroup[] = [];
  for (const c of index.dto.model.cabinets) {
    const state = index.stateOf(c.id);
    if (onlyProblems && state !== 'ERROR' && state !== 'WARN') continue;
    if (named ? c.id !== named : owner ? plainText(c.no) !== `c${owner}` : wanted && !plainText(`${c.no} ${nameOf(c)} ${c.roomName}`).includes(wanted)) continue;
    const key = c.roomId ?? '';
    let g = groups.find((x) => x.key === key);
    if (!g) {
      g = { key, name: c.roomName, cabinets: [] };
      groups.push(g);
    }
    g.cabinets.push(c);
  }
  return groups;
}

/* ------------------------------ verificarile ------------------------------ */
const SEVERITIES: production.IssueSeverity[] = ['ERROR', 'WARN', 'INFO'];

export interface IssueGroup {
  severity: production.IssueSeverity;
  code: string;
  /** acelasi mesaj la mai multe corpuri = un singur rand, cu toate locurile lui (cel despre o usa are randul lui: o numeste) */
  rows: { message: string; issue: Issue; places: { cabinetId?: string; cabinetNo?: string; partId?: string }[] }[];
  count: number;
}

export function issueGroups(issues: readonly Issue[]): IssueGroup[] {
  const groups = new Map<string, IssueGroup>();
  for (const i of issues) {
    const key = `${i.severity}:${i.code}`;
    let g = groups.get(key);
    if (!g) {
      g = { severity: i.severity, code: i.code, rows: [], count: 0 };
      groups.set(key, g);
    }
    g.count += 1;
    const door = i.params?.door !== undefined;
    let row = g.rows.find((r) => r.message === i.message && (!door || (r.issue.partId === i.partId && r.issue.cabinetId === i.cabinetId)));
    if (!row) {
      row = { message: i.message, issue: i, places: [] };
      g.rows.push(row);
    }
    if (!row.places.some((p) => p.cabinetId === i.cabinetId && p.partId === i.partId)) row.places.push({ cabinetId: i.cabinetId, cabinetNo: i.cabinetNo, partId: i.partId });
  }
  return [...groups.values()].sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity));
}

/* ------------------------------ alegerile de gaurire ale unui corp ------------------------------ */
export interface CabinetChoices {
  /** usile cu balamale pe o latura: numarul usii = locul ei din lista trimisa motorului */
  hinges: { door: number; side: 'LEFT' | 'RIGHT' }[];
  drawersAt: 'TOP' | 'BOTTOM' | null;
}

/** ce se poate alege la corpul asta; null = nimic (fara usi batante si fara usi + sertare unele peste altele).
    La corpul cu zone si la cel cu nisa, locul sertarelor vine din zone / din nisa, deci nu se alege aici */
export function cabinetChoices(c: Cabinet, draft: { zones?: unknown; optiuni?: Record<string, unknown> }): CabinetChoices | null {
  if ((c.shape !== 'standard' && c.shape !== 'jolly') || c.support === 'CUT_ONLY') return null;
  const hinges = c.doors.flatMap((d) => (d.hinge === 'LEFT' || d.hinge === 'RIGHT' ? [{ door: d.index, side: d.hinge }] : []));
  let drawersAt: CabinetChoices['drawersAt'] = null;
  const fixedPlace = !!draft.zones || Number(draft.optiuni?.nisa) > 0;
  if (!c.suspended && !fixedPlace && c.shape === 'standard' && c.doors.length && c.drawers.length) {
    const door = Math.min(...c.doors.map((d) => d.y0));
    const drawer = Math.min(...c.drawers.map((d) => d.y0));
    drawersAt = drawer > door ? 'TOP' : 'BOTTOM';
  }
  return hinges.length || drawersAt ? { hinges, drawersAt } : null;
}
