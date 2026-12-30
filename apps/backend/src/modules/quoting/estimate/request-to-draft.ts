import { CABINET_TYPES, PER_METER_COMPOSITIONS, distributeModules, ownCabinet, type ConstructionRules, type PerMeterModule } from '@marketplace/pricing';
import {
  cabinetsForKitchen,
  getFlow,
  importFingerprint,
  importSourceKey,
  isFlowVersionRegistered,
  isPieceConfig3d,
  pieceKindOfRoom,
  planForRoom,
  visibleSteps,
  type AnswerMap,
  type EstimateExclusionReason,
  type EstimateFlag,
  type EstimateRoomCoverageDto,
  type EstimateRoomMethod,
  type EstimateStatus,
  type EstimateVolumeDto,
  type ImportCabinetSpec,
  type ImportFirmDefaults,
  type ImportFlagCode,
  type ImportPiecePlan,
  type Kitchen3d,
  type RoomType,
} from '@marketplace/shared';
import { ROOM_WIDTHS, WIDTH_MODULE_MAX_MM, type WidthTarget } from './estimate-widths';

/* OR-8a (docs/20 §OR-8, livrabilul 1) — propunerea de corpuri a unei cereri, din raspunsurile brute si din `config3d`.
   PURA si DETERMINISTA (fara ceas, fara id-uri aleatoare, fara AI): aceeasi versiune a cererii si aceeasi versiune a maparii
   dau mereu aceleasi corpuri. Iesirea are forma importului OR-5a (ImportCabinetSpec), ca estimarea, importul (D-OR-33) si
   raportul din Admin sa materializeze corpurile la fel (materializeCabinet) si sa le calculeze prin piscina.
   Orice schimbare a regulilor de aici = ESTIMATE_MAPPING_VERSION nou (volumul stocat se recalculeaza pe versiunea noua). */
export const ESTIMATE_MAPPING_VERSION = 'or8b-1';

type AnyRec = Record<string, unknown>;

export interface EstimateRoomInput {
  id: string;
  roomType: string;
  answers: AnyRec | null;
  flowVersion: number | null;
  needsDesignHelp: boolean;
}

/** O camera acoperita: corpurile ei, in forma importului */
export interface EstimateRoomPlan {
  roomId: string;
  roomType: string;
  method: EstimateRoomMethod;
  /** tipul camerei de ofertare (tipurile motorului) */
  roomKind: string;
  /** planul in forma importului (cheie, amprenta, titlu); `origin` spune daca e propunere din raspunsuri */
  plan: ImportPiecePlan;
  flags: EstimateFlag[];
}

export interface RequestProposal {
  mappingVersion: string;
  plans: EstimateRoomPlan[];
  rooms: EstimateRoomCoverageDto[];
  flags: EstimateFlag[];
}

const uniq = <T>(xs: T[]): T[] => [...new Set(xs)];
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);

/* ------------------------------------------------------------------ masurile din formular ------------------------------------------------------------------ */
interface Measures {
  /** sloturile liniare cu valoare, in ordinea formularului (m) */
  linear: { id: string; m: number }[];
  /** toate valorile pasilor de dimensiuni (m) */
  values: Record<string, number>;
}

/** sloturile vizibile ale pasilor de dimensiuni (versiunea camerei), cu valorile date */
function measuresOf(roomType: RoomType, version: number, answers: AnswerMap): Measures {
  const flow = getFlow(roomType, version);
  const linear: Measures['linear'] = [];
  const values: Record<string, number> = {};
  for (const step of visibleSteps(flow, answers)) {
    if (step.type !== 'dimension-group') continue;
    const raw = answers[step.id];
    const vals = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as AnyRec) : {};
    for (const slot of step.slots(answers)) {
      const v = num(vals[slot.id]);
      if (v === null) continue;
      values[slot.id] = v;
      if (slot.countsTowardLinear) linear.push({ id: slot.id, m: v });
    }
  }
  return { linear, values };
}

/* ------------------------------------------------------------------ corpurile ------------------------------------------------------------------ */
type TypeDef = { nume?: string; dims: { latime: number; inaltime: number; adancime: number; latime2?: number }; implicite?: AnyRec };
const typeDef = (tip: string): TypeDef => {
  const def = (CABINET_TYPES as unknown as Record<string, TypeDef | undefined>)[tip];
  if (!def) throw new TypeError(`Unknown cabinet type "${tip}".`);
  return def;
};

/** un corp din tipul lui (cotele si bucatile implicite sau, cu `own`, cele cu care porneste firma), cu latimea data */
function specOfType(tip: string, parte: string, latime: number, extra: Partial<ImportCabinetSpec>, own?: ConstructionRules | null): ImportCabinetSpec {
  const def = typeDef(tip);
  const imp = def.implicite ?? {};
  const spec: ImportCabinetSpec = {
    parte,
    tip,
    nume: def.nume ?? tip,
    latime,
    inaltime: def.dims.inaltime,
    adancime: def.dims.adancime,
    ...(def.dims.latime2 ? { latime2: def.dims.latime2 } : {}),
    cantitate: 1,
    usi: Number(imp.usi) || 0,
    sertare: Number(imp.sertare) || 0,
    polite: Number(imp.polite) || 0,
    bara: imp.bara === true,
    optiuni: {},
    semne: [],
  };
  return { ...(own ? ownCabinet(spec, tip, own) : spec), ...extra };
}

/** latimea in module de cel mult 900 mm, cu suma exacta (primele module iau milimetrii ramasi) */
export function splitWidth(totalMm: number, maxMm = WIDTH_MODULE_MAX_MM): number[] {
  const n = Math.max(1, Math.ceil(totalMm / maxMm));
  const base = Math.floor(totalMm / n);
  const rest = totalMm - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < rest ? 1 : 0));
}

/** un segment de rand umplut cu modulele compozitiei (portul distribuieModule), in ordinea modulelor */
function fillRow(modules: readonly PerMeterModule[], lengthMm: number): { tip: string; latime: number }[] {
  if (lengthMm < 200) return [];
  const out: { tip: string; latime: number }[] = [];
  for (const { module, count } of distributeModules(modules, lengthMm, undefined, { fillRespectsMax: true })) {
    for (let i = 0; i < count; i++) out.push({ tip: module.tip, latime: Math.round(module.latime) });
  }
  return out;
}

/* ------------------------------------------------------------------ bucataria din raspunsuri ------------------------------------------------------------------ */
const KITCHEN_MODULES = PER_METER_COMPOSITIONS.bucatarie.modules;
const KITCHEN_LOWER = KITCHEN_MODULES.filter((m) => m.tip !== 'buc_suspendat');
const KITCHEN_UPPER = KITCHEN_MODULES.filter((m) => m.tip === 'buc_suspendat');
const CORNER_MM = 900;
/** bratul minim al unui colt cand latura din mijloc a unui U se imparte intre doua colturi (≈ adancimea corpului) */
const MIN_SHARED_ARM_MM = 600;
/** adancimea corpurilor de jos ale bucatariei (cea a corpului de colt din catalogul tipurilor) */
const KITCHEN_DEPTH_MM = 560;
/** adancimea corpurilor suspendate (buc_suspendat din catalogul tipurilor): la colt, randul de sus se suprapune doar cu atat */
const WALL_DEPTH_MM = 320;
const SINK_MM = 800;
const APPLIANCE_MM = 600;
const DEFAULT_CEILING_MM = 2600;
/** inaltimea coloanelor: tavanul − 400 mm (soclu + spatiul de deasupra), intre 2.000 si 2.400 mm */
export const tallHeightFromCeiling = (ceilingMm: number): number => Math.min(2400, Math.max(2000, Math.round(ceilingMm - 400)));
const CORNER_LAYOUTS: Record<string, number> = { L_SHAPE: 1, U_SHAPE: 2 };

/** frontul cu maner daca clientul nu a cerut doar push */
function frontStyleOf(answers: AnyRec): 'PUSH' | 'HANDLE' {
  const sys = Array.isArray(answers.openingSystemsBase) ? (answers.openingSystemsBase as string[]) : [];
  return sys.includes('PUSH') && !sys.includes('MANER') && !sys.includes('GOLA') ? 'PUSH' : 'HANDLE';
}

/** Bucataria propusa in formatul `kitchen3d` (D-OR-33), din raspunsurile camerei. null = fara laturi. */
export function kitchenFromAnswers(answers: AnyRec, m: Measures): { kitchen: Kitchen3d; flags: EstimateFlag[] } | null {
  const runs = (['runA', 'runB', 'runC'] as const).map((id) => m.linear.find((x) => x.id === id)).filter((x): x is { id: 'runA' | 'runB' | 'runC'; m: number } => !!x);
  if (!runs.length) return null;
  const flags: EstimateFlag[] = [];
  const walls = runs.map((r) => ({ id: r.id.slice(3), lengthMm: Math.max(1, Math.round(r.m * 1000)) }));
  const layout = typeof answers.layout === 'string' ? answers.layout : 'STRAIGHT';
  let corners = Math.min(CORNER_LAYOUTS[layout] ?? 0, walls.length - 1);
  // U: bratele ambelor colturi stau pe latura din mijloc (B); daca B nu are loc pentru doua brate de 900 mm, si le impart
  // (cel putin MIN_SHARED_ARM_MM fiecare); sub 2 × MIN_SHARED_ARM_MM ramane un singur colt (A–B), C fara colt
  const middle = corners === 2 ? walls[1].lengthMm : 0;
  const uDowngraded = corners === 2 && middle < 2 * MIN_SHARED_ARM_MM;
  if (uDowngraded) corners = 1;
  const sharedArm = corners === 2 && middle < 2 * CORNER_MM ? Math.floor(middle / 2) : null;
  const noWall = answers.wallCabinets === 'NO_WALL_CABINETS';
  if (noWall) flags.push('NO_WALL_CABINETS');
  const appliances = Array.isArray(answers.appliances) ? (answers.appliances as string[]) : [];
  const ceilingM = num(m.values.ceilingHeight);
  const tallMm = tallHeightFromCeiling(ceilingM ? ceilingM * 1000 : DEFAULT_CEILING_MM);

  type Unit = Kitchen3d['units'][number];
  const units: Unit[] = [];
  // spatiul liber pe fiecare perete: [start, end) in mm
  const free = new Map<string, { start: number; end: number }>(walls.map((w) => [w.id, { start: 0, end: w.lengthMm }]));
  let seq = 0;
  const uid = (wall: string) => `${wall}${++seq}`;
  // marginile lasate de colturi pe randul de jos si unde ajunge randul de sus (redate dupa coloane)
  const cornerEdges: { wall: string; side: 'start' | 'end'; lowerEdge: number; upperEdge: number }[] = [];

  // colturile: la L intre A si B, la U si intre B si C; coltul ocupa 900 mm pe peretele lui si bratul pe cel vecin
  for (let i = 0; i < corners; i++) {
    const a = walls[i];
    const b = walls[i + 1];
    const width = Math.min(CORNER_MM, a.lengthMm);
    const arm = sharedArm ?? Math.min(CORNER_MM, b.lengthMm);
    if (i === 0) {
      // coltul pe capatul din dreapta al lui A; bratul la inceputul lui B
      units.push({ id: uid(a.id), wall: a.id, level: 'BASE', kind: 'CORNER', offsetMm: Math.max(0, a.lengthMm - width), widthMm: width, corner: { otherWall: b.id, armMm: arm } });
      free.get(a.id)!.end -= width;
      free.get(b.id)!.start += arm;
      // sus: A merge pana in colt; B incepe dupa adancimea suspendatelor de pe A
      cornerEdges.push({ wall: a.id, side: 'end', lowerEdge: free.get(a.id)!.end, upperEdge: a.lengthMm });
      cornerEdges.push({ wall: b.id, side: 'start', lowerEdge: free.get(b.id)!.start, upperEdge: Math.min(free.get(b.id)!.start, WALL_DEPTH_MM) });
    } else {
      // al doilea colt (U): pe inceputul lui C, bratul la capatul lui B
      const c = b;
      const prev = a;
      const w2 = Math.min(CORNER_MM, c.lengthMm);
      const arm2 = sharedArm ?? Math.min(CORNER_MM, prev.lengthMm);
      units.push({ id: uid(c.id), wall: c.id, level: 'BASE', kind: 'CORNER', offsetMm: 0, widthMm: w2, corner: { otherWall: prev.id, armMm: arm2 } });
      free.get(c.id)!.start += w2;
      free.get(prev.id)!.end -= arm2;
      // sus: C incepe din colt; B se opreste la adancimea suspendatelor de pe C
      cornerEdges.push({ wall: c.id, side: 'start', lowerEdge: free.get(c.id)!.start, upperEdge: 0 });
      cornerEdges.push({ wall: prev.id, side: 'end', lowerEdge: free.get(prev.id)!.end, upperEdge: Math.max(free.get(prev.id)!.end, prev.lengthMm - WALL_DEPTH_MM) });
    }
  }
  // U redus la un colt: inceputul lui C e sub bratul de pe B (adancimea corpurilor) → liber, ca suprapunerea sa nu se numere
  if (uDowngraded) {
    const c = free.get(walls[2].id)!;
    c.start += Math.min(KITCHEN_DEPTH_MM, walls[2].lengthMm);
    cornerEdges.push({ wall: walls[2].id, side: 'start', lowerEdge: c.start, upperEdge: Math.min(c.start, WALL_DEPTH_MM) });
  }
  if (corners > 0) flags.push('CORNER_DEDUCTED');

  // pune un corp de latimea data pe primul perete cu loc (de la stanga); false = nu incape
  const place = (level: Unit['level'], kind: Unit['kind'], widthMm: number, extra: Partial<Unit> = {}, track = free): boolean => {
    for (const w of walls) {
      const f = track.get(w.id)!;
      if (f.end - f.start >= widthMm) {
        units.push({ id: uid(w.id), wall: w.id, level, kind, offsetMm: f.start, widthMm, ...extra });
        f.start += widthMm;
        return true;
      }
    }
    return false;
  };

  // frigiderul incorporabil: coloana la inceputul primului perete cu loc; independent / nehotarat: fara corp (semn)
  if (appliances.includes('FRIDGE')) {
    if (answers.fridgeType === 'BUILT_IN') {
      // semnul tavanului lipsa doar cand chiar se foloseste (coloana)
      if (place('TALL', 'FRIDGE', APPLIANCE_MM, { heightMm: tallMm })) flags.push('TALL_FROM_CEILING', ...(ceilingM ? [] : (['DEFAULT_CEILING'] as const)));
      else flags.push('APPLIANCE_SKIPPED');
    } else flags.push('APPLIANCE_SKIPPED');
  }
  // spatiul liber de sus = cel de jos dupa colturi si coloane (fara corpurile de jos puse mai jos), cu zona colturilor
  // redata (OR-8b, docs/19 OR-8a punctul 1): sus, coltul ocupa doar adancimea suspendatelor pe una dintre laturi.
  // O margine se reda doar daca e tot cea lasata de colt (nu de o coloana pusa langa el).
  const upperFree = new Map([...free.entries()].map(([k, v]) => [k, { ...v }]));
  for (const e of cornerEdges) {
    const f = upperFree.get(e.wall)!;
    if (e.side === 'start' && f.start === e.lowerEdge) f.start = e.upperEdge;
    if (e.side === 'end' && f.end === e.lowerEdge) f.end = e.upperEdge;
  }

  // corpurile fixe de jos: chiuveta (mereu), cuptorul, masina de vase
  if (!place('BASE', 'SINK', SINK_MM)) flags.push('APPLIANCE_SKIPPED');
  if (appliances.includes('OVEN') && !place('BASE', 'OVEN', APPLIANCE_MM)) flags.push('APPLIANCE_SKIPPED');
  if (appliances.includes('DISHWASHER') && !place('BASE', 'DISHWASHER', APPLIANCE_MM)) flags.push('APPLIANCE_SKIPPED');

  // restul randului de jos: modulele compozitiei (usi 3/4, sertare 1/4)
  for (const w of walls) {
    const f = free.get(w.id)!;
    for (const mod of fillRow(KITCHEN_LOWER, f.end - f.start)) {
      units.push({ id: uid(w.id), wall: w.id, level: 'BASE', kind: mod.tip === 'buc_sertare' ? 'DRAWERS' : 'DOORS', offsetMm: f.start, widthMm: mod.latime, ...(mod.tip === 'buc_sertare' ? { drawers: 3 } : {}) });
      f.start += mod.latime;
    }
  }

  // randul de sus: doar fara „Fara corpuri suspendate”; hota pe primul loc, apoi modulele suspendate
  if (!noWall) {
    if (appliances.includes('HOOD') && !place('WALL', 'HOOD', APPLIANCE_MM, {}, upperFree)) flags.push('APPLIANCE_SKIPPED');
    for (const w of walls) {
      const f = upperFree.get(w.id)!;
      for (const mod of fillRow(KITCHEN_UPPER, f.end - f.start)) {
        units.push({ id: uid(w.id), wall: w.id, level: 'WALL', kind: 'DOORS', offsetMm: f.start, widthMm: mod.latime });
        f.start += mod.latime;
      }
    }
  } else if (appliances.includes('HOOD')) flags.push('APPLIANCE_SKIPPED');

  // insula: un rand de jos pe lungimea ei
  const island = answers.hasIsland === true ? num(m.values.islandLength) : null;
  if (island) {
    const len = Math.round(island * 1000);
    walls.push({ id: 'I', lengthMm: len });
    let start = 0;
    for (const mod of fillRow(KITCHEN_LOWER, len)) {
      units.push({ id: uid('I'), wall: 'I', level: 'BASE', kind: mod.tip === 'buc_sertare' ? 'DRAWERS' : 'DOORS', offsetMm: start, widthMm: mod.latime, ...(mod.tip === 'buc_sertare' ? { drawers: 3 } : {}) });
      start += mod.latime;
    }
    flags.push('ISLAND');
  }
  return { kitchen: { version: 1, walls, units, frontStyle: frontStyleOf(answers) }, flags: uniq(flags) };
}

// raspunsurile din care se propune bucataria (amprenta propunerii: o schimbare a lor marcheaza piesa „schimbata”)
const KITCHEN_PROPOSAL_ANSWERS = [
  'layout', 'dimensions', 'hasIsland', 'wallCabinets', 'appliances', 'fridgeType', 'openingSystemsBase',
  'material', 'frontMaterialBase', 'frontMaterialWall', 'separateFrontMaterials',
] as const;

/** D-OR-33 — planul de import al bucatariei propuse din raspunsuri (fara `kitchen3d`), marcat „propunere — de verificat”.
 *  null = camera nu e o bucatarie din raspunsuri (are plan 3D, ajutor la proiectare, fara versiune sau fara laturi). */
export function kitchenProposalPlan(room: EstimateRoomInput, firm: ImportFirmDefaults): { plan: ImportPiecePlan; flags: EstimateFlag[] } | null {
  if (room.roomType !== 'KITCHEN' || room.needsDesignHelp || !room.answers || room.answers.kitchen3d !== undefined) return null;
  if (room.flowVersion == null || !isFlowVersionRegistered('KITCHEN', room.flowVersion)) return null;
  const answers = room.answers;
  const built = kitchenFromAnswers(answers, measuresOf('KITCHEN', room.flowVersion, answers as AnswerMap));
  if (!built) return null;
  const cabinets = cabinetsForKitchen(built.kitchen, answers, firm).map((c) => ({
    ...c,
    // pozitiile nu vin din planul clientului (semnul kitchenPlan), ci din propunere
    semne: uniq<ImportFlagCode>(['proposal', ...c.semne.filter((s) => s !== 'kitchenPlan')]),
  }));
  const picked: AnyRec = { roomType: room.roomType, flowVersion: room.flowVersion, mapping: ESTIMATE_MAPPING_VERSION };
  for (const k of KITCHEN_PROPOSAL_ANSWERS) if (answers[k] !== undefined) picked[k] = answers[k];
  const plan: ImportPiecePlan = {
    key: importSourceKey(room.id),
    roomId: room.id,
    origin: 'kitchenAnswers',
    kind: 'KITCHEN',
    title: 'Bucătărie (propunere)',
    roomKind: 'bucatarie',
    fingerprint: importFingerprint(picked),
    description: `${cabinets.length} corpuri propuse din răspunsuri`,
    cabinets,
    problem: cabinets.length ? null : 'INVALID',
  };
  return { plan, flags: built.flags };
}

/* ------------------------------------------------------------------ celelalte camere ------------------------------------------------------------------ */
function widthsPlan(room: EstimateRoomInput, roomType: RoomType, m: Measures, own?: ConstructionRules | null): { cabinets: ImportCabinetSpec[]; flags: EstimateFlag[]; roomKind: string } | null {
  const table = ROOM_WIDTHS[roomType];
  if (!table) return null;
  const flags: EstimateFlag[] = table.nearRoom ? ['NEAR_TYPE'] : [];
  const cabinets: ImportCabinetSpec[] = [];
  if (table.dressingRuns) {
    const heightM = num(m.values.wardrobeHeight);
    for (const run of table.dressingRuns) {
      const v = m.linear.find((x) => x.id === run);
      if (!v) continue;
      fillRow(PER_METER_COMPOSITIONS.dressing.modules, Math.round(v.m * 1000)).forEach((mod, i) =>
        cabinets.push(specOfType(mod.tip, `d:${run}:${i}`, mod.latime, heightM ? { inaltime: Math.round(heightM * 1000) } : {}, own)),
      );
    }
  }
  for (const v of m.linear) {
    const target: WidthTarget | undefined = table.slots[v.id];
    if (!target) continue;
    const total = Math.max(1, Math.round(v.m * 1000));
    const widths = target.single ? [total] : splitWidth(total);
    if (widths.length > 1) flags.push('SPLIT_900');
    if (target.near) flags.push('NEAR_TYPE');
    widths.forEach((w, i) => cabinets.push(specOfType(target.tip, `w:${v.id}:${i}`, w, target.heightMm ? { inaltime: target.heightMm } : {}, own)));
  }
  if (!cabinets.length) return null;
  return { cabinets, flags: uniq(flags), roomKind: table.roomKind };
}

/* ------------------------------------------------------------------ cererea ------------------------------------------------------------------ */
const excluded = (room: EstimateRoomInput, reason: EstimateExclusionReason): EstimateRoomCoverageDto => ({
  roomId: room.id, roomType: room.roomType, covered: false, method: null, reason, cabinets: 0, flags: [],
});

function planOf(room: EstimateRoomInput, method: EstimateRoomMethod, roomKind: string, cabinets: ImportCabinetSpec[], title: string, fingerprint: string): ImportPiecePlan {
  return {
    key: importSourceKey(room.id),
    roomId: room.id,
    origin: method === 'kitchen3d' ? 'kitchen3d' : method === 'kitchenAnswers' ? 'kitchenAnswers' : 'piece3d',
    kind: 'KITCHEN',
    title,
    roomKind,
    fingerprint,
    description: '',
    cabinets,
    problem: null,
  };
}

/** Propunerea de corpuri a cererii: camerele acoperite (cu planurile lor) si cele excluse, cu motivul. `own` = regulile de constructie
 *  ale firmei, doar la estimarea ei (docs/23 §11); volumul si intervalul platformei raman pe cotele tipurilor. */
export function requestToDraft(rooms: readonly EstimateRoomInput[], firm: ImportFirmDefaults, own?: ConstructionRules | null): RequestProposal {
  const plans: EstimateRoomPlan[] = [];
  const coverage: EstimateRoomCoverageDto[] = [];
  // ordinea camerelor e cea a cererii; id-urile camerelor sunt stabile intre versiuni
  for (const room of rooms) {
    if (room.needsDesignHelp) { coverage.push(excluded(room, 'DESIGN_HELP')); continue; }
    const answers = room.answers;
    if (!answers) { coverage.push(excluded(room, 'NO_ANSWERS')); continue; }
    const roomType = room.roomType as RoomType;

    // piesele si bucataria cu plan 3D: maparea OR-5a, neschimbata
    const pieceKind = pieceKindOfRoom(room.roomType);
    const has3d = (room.roomType === 'KITCHEN' && answers.kitchen3d !== undefined) || (pieceKind !== null && isPieceConfig3d(answers.config3d));
    if (has3d) {
      const plan = planForRoom({ id: room.id, roomType: room.roomType, answers }, firm);
      if (!plan || plan.problem) { coverage.push(excluded(room, plan?.problem === 'TOO_COMPLEX' ? 'TOO_COMPLEX' : 'INVALID')); continue; }
      const method: EstimateRoomMethod = plan.origin === 'kitchen3d' ? 'kitchen3d' : 'piece3d';
      const flags: EstimateFlag[] = plan.cabinets.some((c) => c.semne.includes('product')) ? ['PRODUCT_TO_COMPLETE'] : [];
      plans.push({ roomId: room.id, roomType: room.roomType, method, roomKind: plan.roomKind, plan, flags });
      coverage.push({ roomId: room.id, roomType: room.roomType, covered: true, method, reason: null, cabinets: plan.cabinets.length, flags });
      continue;
    }
    if (room.roomType === 'PIECES') { coverage.push(excluded(room, 'FREE_FORM')); continue; }
    if (room.flowVersion == null || !isFlowVersionRegistered(roomType, room.flowVersion)) { coverage.push(excluded(room, 'UNKNOWN_FLOW')); continue; }

    let m: Measures;
    try {
      m = measuresOf(roomType, room.flowVersion, answers as AnswerMap);
    } catch {
      coverage.push(excluded(room, 'INVALID'));
      continue;
    }
    if (roomType === 'KITCHEN') {
      const k = kitchenProposalPlan(room, firm);
      if (!k) { coverage.push(excluded(room, 'NO_MEASURES')); continue; }
      plans.push({ roomId: room.id, roomType: room.roomType, method: 'kitchenAnswers', roomKind: 'bucatarie', plan: k.plan, flags: k.flags });
      coverage.push({ roomId: room.id, roomType: room.roomType, covered: true, method: 'kitchenAnswers', reason: null, cabinets: k.plan.cabinets.length, flags: k.flags });
      continue;
    }
    const w = widthsPlan(room, roomType, m, own);
    if (!w) { coverage.push(excluded(room, 'NO_MEASURES')); continue; }
    const picked: AnyRec = { roomType: room.roomType, flowVersion: room.flowVersion, mapping: ESTIMATE_MAPPING_VERSION, linear: m.linear, values: m.values };
    const plan = planOf(room, 'widths', w.roomKind, w.cabinets, room.roomType, importFingerprint(picked));
    plans.push({ roomId: room.id, roomType: room.roomType, method: 'widths', roomKind: w.roomKind, plan, flags: w.flags });
    coverage.push({ roomId: room.id, roomType: room.roomType, covered: true, method: 'widths', reason: null, cabinets: w.cabinets.length, flags: w.flags });
  }
  return { mappingVersion: ESTIMATE_MAPPING_VERSION, plans, rooms: coverage, flags: uniq(plans.flatMap((p) => p.flags)) };
}

/* ------------------------------------------------------------------ volumul ------------------------------------------------------------------ */
const TALL_MIN_MM = 1500;
const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** randul unui corp pentru metrii liniari: sus (suspendate), coloane (inalte), jos (restul); panourile, piesele cumparate
 *  si frontul frigiderului (din coloana lui) nu se numara la metri */
// montate pe perete, fara „superior” in catalogul tipurilor: se numara la randul de sus
const WALL_MOUNTED = new Set(['bai_oglinda', 'mob_oglinda', 'hol_cuier']);

function rowOf(c: ImportCabinetSpec): 'lower' | 'upper' | 'tall' | null {
  // masina de vase ocupa un loc pe rand (doar frontul e mobilier); frontul frigiderului e in coloana lui
  if (c.tip === 'buc_front_masina_vase') return 'lower';
  if (c.tip.startsWith('buc_front_') || c.tip.startsWith('panou_') || c.tip.startsWith('prod_')) return null;
  const def = (CABINET_TYPES as unknown as Record<string, { superior?: boolean } | undefined>)[c.tip];
  if (def?.superior || WALL_MOUNTED.has(c.tip)) return 'upper';
  return c.inaltime >= TALL_MIN_MM ? 'tall' : 'lower';
}

/** fronturile unui corp: usi + sertare (la corpurile cu zone, din zone); fronturile de electrocasnice conteaza ca usi */
function frontsOf(c: ImportCabinetSpec): number {
  if (c.zones) {
    return c.zones.columns.reduce((s, col) => s + col.cells.reduce((a, x) => a + (x.type === 'DOOR' ? (x.doorLeaves ?? 1) : x.type === 'DRAWERS' ? (x.count ?? 0) : 0), 0), 0);
  }
  return (c.usi || 0) + (c.sertare || 0);
}

/** Volumul propunerii (fara lei): corpuri, metri pe randuri, fronturi, acoperirea, starea. */
export function volumeOf(p: RequestProposal, requestVersion: number | null, referenceHours: number | null): EstimateVolumeDto {
  let cabinets = 0;
  let fronts = 0;
  const linear = { lower: 0, upper: 0, tall: 0 };
  for (const rp of p.plans) {
    for (const c of rp.plan.cabinets) {
      const q = c.cantitate || 1;
      cabinets += q;
      fronts += frontsOf(c) * q;
      const row = rowOf(c);
      if (!row) continue;
      // coltul: latimea pe peretele lui plus bratul, fara suprapunere (adancimea se scade o singura data)
      const w = c.tip === 'buc_colt' && c.latime2 ? Math.max(c.latime, c.latime + c.latime2 - c.adancime) : c.latime;
      linear[row] += (w / 1000) * q;
    }
  }
  const covered = p.rooms.filter((r) => r.covered).length;
  const status: EstimateStatus = covered === 0 ? 'FAILED' : covered === p.rooms.length ? 'OK' : 'PARTIAL';
  return {
    mappingVersion: p.mappingVersion,
    requestVersion,
    status,
    cabinets,
    linearM: { lower: round3(linear.lower), upper: round3(linear.upper), tall: round3(linear.tall) },
    fronts,
    referenceHours,
    rooms: p.rooms,
    flags: p.flags,
  };
}
