/* Productie: modelul intregului proiect, din aceeasi ciorna si acelasi catalog ca pretul. Placile = randurile platite; fiecare
   piesa stie reperul ei (R…) din lista de debitare. Fara preturi: rezultatul se poate da oricui are voie sa vada proiectul. */
import { listaRepere, verificaNumarPiese } from '../v2/cut-list';
import { calculeazaCorp, optiuniPeCamera } from '../v2/engine';
import { resolveLegacyCatalog } from '../v2/catalog-v1';
import { assembleCabinet } from './assembly';
import { CEILING_MM, edgeCut, minDrawerSide, type ConstructionRules } from '../v2/construction';
import { readSceneRoom } from '../v2/scene3d';
import { cabinetExtras, num, partName, positive, validRow, type CabinetExtras, type EngineResult } from './engine-result';
import { partCode, programCode, type PartCodeKey } from './export-rules';
import { runnerMismatch } from './drawer-runner';
import { clean } from './geometry';
import { applyHardware, type HardwareContext } from './hardware';
import { applyJoinery } from './joinery';
import { DEFAULT_CUT_SETTINGS, optimizeCutting } from './optimizer';
import { resolveProductionRules, type ProductionRules, type ProductionRulesInput } from './rules';
import type {
  BoardKind, BoxKind, CabinetAssembly, CutSettings, EdgeBands, HardwareItem, HardwareKind, MachiningOp, PlacedBoard, ProductionCabinet, ProductionIssue, ProductionMaterial, ProductionModel, ProductionPart, ProductionResult,
} from './types';
import { validateCabinet } from './validate';

type AnyRec = Record<string, unknown>;
interface CutRow {
  id: string; corpNr: string; reper: string; l: number; w: number; lBrut: number; wBrut: number; buc: number;
  materialId: string; materialNume: string; materialCod: string; fel: string; grosime: number; fibra: boolean;
  camera: string; muchii: Record<string, string>;
}
interface CutGroup { id: string; nume: string; cod: string; furnizor: string; fel: string; grosime: number; fibra: boolean; placa: { latime: number; inaltime: number } | null }

/* ce face doua placi sa fie aceeasi piesa: acelasi rand, aceleasi muchii, aceleasi prelucrari (la zecimea de mm) */
const opKey = (o: MachiningOp): string => (o.kind === 'HOLE'
  ? `H${o.face}|${clean(o.p, 1)}|${clean(o.q, 1)}|${o.d}|${clean(o.depth, 1)}|${o.through ? 1 : 0}|${o.purpose}`
  : `G${o.face}|${clean(o.u0, 1)}|${clean(o.v0, 1)}|${clean(o.u1, 1)}|${clean(o.v1, 1)}|${o.width}|${o.depth}`);
export const opsSignature = (ops: MachiningOp[]): string => ops.map(opKey).sort().join(';');
const partKey = (b: PlacedBoard): string => [b.row, b.kind, b.edges.L1, b.edges.L2, b.edges.W1, b.edges.W2, opsSignature(b.ops)].join('#');
/* cu regulile firmei: stanga si dreapta sunt mereu piese diferite (au programe diferite), iar fiecare front de sertar are randul lui */
const ownPartKey = (b: PlacedBoard): string => [partKey(b), b.position ?? '', b.hinge ?? '', b.kind === 'DRAWER_FRONT' ? b.key : ''].join('#');

/* felul piesei in lista de debitare a firmei */
function codeKeyOf(b: PlacedBoard, a: CabinetAssembly): PartCodeKey {
  const right = b.position === 'RIGHT' || b.position === 'ARM_2';
  switch (b.kind) {
    case 'SIDE': return right ? 'SIDE_RIGHT' : 'SIDE_LEFT';
    case 'BOTTOM': return 'BOTTOM';
    case 'RAIL': return b.position === 'BACK' ? 'RAIL_BACK' : 'RAIL_FRONT';
    case 'TOP': return b.length > a.W - 2 * a.G + 0.5 ? 'TOP_OVER' : 'TOP_BETWEEN';
    case 'SHELF': return 'SHELF_LOOSE';
    case 'FIXED_SHELF': return 'SHELF_FIXED';
    case 'DIVIDER': return 'DIVIDER';
    case 'DOOR': return b.hinge === 'TOP' ? 'DOOR_LIFT' : b.hinge === 'RIGHT' || (!b.hinge && right) ? 'DOOR_RIGHT' : 'DOOR_LEFT';
    case 'FLAP': return 'DOOR_LIFT';
    case 'SLIDING_DOOR': return 'DOOR_SLIDING';
    case 'DRAWER_FRONT': case 'PULLOUT_FRONT': return 'FRONT_DRAWER';
    case 'APPLIANCE_FRONT': return 'FRONT_APPLIANCE';
    case 'BOX_SIDE': return right ? 'BOX_SIDE_RIGHT' : 'BOX_SIDE_LEFT';
    case 'BOX_FRONT': return 'BOX_FRONT';
    case 'BOX_BACK': return 'BOX_BACK';
    case 'BOX_BOTTOM': return 'BOX_BOTTOM';
    case 'PLINTH': return 'PLINTH';
    case 'END_PANEL': return right ? 'PANEL_RIGHT' : 'PANEL_LEFT';
    case 'FILLER': return right ? 'FILLER_RIGHT' : 'FILLER_LEFT';
    case 'BACK_PANEL': return 'BACK_THIN';
    case 'BACK_BOARD': return 'BACK_BOARD';
    default: return 'OTHER';
  }
}
/* ordinea din lista firmei: randurile motorului, iar fronturile de sertar de sus in jos, coloana cu coloana */
function listOrder(a: CabinetAssembly): PlacedBoard[] {
  const at = new Map(a.boards.map((b, i) => [b.key, i]));
  const column = new Map(a.drawers.map((d) => [d.index, d.column]));
  const firstFront = Math.min(...a.boards.filter((b) => b.kind === 'DRAWER_FRONT').map((b) => b.row));
  const rank = (b: PlacedBoard): number[] => (b.kind === 'DRAWER_FRONT' ? [firstFront, column.get(b.drawer ?? -1) ?? 0, -(b.drawer ?? 0)] : [b.row, 0, at.get(b.key)!]);
  return [...a.boards].sort((x, y) => { const p = rank(x), q = rank(y); return p[0] - q[0] || p[1] - q[1] || p[2] - q[2]; });
}

/* constructia firmei vine cu regulile de pret (din catalogul viu sau din fotografia versiunii); regulile unei versiuni inghetate isi
   poarta semnul, ca ce lipseste din ele sa nu se completeze cu valori de azi */
const constructionOf = (options: AnyRec): ConstructionRules | null => (options.resolved as { rules?: { construction?: ConstructionRules } } | undefined)?.rules?.construction ?? null;
const rulesFor = (input: ProductionRulesInput | null | undefined, construction: ConstructionRules | null): ProductionRules =>
  resolveProductionRules(input, construction ? { construction, frozen: (input as { frozen?: unknown } | null | undefined)?.frozen === true } : {});

export interface CabinetBuild { assembly: CabinetAssembly; hardware: HardwareItem[]; issues: ProductionIssue[] }

/* balamalele pe usa dupa inaltime: aceeasi regula ca in pret */
export function hingeRule(catalog: unknown, options: Record<string, unknown>): HardwareContext['hingesFor'] {
  const resolved = (options.resolved ?? resolveLegacyCatalog(catalog as never)) as { rules?: { hingesByHeight?: { maxHeightMm: number | null; hinges: number }[] } };
  const steps = resolved.rules?.hingesByHeight ?? [];
  return (h) => (steps.find((x) => x.maxHeightMm === null || h <= x.maxHeightMm) ?? steps[steps.length - 1])?.hinges ?? 2;
}

/* un corp: placile la locul lor, gaurile, feroneria asezata, verificarea */
export function buildCabinet(result: EngineResult, extras: CabinetExtras, rules: ProductionRules, thinPanelMm: number, context: HardwareContext, construction: ConstructionRules | null = null): CabinetBuild {
  const assembly = assembleCabinet(result, extras, { thinPanelMm, rules, construction });
  const joints = applyJoinery(assembly, rules, result);
  const fittings = applyHardware(assembly, rules, result, context);
  const hardware = [...joints.hardware, ...fittings.hardware];
  const issues = [...assembly.issues, ...joints.issues, ...fittings.issues, ...validateCabinet(assembly, rules, result, hardware)];
  return { assembly, hardware, issues };
}

/* rolurile din pret ale feroneriei. Prinderea care se desface si Rafixul nu au inca un rol, deci nici articol; placuta poate veni in setul
   balamalei, deci lipsa ei nu spune nimic */
const ARTICLE_ROLES: Partial<Record<HardwareKind, readonly string[]>> = {
  CAM: ['CONNECTOR_MINIFIX_CAM'], CAM_BOLT: ['CONNECTOR_MINIFIX_BOLT'], CONFIRMAT: ['CONNECTOR_CONFIRMAT'], DOWEL: ['WOOD_DOWEL'], SEEN_JOINT: [], RAFIX: [],
  SHELF_PIN: ['SHELF_SUPPORT'], HINGE: ['HINGE', 'HINGE_PUSH', 'HINGE_CORNER'], RUNNER: ['DRAWER_BALL_SLIDE', 'DRAWER_BOX_SYSTEM'], HANDLE: ['HANDLE'], LEG: ['LEG'], RAIL: ['HANGING_RAIL'], HANGER: ['WALL_HANGER'],
};
function kindsWithoutArticle(hardware: HardwareItem[], priced: readonly string[]): HardwareKind[] {
  return [...new Set(hardware.map((h) => h.kind))].filter((kind) => ARTICLE_ROLES[kind] && !ARTICLE_ROLES[kind].some((role) => priced.includes(role)));
}

const runnerMismatchText = (reason: 'HIDDEN' | 'SIDE', article: string): string => `Cutia sertarului e tăiată pentru glisiere ${reason === 'HIDDEN' ? 'cu bile' : 'ascunse'}, iar în preț sunt glisiere ${reason === 'HIDDEN' ? 'ascunse' : 'cu bile'}: „${article}”. Schimbați felul cutiei în reguli sau articolul din catalog, înainte de tăiere.`;

const dishwasherPlace = (width: number, rail: number, at: Pick<ProductionIssue, 'cabinetId' | 'cabinetNo'>): ProductionIssue => ({
  code: 'DISHWASHER_PLACE', severity: 'WARN', params: { width, rail }, ...at,
  message: `Locul mașinii de spălat are aici doar frontul. Traversa de ${width} × ${rail} mm de sub blat, plinta de ${width} mm din fața mașinii și blatul de deasupra ei nu sunt nici în listă, nici în preț: adăugați-le separat.`,
});
/* corpul inalt se monteaza culcat: ridicat peste muchia din spate, trece prin diagonala lui */
const raising = (height: number, room: number, at: Pick<ProductionIssue, 'cabinetId' | 'cabinetNo'>): ProductionIssue => ({
  code: 'TALL_TO_RAISE', severity: 'WARN', params: { height, room }, ...at,
  message: `Montat culcat, corpul nu mai poate fi ridicat într-o cameră de ${room} mm: la ridicare are nevoie de ${height} mm. Montați-l în picioare sau faceți-l din două corpuri suprapuse.`,
});
/* nici in picioare nu are loc: aici sfatul de mai sus nu mai ajuta */
const tallerThanRoom = (height: number, room: number, legs: boolean, at: Pick<ProductionIssue, 'cabinetId' | 'cabinetNo'>): ProductionIssue => ({
  code: 'TALLER_THAN_ROOM', severity: 'WARN', params: { height, room, legs: legs ? 1 : 0 }, ...at,
  message: `Cu ${height} mm înălțime${legs ? ', cu tot cu picioare' : ''}, corpul nu încape într-o cameră de ${room} mm. Verificați înălțimea camerei sau faceți corpul mai scund.`,
});
/* fronturile frigiderului ies egale; aparatul le cere altfel, dupa fisa lui */
const fridgeFronts = (at: Pick<ProductionIssue, 'cabinetId' | 'cabinetNo'>): ProductionIssue => ({
  code: 'FRIDGE_FRONTS', severity: 'WARN', ...at,
  message: 'Provizoriu: fronturile frigiderului ies aici egale. Luați înălțimea fiecăruia din fișa aparatului, înainte de tăiere.',
});
const sizeless = (p: ProductionPart): boolean => !(p.length > 0 && p.width > 0 && p.cutLength > 0 && p.cutWidth > 0);
const noSize = (name: string, part: string, l: number, w: number): ProductionIssue => {
  const size = `${clean(l, 1)} × ${clean(w, 1)}`;
  return { code: 'PART_NO_SIZE', severity: 'ERROR', params: { part, name, size }, message: `Piesa ${part ? `${part} ` : ''}„${name}” iese de ${size.replace(/\./g, ',')} mm: nu se poate tăia și lipsește din plan. Verificați cotele corpului și câte fronturi are.` };
};

export function buildProduction(offer: AnyRec, catalog: AnyRec, options: AnyRec, rulesInput?: ProductionRulesInput | null): ProductionModel {
  const construction = constructionOf(options), rules = rulesFor(rulesInput, construction);
  const context: HardwareContext = { hingesFor: hingeRule(catalog, options) };
  const optionsFor = (optiuniPeCamera as (o: unknown, x: unknown) => (c: unknown) => AnyRec)(offer, options);
  const cut = (listaRepere as unknown as (o: unknown, c: unknown, x: unknown) => { repere: CutRow[]; peMaterial: Record<string, CutGroup> })(offer, catalog, options);
  /* inainte de calcul: peste limita, pretul refuza proiectul la fel */
  (verificaNumarPiese as (x: unknown) => void)(cut.peMaterial);
  const pfl = ((catalog.pfl as AnyRec[] | undefined) ?? []).find((x) => x.activ !== false) ?? ((catalog.pfl as AnyRec[] | undefined) ?? [])[0];
  const thinPanelMm = positive(pfl?.grosime, 3);
  const rooms = new Map(((offer.camere as AnyRec[] | undefined) ?? []).map((c) => [String(c.id), String(c.nume ?? '')]));
  /* peretii camerei desenate, cu inaltimea lor */
  const walls = new Map(((offer.camere as AnyRec[] | undefined) ?? []).map((c) => [String(c.id), (readSceneRoom(c, '').pereti ?? []).map((w) => ({ id: w.id, mm: w.heightMm ?? CEILING_MM }))]));
  const materials: ProductionMaterial[] = Object.values(cut.peMaterial).map((g) => ({
    id: g.id, name: g.nume, code: g.cod ?? '', supplier: g.furnizor ?? '', kind: g.fel, thickness: g.grosime, grain: !!g.fibra,
    sheet: g.placa ? { length: Math.max(g.placa.latime, g.placa.inaltime), width: Math.min(g.placa.latime, g.placa.inaltime) } : null,
  }));
  const materialById = new Map(materials.map((m) => [m.id, m]));

  const cabinets: ProductionCabinet[] = [];
  const parts: ProductionPart[] = [];
  const issues: ProductionIssue[] = [];
  const lowSides: { asked: number; made: number }[] = [];
  ((offer.corpuri as AnyRec[] | undefined) ?? []).forEach((corp, index) => {
    const no = `C${index + 1}`;
    const id = String(corp.id ?? no);
    const quantity = Math.max(1, Math.round(num(corp.cantitate, 1)));
    const result = (calculeazaCorp as (c: unknown, k: unknown, o: unknown) => unknown)(corp, catalog, optionsFor(corp)) as EngineResult;
    /* corpul se agata sub tavanul peretelui lui, ca in scena; se ridica in picioare sub cel mai scund din camera */
    const around = walls.get(String(corp.cameraId)) ?? [], lowest = around.length ? Math.min(...around.map((w) => w.mm)) : undefined;
    const onWall = (corp.sursa as { pozitie?: { perete?: unknown } } | null | undefined)?.pozitie?.perete, ceilingMm = around.find((w) => w.id === onWall)?.mm ?? lowest;
    const built = buildCabinet(result, { ...cabinetExtras(corp), ...(ceilingMm ? { ceilingMm } : {}) }, rules, thinPanelMm, context, construction);
    const a = built.assembly, listed = a.construction ? listOrder(a) : a.boards, keyOf = a.construction ? ownPartKey : partKey;

    /* randul din motor ↔ reperul din lista de debitare: aceeasi ordine; un rand fara material nu are reper */
    const cutRows = cut.repere.filter((r) => r.corpNr === no);
    const reperOf = new Map<number, CutRow>();
    let cursor = 0;
    result.panouri.forEach((p, i) => {
      if (!validRow(p)) return;
      const r = cutRows[cursor];
      if (r && r.reper === p.nume && r.l === Math.round(p.l1) && r.w === Math.round(p.l2)) { reperOf.set(i, r); cursor += 1; }
    });

    /* exemplarele identice devin o singura piesa */
    const groups = new Map<string, PlacedBoard[]>();
    for (const b of listed) { const k = keyOf(b); const g = groups.get(k); if (g) g.push(b); else groups.set(k, [b]); }
    const own: ProductionPart[] = [];
    const whereIs = new Map<string, { partId: string; frame: number }>();
    let fronts = 0;
    for (const boards of groups.values()) {
      const b = boards[0], r = reperOf.get(b.row);
      const partId = `${no}-${String(own.length + 1).padStart(2, '0')}`;
      const trim = (k: keyof EdgeBands) => edgeCut(b.edges[k], construction);
      const bandL = Math.round(trim('W1') + trim('W2')), bandW = Math.round(trim('L1') + trim('L2'));
      const material = b.materialId ? materialById.get(b.materialId) : undefined;
      const same = <T,>(f: (x: PlacedBoard) => T): T | undefined => (boards.every((x) => f(x) === f(b)) ? f(b) : undefined);
      const position = same((x) => x.position), hinge = same((x) => x.hinge);
      const codeKey = construction ? codeKeyOf(b, a) : undefined, codeNo = codeKey === 'FRONT_DRAWER' ? ++fronts : undefined;
      const program = codeKey && rules.lists?.programName === 'CODE' && b.ops.length ? programCode(partCode({ codeKey, codeNo }, rules.lists), index + 1, own.length + 1) : null;
      own.push({
        id: partId, cabinetId: id, cabinetNo: no, reperId: r?.id ?? null, name: b.name, kind: b.kind,
        ...(position ? { position } : {}), ...(hinge ? { hinge } : {}),
        mat: b.mat, materialId: r?.materialId ?? b.materialId, materialName: r?.materialNume ?? material?.name ?? '', materialCode: r?.materialCod ?? material?.code ?? '',
        materialKind: r?.fel ?? material?.kind ?? (b.mat === 'pfl' ? 'pfl' : b.mat === 'sticla' ? 'sticla' : 'pal'),
        thickness: b.thickness, length: b.length, width: b.width,
        /* cota de taiere din lista ofertei; o piesa facuta mai ingusta sau mai lunga (foile si plinta coltului) se schimba la fel si la taiere */
        cutLength: r ? r.lBrut - (r.l - b.length) : b.length - bandL, cutWidth: r ? r.wBrut - (r.w - b.width) : b.width - bandW,
        grain: r?.fibra ?? false, edges: b.edges, perCabinet: boards.length, quantity: boards.length * quantity,
        boardKeys: boards.map((x) => x.key), frames: boards.map((x) => x.frame), ops: b.ops,
        ...(codeKey ? { codeKey, trims: { L1: trim('L1'), L2: trim('L2'), W1: trim('W1'), W2: trim('W2') } } : {}), ...(codeNo ? { codeNo } : {}), ...(program ? { program } : {}),
      });
      boards.forEach((x, frame) => whereIs.set(x.key, { partId, frame }));
    }
    parts.push(...own);
    /* o placa fara nicio cota (corp prea mic pentru cate fronturi are) nu dispare pe tacute din lista si din planul de taiere */
    result.panouri.filter((p) => p.buc > 0 && !validRow(p)).forEach((p) => issues.push({ ...noSize(partName(p.nume), '', p.l1, p.l2), cabinetId: id, cabinetNo: no }));
    own.filter(sizeless).forEach((p) => issues.push({ ...noSize(p.name, p.id, p.cutLength, p.cutWidth), cabinetId: id, cabinetNo: no, partId: p.id }));
    /* masina de spalat vase are in lista doar frontul ei */
    if (construction && corp.tip === 'buc_front_masina_vase') issues.push(dishwasherPlace(Math.round(a.W + construction.fronts.gapMm), construction.carcass.railWidthMm, { cabinetId: id, cabinetNo: no }));
    if (construction && corp.tip === 'buc_front_frigider' && own.some((p) => p.perCabinet > 1)) issues.push(fridgeFronts({ cabinetId: id, cabinetNo: no }));
    if (a.construction) {
      const at = { cabinetId: id, cabinetNo: no }, own = ceilingMm || CEILING_MM, room = lowest || CEILING_MM, standing = Math.ceil(a.H + a.plinth), height = Math.ceil(Math.hypot(a.H + a.plinth, a.D));
      if (standing > own) issues.push(tallerThanRoom(standing, own, a.plinth > 0, at));
      else if (!a.suspended && height > room) issues.push(raising(height, room, at));
    }
    const ours = !!a.construction, runner = construction ? result.liniiFeronerie?.find((l) => l.role === 'DRAWER_BALL_SLIDE')?.nume : undefined;
    /* cutia taiata, nu cea din regula: patul, de pilda, ramane pe glisiere cu bile */
    const boxKind: BoxKind | undefined = !ours ? undefined : a.drawers.some((d) => d.system === 'BOX_SYSTEM') ? 'METAL' : result.constructie?.cutii ? 'HIDDEN' : a.boards.some((b) => b.kind === 'BOX_SIDE') ? 'BALL' : result.constructie?.faraCutie ? a.construction?.drawers.box : undefined;
    cabinets.push({
      id, no, name: String(corp.nume ?? ''), type: String(corp.tip ?? ''), shape: a.shape,
      roomId: corp.cameraId ? String(corp.cameraId) : null, roomName: rooms.get(String(corp.cameraId)) ?? '',
      quantity, W: a.W, H: a.H, D: a.D, G: a.G, plinth: a.plinth, suspended: a.suspended,
      partIds: own.map((p) => p.id), hardware: built.hardware,
      motions: a.motions.map(({ boardKeys, ...m }) => ({ ...m, instances: boardKeys.map((k) => whereIs.get(k)).filter((x): x is { partId: string; frame: number } => !!x) })),
      doors: a.doors, drawers: a.drawers, support: a.support, ...(runner ? { runnerArticle: runner } : {}), ...(boxKind ? { boxKind } : {}), ...(ours && result.deschidere === 'push' ? { push: true } : {}), ...(ours && a.niche ? { niche: { ...a.niche } } : {}), ...(ours && (a.seen?.left || a.seen?.right) ? { seenSides: [...(a.seen.left ? ['LEFT' as const] : []), ...(a.seen.right ? ['RIGHT' as const] : [])] } : {}),
      ...(ours && result.constructie?.plintaProfil ? { plinthProfile: { setbackMm: result.constructie.retragerePlinta, pieces: result.constructie.plintaProfil } } : {}),
      ...(ours ? { noArticle: kindsWithoutArticle(built.hardware, result.constructie?.roluri ?? []) } : {}),
    });
    if (a.construction && result.constructie?.cutii) {
      const asked = Math.min(...a.construction.drawers.sideHeightsMm), made = minDrawerSide(a.construction, a.G);
      if (asked < made && result.constructie.cutii.some((c) => c.h === made)) lowSides.push({ asked, made });
    }
    /* glisiera din pret se monteaza altfel decat cere cutia taiata: o data pe corp */
    for (const reason of new Set(ours && runner ? a.drawers.map((d) => runnerMismatch({ ...a, boxKind }, d.index, runner)) : [])) {
      if (reason && runner) issues.push({ code: 'RUNNER_ARTICLE_MISMATCH', severity: 'WARN', params: { reason, article: runner }, cabinetId: id, cabinetNo: no, message: runnerMismatchText(reason, runner) });
    }
    /* doua exemplare ale aceleiasi piese cu aceeasi problema: un singur rand */
    const told = new Set<string>();
    for (const i of built.issues) {
      const partId = i.partId ?? (i.boardKey ? whereIs.get(i.boardKey)?.partId : undefined);
      const key = JSON.stringify([i.code, partId ?? '', i.params ?? {}]);
      if (told.has(key)) continue;
      told.add(key);
      /* tine de regula si de grosimea placii, nu de corp: o data pe proiect */
      if (i.code === 'HOLE_DEPTH_CUT') { if (!issues.some((x) => x.message === i.message)) issues.push(i); continue; }
      issues.push({ ...i, cabinetId: id, cabinetNo: no, ...(partId ? { partId } : {}) });
    }
  });

  /* o data pe proiect */
  for (const { asked, made } of lowSides.slice(0, 1)) issues.push({ code: 'DRAWER_SIDE_LIST', severity: 'INFO', params: { asked, made }, message: `În lista firmei sunt laterale de sertar de ${asked} mm, dar sub ${made} mm nu mai încap găurile cutiei și glisiera: cutiile joase se fac de ${made} mm.` });

  /* fasiile de cornisa ale camerelor: doar taiere */
  const loose = cut.repere.filter((r) => r.corpNr === 'CAM');
  loose.forEach((r, i) => {
    const edge = (k: string) => (r.muchii[k] === '2' ? '2' : r.muchii[k] === '0.4' ? '0.4' : '') as EdgeBands['L1'];
    parts.push({
      id: `CAM-${String(i + 1).padStart(2, '0')}`, cabinetId: '', cabinetNo: 'CAM', reperId: r.id, name: r.reper, kind: 'CORNICE' as BoardKind, mat: 'front',
      materialId: r.materialId, materialName: r.materialNume, materialCode: r.materialCod, materialKind: r.fel, thickness: r.grosime,
      length: r.l, width: r.w, cutLength: r.lBrut, cutWidth: r.wBrut, grain: r.fibra, edges: { L1: edge('l1'), L2: edge('l2'), W1: edge('w1'), W2: edge('w2') },
      perCabinet: r.buc, quantity: r.buc, boardKeys: [], frames: [], ops: [],
    });
    const p = parts[parts.length - 1];
    if (sizeless(p)) issues.push({ ...noSize(p.name, p.id, p.cutLength, p.cutWidth), partId: p.id });
  });
  return { version: 1, cabinets, parts, materials, issues };
}

/* amprenta calculului (FNV-1a pe 32 de biti, 8 cifre hexa): tot ce schimba o placa taiata sau gaurita — piesele, gaurile la
   sutimea de mm, materialul cu fibra si placa lui, cum se intoarce placa, cotele programelor, panza si marginea. Hartia si
   fisierele cu aceeasi amprenta vin sigur din acelasi calcul */
export function productionFingerprint(model: ProductionModel, rules: ProductionRules, cut: CutSettings): string {
  const op = (o: MachiningOp): string => JSON.stringify(o.kind === 'HOLE'
    ? [o.face, clean(o.p, 2), clean(o.q, 2), o.d, clean(o.depth, 2), !!o.through, o.purpose]
    : [o.face, clean(o.u0, 2), clean(o.v0, 2), clean(o.u1, 2), clean(o.v1, 2), o.width, o.depth, o.purpose]);
  const text = JSON.stringify([
    model.parts.map((p) => [p.id, p.name, p.materialId, p.cutLength, p.cutWidth, p.length, p.width, p.thickness, p.quantity, p.grain, p.edges, p.ops.map(op).sort()]),
    model.cabinets.map((c) => [c.no, c.W, c.H, c.D, c.quantity]), model.materials.map((m) => [m.id, m.code, m.thickness, m.grain, m.sheet]), rules.files, cut,
    ...(rules.lists || rules.machine ? [rules.lists ?? null, rules.machine ?? null, model.parts.map((p) => [p.codeKey, p.codeNo, p.trims])] : []),
  ]);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0').toUpperCase();
}
/* tot ce arata pagina de productie, dintr-un singur calcul */
export function productionResult(offer: AnyRec, catalog: AnyRec, options: AnyRec, rulesInput?: ProductionRulesInput | null, settings?: Partial<CutSettings>): ProductionResult {
  const construction = constructionOf(options), model = buildProduction(offer, catalog, options, rulesInput), rules = rulesFor(rulesInput, construction);
  const resolved = (options.resolved ?? resolveLegacyCatalog(catalog as never)) as { rules?: { kerfMm?: number; nestingMarginMm?: number; minOffcutMm?: number } };
  const cut: CutSettings = {
    kerfMm: num(settings?.kerfMm ?? resolved.rules?.kerfMm, DEFAULT_CUT_SETTINGS.kerfMm),
    marginMm: num(settings?.marginMm ?? resolved.rules?.nestingMarginMm, DEFAULT_CUT_SETTINGS.marginMm),
    minOffcutMm: num(settings?.minOffcutMm ?? resolved.rules?.minOffcutMm, DEFAULT_CUT_SETTINGS.minOffcutMm),
  };
  return { model, plan: optimizeCutting(model.parts, model.materials, cut), rules, ...(construction ? { construction } : {}), fingerprint: productionFingerprint(model, rules, cut) };
}
