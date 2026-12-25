/* Productie: modelul intregului proiect, din aceeasi ciorna si acelasi catalog ca pretul. Placile = randurile platite; fiecare
   piesa stie reperul ei (R…) din lista de debitare. Fara preturi: rezultatul se poate da oricui are voie sa vada proiectul. */
import { listaRepere, verificaNumarPiese } from '../v2/cut-list';
import { calculeazaCorp, optiuniPeCamera } from '../v2/engine';
import { resolveLegacyCatalog } from '../v2/catalog-v1';
import { assembleCabinet } from './assembly';
import { cabinetExtras, num, partName, positive, validRow, type CabinetExtras, type EngineResult } from './engine-result';
import { clean } from './geometry';
import { applyHardware, type HardwareContext } from './hardware';
import { applyJoinery } from './joinery';
import { DEFAULT_CUT_SETTINGS, optimizeCutting } from './optimizer';
import { resolveProductionRules, type ProductionRules, type ProductionRulesInput } from './rules';
import type {
  BoardKind, CabinetAssembly, CutSettings, EdgeBands, HardwareItem, MachiningOp, PlacedBoard, ProductionCabinet, ProductionIssue, ProductionMaterial, ProductionModel, ProductionPart, ProductionResult,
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

export interface CabinetBuild { assembly: CabinetAssembly; hardware: HardwareItem[]; issues: ProductionIssue[] }

/* balamalele pe usa dupa inaltime: aceeasi regula ca in pret */
export function hingeRule(catalog: unknown, options: Record<string, unknown>): HardwareContext['hingesFor'] {
  const resolved = (options.resolved ?? resolveLegacyCatalog(catalog as never)) as { rules?: { hingesByHeight?: { maxHeightMm: number | null; hinges: number }[] } };
  const steps = resolved.rules?.hingesByHeight ?? [];
  return (h) => (steps.find((x) => x.maxHeightMm === null || h <= x.maxHeightMm) ?? steps[steps.length - 1])?.hinges ?? 2;
}

/* un corp: placile la locul lor, gaurile, feroneria asezata, verificarea */
export function buildCabinet(result: EngineResult, extras: CabinetExtras, rules: ProductionRules, thinPanelMm: number, context: HardwareContext): CabinetBuild {
  const assembly = assembleCabinet(result, extras, { thinPanelMm, rules });
  const joints = applyJoinery(assembly, rules, result);
  const fittings = applyHardware(assembly, rules, result, context);
  const hardware = [...joints.hardware, ...fittings.hardware];
  const issues = [...assembly.issues, ...joints.issues, ...fittings.issues, ...validateCabinet(assembly, rules, result, hardware)];
  return { assembly, hardware, issues };
}

const sizeless = (p: ProductionPart): boolean => !(p.length > 0 && p.width > 0 && p.cutLength > 0 && p.cutWidth > 0);
const noSize = (name: string, part: string, l: number, w: number): ProductionIssue => {
  const size = `${clean(l, 1)} × ${clean(w, 1)}`;
  return { code: 'PART_NO_SIZE', severity: 'ERROR', params: { part, name, size }, message: `Piesa ${part ? `${part} ` : ''}„${name}” iese de ${size.replace(/\./g, ',')} mm: nu se poate tăia și lipsește din plan. Verificați cotele corpului și câte fronturi are.` };
};

export function buildProduction(offer: AnyRec, catalog: AnyRec, options: AnyRec, rulesInput?: ProductionRulesInput | null): ProductionModel {
  const rules = resolveProductionRules(rulesInput);
  const context: HardwareContext = { hingesFor: hingeRule(catalog, options) };
  const optionsFor = (optiuniPeCamera as (o: unknown, x: unknown) => (c: unknown) => AnyRec)(offer, options);
  const cut = (listaRepere as unknown as (o: unknown, c: unknown, x: unknown) => { repere: CutRow[]; peMaterial: Record<string, CutGroup> })(offer, catalog, options);
  /* inainte de calcul: peste limita, pretul refuza proiectul la fel */
  (verificaNumarPiese as (x: unknown) => void)(cut.peMaterial);
  const pfl = ((catalog.pfl as AnyRec[] | undefined) ?? []).find((x) => x.activ !== false) ?? ((catalog.pfl as AnyRec[] | undefined) ?? [])[0];
  const thinPanelMm = positive(pfl?.grosime, 3);
  const rooms = new Map(((offer.camere as AnyRec[] | undefined) ?? []).map((c) => [String(c.id), String(c.nume ?? '')]));
  const materials: ProductionMaterial[] = Object.values(cut.peMaterial).map((g) => ({
    id: g.id, name: g.nume, code: g.cod ?? '', supplier: g.furnizor ?? '', kind: g.fel, thickness: g.grosime, grain: !!g.fibra,
    sheet: g.placa ? { length: Math.max(g.placa.latime, g.placa.inaltime), width: Math.min(g.placa.latime, g.placa.inaltime) } : null,
  }));
  const materialById = new Map(materials.map((m) => [m.id, m]));

  const cabinets: ProductionCabinet[] = [];
  const parts: ProductionPart[] = [];
  const issues: ProductionIssue[] = [];
  ((offer.corpuri as AnyRec[] | undefined) ?? []).forEach((corp, index) => {
    const no = `C${index + 1}`;
    const id = String(corp.id ?? no);
    const quantity = Math.max(1, Math.round(num(corp.cantitate, 1)));
    const result = (calculeazaCorp as (c: unknown, k: unknown, o: unknown) => unknown)(corp, catalog, optionsFor(corp)) as EngineResult;
    const built = buildCabinet(result, cabinetExtras(corp), rules, thinPanelMm, context);
    const a = built.assembly;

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
    for (const b of a.boards) { const k = partKey(b); const g = groups.get(k); if (g) g.push(b); else groups.set(k, [b]); }
    const own: ProductionPart[] = [];
    const whereIs = new Map<string, { partId: string; frame: number }>();
    for (const boards of groups.values()) {
      const b = boards[0], r = reperOf.get(b.row);
      const partId = `${no}-${String(own.length + 1).padStart(2, '0')}`;
      const bandL = (b.edges.W1 === '2' ? 2 : 0) + (b.edges.W2 === '2' ? 2 : 0), bandW = (b.edges.L1 === '2' ? 2 : 0) + (b.edges.L2 === '2' ? 2 : 0);
      const material = b.materialId ? materialById.get(b.materialId) : undefined;
      const same = <T,>(f: (x: PlacedBoard) => T): T | undefined => (boards.every((x) => f(x) === f(b)) ? f(b) : undefined);
      const position = same((x) => x.position), hinge = same((x) => x.hinge);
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
      });
      boards.forEach((x, frame) => whereIs.set(x.key, { partId, frame }));
    }
    parts.push(...own);
    /* o placa fara nicio cota (corp prea mic pentru cate fronturi are) nu dispare pe tacute din lista si din planul de taiere */
    result.panouri.filter((p) => p.buc > 0 && !validRow(p)).forEach((p) => issues.push({ ...noSize(partName(p.nume), '', p.l1, p.l2), cabinetId: id, cabinetNo: no }));
    own.filter(sizeless).forEach((p) => issues.push({ ...noSize(p.name, p.id, p.cutLength, p.cutWidth), cabinetId: id, cabinetNo: no, partId: p.id }));
    cabinets.push({
      id, no, name: String(corp.nume ?? ''), type: String(corp.tip ?? ''), shape: a.shape,
      roomId: corp.cameraId ? String(corp.cameraId) : null, roomName: rooms.get(String(corp.cameraId)) ?? '',
      quantity, W: a.W, H: a.H, D: a.D, G: a.G, plinth: a.plinth, suspended: a.suspended,
      partIds: own.map((p) => p.id), hardware: built.hardware,
      motions: a.motions.map(({ boardKeys, ...m }) => ({ ...m, instances: boardKeys.map((k) => whereIs.get(k)).filter((x): x is { partId: string; frame: number } => !!x) })),
      doors: a.doors, drawers: a.drawers, support: a.support,
    });
    /* doua exemplare ale aceleiasi piese cu aceeasi problema: un singur rand */
    const told = new Set<string>();
    for (const i of built.issues) {
      const partId = i.partId ?? (i.boardKey ? whereIs.get(i.boardKey)?.partId : undefined);
      const key = JSON.stringify([i.code, partId ?? '', i.params ?? {}]);
      if (told.has(key)) continue;
      told.add(key);
      issues.push({ ...i, cabinetId: id, cabinetNo: no, ...(partId ? { partId } : {}) });
    }
  });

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
  ]);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0').toUpperCase();
}
/* tot ce arata pagina de productie, dintr-un singur calcul */
export function productionResult(offer: AnyRec, catalog: AnyRec, options: AnyRec, rulesInput?: ProductionRulesInput | null, settings?: Partial<CutSettings>): ProductionResult {
  const model = buildProduction(offer, catalog, options, rulesInput), rules = resolveProductionRules(rulesInput);
  const resolved = (options.resolved ?? resolveLegacyCatalog(catalog as never)) as { rules?: { kerfMm?: number; nestingMarginMm?: number; minOffcutMm?: number } };
  const cut: CutSettings = {
    kerfMm: num(settings?.kerfMm ?? resolved.rules?.kerfMm, DEFAULT_CUT_SETTINGS.kerfMm),
    marginMm: num(settings?.marginMm ?? resolved.rules?.nestingMarginMm, DEFAULT_CUT_SETTINGS.marginMm),
    minOffcutMm: num(settings?.minOffcutMm ?? resolved.rules?.minOffcutMm, DEFAULT_CUT_SETTINGS.minOffcutMm),
  };
  return { model, plan: optimizeCutting(model.parts, model.materials, cut), rules, fingerprint: productionFingerprint(model, rules, cut) };
}
