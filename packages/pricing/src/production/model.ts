/* Productie: modelul intregului proiect, din aceeasi ciorna si acelasi catalog ca pretul. Placile = randurile platite; fiecare
   piesa stie reperul ei (R…) din lista de debitare. Fara preturi: rezultatul se poate da oricui are voie sa vada proiectul. */
import { listaRepere } from '../v2/cut-list';
import { calculeazaCorp, optiuniPeCamera } from '../v2/engine';
import { resolveLegacyCatalog } from '../v2/catalog-v1';
import { assembleCabinet } from './assembly';
import { num, positive, validRow, type CabinetExtras, type EngineResult } from './engine-result';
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

/* ce face doua placi sa fie aceeasi piesa: acelasi rand, aceleasi muchii, aceleasi prelucrari */
const opKey = (o: MachiningOp): string => (o.kind === 'HOLE'
  ? `H${o.face}|${clean(o.p, 1)}|${clean(o.q, 1)}|${o.d}|${clean(o.depth, 1)}|${o.through ? 1 : 0}|${o.purpose}`
  : `G${o.face}|${clean(o.u0, 1)}|${clean(o.v0, 1)}|${clean(o.u1, 1)}|${clean(o.v1, 1)}|${o.width}|${o.depth}`);
export const opsSignature = (ops: MachiningOp[]): string => ops.map(opKey).sort().join(';');
const partKey = (b: PlacedBoard): string => [b.row, b.kind, b.edges.L1, b.edges.L2, b.edges.W1, b.edges.W2, opsSignature(b.ops)].join('#');

export function cabinetExtras(cabinet: AnyRec): CabinetExtras {
  const p = cabinet.production as CabinetExtras['production'] | undefined;
  return { bara: !!cabinet.bara, ...(p && typeof p === 'object' ? { production: p } : {}) };
}

export interface CabinetBuild { assembly: CabinetAssembly; hardware: HardwareItem[]; issues: ProductionIssue[] }

/* un corp: placile la locul lor, gaurile, feroneria asezata, verificarea */
/* balamalele pe usa dupa inaltime: aceeasi regula ca in pret */
export function hingeRule(catalog: unknown, options: Record<string, unknown>): HardwareContext['hingesFor'] {
  const resolved = (options.resolved ?? resolveLegacyCatalog(catalog as never)) as { rules?: { hingesByHeight?: { maxHeightMm: number | null; hinges: number }[] } };
  const steps = resolved.rules?.hingesByHeight ?? [];
  return (h) => (steps.find((x) => x.maxHeightMm === null || h <= x.maxHeightMm) ?? steps[steps.length - 1])?.hinges ?? 2;
}

export function buildCabinet(result: EngineResult, extras: CabinetExtras, rules: ProductionRules, thinPanelMm: number, context: HardwareContext): CabinetBuild {
  const assembly = assembleCabinet(result, extras, { thinPanelMm });
  const joints = applyJoinery(assembly, rules, result);
  const fittings = applyHardware(assembly, rules, result, context);
  const hardware = [...joints.hardware, ...fittings.hardware];
  const issues = [...assembly.issues, ...joints.issues, ...fittings.issues, ...validateCabinet(assembly, rules, result, hardware)];
  return { assembly, hardware, issues };
}

export function buildProduction(offer: AnyRec, catalog: AnyRec, options: AnyRec, rulesInput?: ProductionRulesInput | null): ProductionModel {
  const rules = resolveProductionRules(rulesInput);
  const context: HardwareContext = { hingesFor: hingeRule(catalog, options) };
  const optionsFor = (optiuniPeCamera as (o: unknown, x: unknown) => (c: unknown) => AnyRec)(offer, options);
  const cut = (listaRepere as unknown as (o: unknown, c: unknown, x: unknown) => { repere: CutRow[]; peMaterial: Record<string, CutGroup> })(offer, catalog, options);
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
        cutLength: r?.lBrut ?? b.length - bandL, cutWidth: r?.wBrut ?? b.width - bandW,
        grain: r?.fibra ?? false, edges: b.edges, perCabinet: boards.length, quantity: boards.length * quantity,
        boardKeys: boards.map((x) => x.key), frames: boards.map((x) => x.frame), ops: b.ops,
      });
      boards.forEach((x, frame) => whereIs.set(x.key, { partId, frame }));
    }
    parts.push(...own);
    cabinets.push({
      id, no, name: String(corp.nume ?? ''), type: String(corp.tip ?? ''), shape: a.shape,
      roomId: corp.cameraId ? String(corp.cameraId) : null, roomName: rooms.get(String(corp.cameraId)) ?? '',
      quantity, W: a.W, H: a.H, D: a.D, G: a.G, plinth: a.plinth, suspended: a.suspended,
      partIds: own.map((p) => p.id), hardware: built.hardware,
      motions: a.motions.map(({ boardKeys, ...m }) => ({ ...m, instances: boardKeys.map((k) => whereIs.get(k)).filter((x): x is { partId: string; frame: number } => !!x) })),
      doors: a.doors, drawers: a.drawers, support: a.support,
    });
    for (const i of built.issues) {
      const partId = i.partId ?? (i.boardKey ? whereIs.get(i.boardKey)?.partId : undefined);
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
  });
  return { version: 1, cabinets, parts, materials, issues };
}

/* amprenta modelului (FNV-1a pe doua jumatati, 8 cifre hexa): doar ce ajunge la masini — piese, cote, gauri */
export function productionFingerprint(model: ProductionModel): string {
  const text = JSON.stringify([model.parts.map((p) => [p.id, p.name, p.materialId, p.cutLength, p.cutWidth, p.length, p.width, p.thickness, p.quantity, p.edges, opsSignature(p.ops)]), model.cabinets.map((c) => [c.no, c.W, c.H, c.D, c.quantity])]);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0').toUpperCase();
}
/* tot ce arata pagina de productie, dintr-un singur calcul */
export function productionResult(offer: AnyRec, catalog: AnyRec, options: AnyRec, rulesInput?: ProductionRulesInput | null, settings?: Partial<CutSettings>): ProductionResult {
  const model = buildProduction(offer, catalog, options, rulesInput);
  const resolved = (options.resolved ?? resolveLegacyCatalog(catalog as never)) as { rules?: { kerfMm?: number; nestingMarginMm?: number; minOffcutMm?: number } };
  const cut: CutSettings = {
    kerfMm: num(settings?.kerfMm ?? resolved.rules?.kerfMm, DEFAULT_CUT_SETTINGS.kerfMm),
    marginMm: num(settings?.marginMm ?? resolved.rules?.nestingMarginMm, DEFAULT_CUT_SETTINGS.marginMm),
    minOffcutMm: num(settings?.minOffcutMm ?? resolved.rules?.minOffcutMm, DEFAULT_CUT_SETTINGS.minOffcutMm),
  };
  return { model, plan: optimizeCutting(model.parts, model.materials, cut), rules: resolveProductionRules(rulesInput), fingerprint: productionFingerprint(model) };
}
