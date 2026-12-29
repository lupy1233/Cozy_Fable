/* Productie: ce trebuie adus inainte de lucru, numarat din planul de debitare si din modelul 3D (docs/23). NU e lista de
   cumparaturi: nu are articole, coduri de furnizor, blaturi, plinta, sine sau suruburi (acelea sunt in „Necesarul pe furnizor”,
   care numara placile ca in oferta si poate cere mai multe). Fiecare numar spune de unde vine, iar pagina arata amandoua.
   Fara preturi. Functii pure, nimic nu se schimba in model sau in plan. */
import { edgeTotals, type EdgeTotal } from './edge-jobs';
import { cutLines, cutSizeNotes, type CutListLine } from './export/cut-files';
import { HARDWARE_KINDS, type CutPlan, type HardwareItem, type HardwareKind, type ProductionCabinet, type ProductionModel } from './types';
import { blockedParts } from './validate';

export interface OrderSheets {
  materialId: string; name: string; code: string; supplier: string; kind: string;
  thickness: number; grain: boolean;
  length: number; width: number;                 // placa intreaga; lungimea e pe fibra
  sheets: number;                                // cate placi cere planul (cu tot cu cele la fel)
  pieces: number;                                // piesele asezate pe ele
  areaM2: number;                                // aria placilor intregi
  usage: number;                                 // 0…1, media
  lastUsage: number | null;                      // cat se foloseste din cea mai goala placa; null = nicio placa
  unplaced: { partId: string; count: number }[]; // nu incap pe placa: nu sunt numarate mai sus
}
/* materialele care nu se taie din placi (MDF vopsit, sticla): se comanda la cota finita. Codurile P sunt cele din lista de debitare */
export interface OrderReady {
  materialId: string | null; name: string; code: string; kind: string; thickness: number;
  pieces: number;
  areaM2: number;
  lines: CutListLine[];
}
export interface OrderHardware {
  kind: HardwareKind;
  variant: string | null;                        // balamale: FULL / HALF / INSET; manere: BAR / KNOB
  size: number | null;                           // mm: lungimea glisierei si a barei, inaltimea piciorului, distanta manerului
  drilled: boolean;                              // false = se pune dupa sablon, gaurile nu sunt in program
  fromSet: boolean;                              // glisierele din setul sertarului metalic: vin cu el, nu se comanda separat
  unit: 'PIECE' | 'PAIR';
  count: number;                                 // in `unit`
  cabinets: { id: string; no: string; count: number }[];
}
/* piesele a caror cota buna nu e cea din plan: placile de mai sus pot sa nu ajunga */
export interface OrderOtherSizes {
  parts: { partId: string; cabinetId: string; materialId: string | null; quantity: number; mark: 'ERROR' | 'WARN' }[];
  pieces: number;
  sheets: number;                                // cate placi au macar una
}
export interface OrderList {
  sheets: OrderSheets[];
  bands: EdgeTotal[];
  ready: OrderReady[];
  hardware: OrderHardware[];
  otherSizes: OrderOtherSizes;
}

const m2 = (mm2: number): number => Math.round(mm2 / 1e4) / 100;

/* doar aici marimea spune ceva la comanda; la restul e diametrul gaurii din reguli */
const SIZED: ReadonlySet<HardwareKind> = new Set(['RUNNER', 'RAIL', 'LEG', 'HANDLE']);
const KINDS_WITH_VARIANT: ReadonlySet<HardwareKind> = new Set(['HINGE', 'HANDLE']);
const fromMetalSet = (h: HardwareItem, c: ProductionCabinet): boolean => h.kind === 'RUNNER' && c.drawers.some((d) => d.index === h.drawer && d.system === 'BOX_SYSTEM');

/** feroneria din modelul 3D, pe feluri; glisierele in perechi, ca la montaj */
export function hardwareTotals(model: Pick<ProductionModel, 'cabinets'>): OrderHardware[] {
  const rows = new Map<string, OrderHardware>();
  for (const c of model.cabinets) {
    const own = new Map<string, { item: HardwareItem; fromSet: boolean; n: number }>();
    for (const h of c.hardware) {
      const fromSet = fromMetalSet(h, c);
      const key = JSON.stringify([h.kind, KINDS_WITH_VARIANT.has(h.kind) ? h.variant ?? null : null, SIZED.has(h.kind) ? h.size ?? null : null, h.drilled !== false, fromSet]);
      const o = own.get(key);
      if (o) o.n += 1; else own.set(key, { item: h, fromSet, n: 1 });
    }
    for (const [key, { item: h, fromSet, n }] of own) {
      const pair = h.kind === 'RUNNER', count = (pair ? Math.ceil(n / 2) : n) * c.quantity;
      let r = rows.get(key);
      if (!r) {
        r = { kind: h.kind, variant: KINDS_WITH_VARIANT.has(h.kind) ? h.variant ?? null : null, size: SIZED.has(h.kind) ? h.size ?? null : null, drilled: h.drilled !== false, fromSet, unit: pair ? 'PAIR' : 'PIECE', count: 0, cabinets: [] };
        rows.set(key, r);
      }
      r.count += count;
      r.cabinets.push({ id: c.id, no: c.no, count });
    }
  }
  const text = (v: string | null): string => v ?? '';
  return [...rows.values()].sort((a, b) => HARDWARE_KINDS.indexOf(a.kind) - HARDWARE_KINDS.indexOf(b.kind) || (text(a.variant) < text(b.variant) ? -1 : text(a.variant) > text(b.variant) ? 1 : 0)
    || (b.size ?? 0) - (a.size ?? 0) || Number(b.drilled) - Number(a.drilled) || Number(a.fromSet) - Number(b.fromSet));
}

export function orderList(model: ProductionModel, plan: CutPlan): OrderList {
  const materials = new Map(model.materials.map((m) => [m.id, m]));
  const sheets = plan.materials.flatMap((p): OrderSheets[] => {
    const m = materials.get(p.materialId);
    if (!m?.sheet) return [];
    return [{
      materialId: m.id, name: m.name, code: m.code, supplier: m.supplier, kind: m.kind, thickness: m.thickness, grain: m.grain, length: m.sheet.length, width: m.sheet.width,
      sheets: p.sheetCount, pieces: p.pieceCount, areaM2: m2(p.sheetCount * m.sheet.length * m.sheet.width), usage: p.usage,
      lastUsage: p.sheets.length ? Math.min(...p.sheets.map((s) => s.usage)) : null, unplaced: p.unplaced,
    }];
  });

  const ready = new Map<string, OrderReady>();
  for (const line of cutLines(model)) {
    if (line.fromSheet) continue;
    const key = JSON.stringify([line.materialId, line.materialName, line.thickness]);
    let r = ready.get(key);
    if (!r) ready.set(key, (r = { materialId: line.materialId, name: line.materialName, code: line.materialCode, kind: line.materialKind, thickness: line.thickness, pieces: 0, areaM2: 0, lines: [] }));
    r.lines.push(line);
    r.pieces += line.quantity;
  }
  for (const r of ready.values()) r.areaM2 = m2(r.lines.reduce((s, l) => s + l.length * l.width * l.quantity, 0));

  const notes = cutSizeNotes(model), wrong = blockedParts(model), own = model.parts.filter((p) => notes.has(p.id));
  return {
    sheets, bands: edgeTotals(model), ready: [...ready.values()], hardware: hardwareTotals(model),
    otherSizes: {
      parts: own.map((p) => ({ partId: p.id, cabinetId: p.cabinetId, materialId: p.materialId, quantity: p.quantity, mark: wrong.has(p.id) ? 'ERROR' : 'WARN' })),
      pieces: own.reduce((s, p) => s + p.quantity, 0),
      sheets: plan.materials.reduce((s, m) => s + m.sheets.reduce((n, x) => n + (x.pieces.some((p) => notes.has(p.partId)) ? x.repeat : 0), 0), 0),
    },
  };
}
