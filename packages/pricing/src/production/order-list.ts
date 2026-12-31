/* Productie: ce trebuie adus inainte de lucru, numarat din planul de debitare si din modelul 3D (docs/23). NU e lista de
   cumparaturi: nu are articole, coduri de furnizor, blaturi, plinta, sine sau suruburi (acelea sunt in „Necesarul pe furnizor”,
   care numara placile ca in oferta si poate cere mai multe). Fiecare numar spune de unde vine, iar pagina arata amandoua.
   Fara preturi. Functii pure, nimic nu se schimba in model sau in plan. */
import type { ConstructionRules } from '../v2/construction';
import { frontBushings, runnerMismatch, runnerReason, type RunnerMount, type RunnerReason } from './drawer-runner';
import { edgeTotals, type EdgeTotal } from './edge-jobs';
import { cutLines, cutSizeNotes, type CutListLine } from './export/cut-files';
import { holeInWorld } from './geometry';
import type { ProductionRules } from './rules';
import { HARDWARE_KINDS, type CutPlan, type HardwareItem, type HardwareKind, type ProductionCabinet, type ProductionModel, type ProductionPart } from './types';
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
  withExtra?: number;                            // placi de comandat, cu rezerva din regulile listei firmei; lipsa = firma nu are regula
}
export interface OrderBand extends EdgeTotal {
  withExtra?: number;                            // metri de comandat, cu rezerva firmei
  code?: string;                                 // codul cantului din lista firmei
}
/* materialele care nu se taie din placi (MDF vopsit, sticla): se comanda la cota finita. Codurile P sunt cele din lista de debitare */
export interface OrderReady {
  materialId: string | null; name: string; code: string; kind: string; thickness: number;
  pieces: number;
  areaM2: number;
  lines: CutListLine[];
}
/** CATALOG = nu exista articol pentru felul acesta; PRICE = catalogul ii stie rolul, dar pretul corpului nu il are (de pilda excentricul,
    la firma care nu il are activ in catalogul ei) */
export type NotPriced = 'CATALOG' | 'PRICE';
export interface OrderHardware {
  kind: HardwareKind;
  variant: string | null;                        // balamale: FULL / HALF / INSET; manere: BAR / KNOB
  size: number | null;                           // mm: lungimea glisierei si a barei, inaltimea piciorului, distanta manerului
  drilled: boolean;                              // false = se pune dupa sablon, gaurile nu sunt in program
  fromSet: boolean;                              // glisierele din setul sertarului metalic: vin cu el, nu se comanda separat
  /* cutia firmei din placa, pe glisiere ascunse sau pe laterala (cu bile): codul glisierei ascunse, pe lungimea ei, sau de ce lipseste;
     articolul care e in pret, cand e altul, si cum se monteaza el, cand cutia e taiata pentru celalalt fel */
  hidden?: true;
  side?: true;
  push?: true;                                   // glisiera ascunsa care se deschide prin apasare
  article?: string;
  missing?: RunnerReason;
  priced?: string;
  mismatch?: RunnerMount;
  /* felul acesta nu e in pretul corpului, deci nici in „Necesarul pe furnizor”; de ce */
  notPriced?: NotPriced;
  unit: 'PIECE' | 'PAIR';
  count: number;                                 // in `unit`
  cabinets: { id: string; no: string; count: number }[];
}
/* ce se monteaza la corpul firmei, dar nu e nici in model, nici in pret: codul lipseste, iar gaurile se dau de mana */
export interface OrderFitting { kind: 'FRONT_BUSHING'; count: number; cabinets: { id: string; no: string; count: number }[] }
/* piesele a caror cota buna nu e cea din plan: placile de mai sus pot sa nu ajunga */
export interface OrderOtherSizes {
  parts: { partId: string; cabinetId: string; materialId: string | null; quantity: number; mark: 'ERROR' | 'WARN' }[];
  pieces: number;
  sheets: number;                                // cate placi au macar una
}
export interface OrderList {
  sheets: OrderSheets[];
  bands: OrderBand[];
  ready: OrderReady[];
  hardware: OrderHardware[];
  fittings?: OrderFitting[];                     // lipseste cand nu e niciuna
  otherSizes: OrderOtherSizes;
  /* cat se comanda in plus dupa regulile listei firmei, %; necesarul ramane in `sheets` si `metres` */
  extra?: { sheetsPct: number; bandPct: number };
}

const m2 = (mm2: number): number => Math.round(mm2 / 1e4) / 100;

/* doar aici marimea spune ceva la comanda; la restul e diametrul gaurii din reguli */
const SIZED: ReadonlySet<HardwareKind> = new Set(['RUNNER', 'RAIL', 'LEG', 'HANDLE']);
/* bolturile au mai multe lungimi doar cand firma are alta distanta pana la excentric decat cea obisnuita: atunci fiecare lungime se cumpara separat */
const USUAL_BOLT_MM = 34;
const orderSize = (h: HardwareItem): number | null => (SIZED.has(h.kind) || (h.kind === 'CAM_BOLT' && h.size !== USUAL_BOLT_MM) ? h.size ?? null : null);
const KINDS_WITH_VARIANT: ReadonlySet<HardwareKind> = new Set(['HINGE', 'HANDLE']);
const fromMetalSet = (h: HardwareItem, c: ProductionCabinet): boolean => h.kind === 'RUNNER' && c.drawers.some((d) => d.index === h.drawer && d.system === 'BOX_SYSTEM');

/* glisiera ascunsa Häfele Matrix UM A30: codul dupa lungime (la 270 nu avem unul) */
const MATRIX_UM_A30: Readonly<Record<number, string>> = { 300: '433.03.751', 350: '433.03.752', 400: '433.03.753', 450: '433.03.754', 500: '433.03.755', 550: '433.03.756' };
/* varianta care se deschide prin apasare: aceleasi lungimi, alt sir de coduri */
const MATRIX_UM_A30_PUSH: Readonly<Record<number, string>> = { 300: '433.03.771', 350: '433.03.772', 400: '433.03.773', 450: '433.03.774', 500: '433.03.775', 550: '433.03.776' };
const UM_A30 = /matrix\s+um\s+a30/i;
export type RunnerFacts = Pick<OrderHardware, 'hidden' | 'side' | 'push' | 'article' | 'missing' | 'priced' | 'mismatch'>;
/** ce glisiere cere sertarul unui corp facut dupa regulile firmei; null = corpul nu e al ei sau nu e nimic de spus. Pretul poate avea alt
    articol: numele lui se spune alaturi, iar cand se monteaza altfel decat cere cutia taiata, si asta. Cand e chiar glisiera confirmata,
    codul ajunge. Codul se da doar glisierei obisnuite: la sertarul lat si la cel de sub cuptor e alta, fara cod. Cand cutia nu are loc
    sub cuptor, nici felul glisierei nu se stie */
export function runnerFacts(c: ProductionCabinet, h: HardwareItem, rules?: { runners?: Pick<ProductionRules['runners'], 'ball'> }): RunnerFacts | null {
  const priced = c.runnerArticle;
  if (h.kind !== 'RUNNER' || !c.boxKind) return null;
  if (fromMetalSet(h, c)) return priced ? { priced } : null;
  const boxed = !c.drawers.some((d) => d.index === h.drawer && d.noBox), hidden = boxed && c.boxKind === 'HIDDEN', side = boxed && c.boxKind === 'BALL', push = hidden && !!c.push, reason = runnerReason(c, h.drawer);
  const size = Math.round(h.size ?? 0), code = hidden && rules?.runners?.ball === 'MATRIX_UM_A30' ? (push ? MATRIX_UM_A30_PUSH : MATRIX_UM_A30)[size] : undefined;
  const missing = reason === 'PUSH' && code ? null : hidden || reason === 'UNDER_OVEN' ? reason : null, article = missing ? undefined : code;
  const same = !!article && !!priced && UM_A30.test(priced) && new RegExp(`(^|\\D)${size}(\\D|$)`).test(priced) && (!push || /push|ap[aă]sare/i.test(priced));
  const mismatch = runnerMismatch(c, h.drawer, priced);
  return { ...(hidden ? { hidden: true } : side ? { side: true } : {}), ...(push ? { push: true } : {}), ...(article ? { article } : {}), ...(missing ? { missing } : {}), ...(priced && !same ? { priced } : {}), ...(mismatch ? { mismatch } : {}) };
}

/* felurile pentru care catalogul nu are nici macar un rol */
const NO_ROLE: ReadonlySet<HardwareKind> = new Set<HardwareKind>(['SEEN_JOINT', 'RAFIX']);
/** felul de feronerie pe care pretul corpului nu il are, si de ce; ce lipseste din pret spune modelul (`noArticle`) */
export const notPriced = (c: Pick<ProductionCabinet, 'noArticle'>, kind: HardwareKind): Pick<OrderHardware, 'notPriced'> => (c.noArticle?.includes(kind) ? { notPriced: NO_ROLE.has(kind) ? 'CATALOG' : 'PRICE' } : {});

/** ce se comanda separat, fara cod; gol = nimic */
export function looseFittings(model: Pick<ProductionModel, 'cabinets' | 'parts'>): OrderFitting[] {
  const cabinets = model.cabinets.flatMap((c) => { const count = frontBushings(model.parts, c) * c.quantity; return count ? [{ id: c.id, no: c.no, count }] : []; });
  return cabinets.length ? [{ kind: 'FRONT_BUSHING', count: cabinets.reduce((n, c) => n + c.count, 0), cabinets }] : [];
}

/** gaurile glisierei din laterale: toate in program, doar o parte (una nu a avut loc, iar avertizarea spune care) sau niciuna */
export function runnerHoles(c: Pick<ProductionCabinet, 'id'>, h: HardwareItem, parts: readonly ProductionPart[]): 'ALL' | 'SOME' | 'NONE' {
  if (h.drilled !== false) return 'ALL';
  const here = (p: ProductionPart): boolean => p.cabinetId === c.id && !p.kind.startsWith('BOX_') && p.frames.some((frame) => p.ops.some((o) => o.kind === 'HOLE' && o.purpose === 'RUNNER' && Math.abs(holeInWorld({ ...p, frame }, o).mouth[1] - h.position[1]) < 0.6));
  return parts.some(here) ? 'SOME' : 'NONE';
}

/** feroneria din modelul 3D, pe feluri; glisierele in perechi, ca la montaj */
export function hardwareTotals(model: Pick<ProductionModel, 'cabinets'> & Partial<Pick<ProductionModel, 'parts'>>, rules?: { runners?: Pick<ProductionRules['runners'], 'ball'> }): OrderHardware[] {
  const rows = new Map<string, OrderHardware>();
  for (const c of model.cabinets) {
    const own = new Map<string, { item: HardwareItem; drilled: boolean; fromSet: boolean; facts: RunnerFacts & Pick<OrderHardware, 'notPriced'>; n: number }>();
    for (const h of c.hardware) {
      const fromSet = fromMetalSet(h, c), facts = { ...runnerFacts(c, h, rules), ...notPriced(c, h.kind) };
      /* la corpul firmei, glisiera careia ii lipseste o gaura nu se pune dupa sablon: se prinde in celelalte */
      const drilled = h.drilled !== false || (h.kind === 'RUNNER' && !!c.boxKind && runnerHoles(c, h, model.parts ?? []) === 'SOME');
      const key = JSON.stringify([h.kind, KINDS_WITH_VARIANT.has(h.kind) ? h.variant ?? null : null, orderSize(h), drilled, fromSet, facts]);
      const o = own.get(key);
      if (o) o.n += 1; else own.set(key, { item: h, drilled, fromSet, facts, n: 1 });
    }
    for (const [key, { item: h, drilled, fromSet, facts, n }] of own) {
      const pair = h.kind === 'RUNNER' || h.kind === 'HANGER', count = (pair ? Math.ceil(n / 2) : n) * c.quantity;
      let r = rows.get(key);
      if (!r) {
        r = { kind: h.kind, variant: KINDS_WITH_VARIANT.has(h.kind) ? h.variant ?? null : null, size: orderSize(h), drilled, fromSet, ...facts, unit: pair ? 'PAIR' : 'PIECE', count: 0, cabinets: [] };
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

/* ------------------------------ „Necesarul pe furnizor” ------------------------------ */
interface NeedRow { id: string; lungime?: number | null; nume: string; cod: string; furnizor: string; buc: number; um?: string; pret?: number; val?: number }
const NO_SUPPLIER = 'Fără furnizor';
const OTHER_RUNNER: Readonly<Record<RunnerReason, string>> = { HEAVY: 'Glisieră pentru sarcină mare', UNDER_OVEN: 'Glisieră pentru sertarul de sub cuptor', PUSH: 'Glisieră ascunsă' };
/** Glisierele care nu sunt cele obisnuite (sertarul lat, cel de sub cuptor, cel care se deschide prin apasare) ies din randul articolului
    obisnuit pe randul lor, ca pe fise: altfel s-ar cumpara si el, si ea. Codul se scrie cand se stie. Pretul ramane cel din oferta, deci
    totalul nu se schimba */
export function runnersApart<T extends { feronerie: object }>(needs: T, model: Pick<ProductionModel, 'cabinets'>, rules?: { runners?: Pick<ProductionRules['runners'], 'ball'> }): T {
  type Apart = { reason: RunnerReason; push: boolean; code: string | null; n: number };
  const articles = new Map<string, { size: number | null; total: number; apart: Map<string, Apart> }>();
  for (const c of model.cabinets) for (const h of c.runnerArticle ? hardwareTotals({ cabinets: [c] }, rules) : []) {
    if (h.kind !== 'RUNNER' || h.fromSet) continue;
    const key = JSON.stringify([c.runnerArticle, h.size]), a = articles.get(key) ?? { size: h.size, total: 0, apart: new Map<string, Apart>() };
    a.total += h.count;
    const reason = h.missing ?? (h.push ? 'PUSH' : null);
    if (reason) { const of = `${reason}${h.push && reason !== 'PUSH' ? '+PUSH' : ''}`, one = a.apart.get(of) ?? { reason, push: !!h.push, code: h.missing ? null : h.article ?? null, n: 0 }; one.n += h.count; a.apart.set(of, one); }
    articles.set(key, a);
  }
  const apart: NeedRow[] = [], feronerie: Record<string, NeedRow[]> = {};
  for (const [supplier, rows] of Object.entries(needs.feronerie as Record<string, NeedRow[]>)) {
    const kept = rows.flatMap((row) => {
      const key = JSON.stringify([row.nume, row.lungime ?? null]), a = articles.get(key);
      if (!a?.apart.size) return [row];
      articles.delete(key);
      /* reteta firmei poate cere altfel decat o pereche la sertar (de pilda doua bucati) */
      const each = Number.isInteger(row.buc / a.total) ? row.buc / a.total : 1, sized = (r: NeedRow, buc: number): NeedRow => ({ ...r, buc, val: buc * (r.pret ?? 0) });
      const coded: NeedRow[] = [];
      let left = row.buc;
      for (const [of, { reason, push, code, n }] of a.apart) {
        const buc = Math.min(left, n * each);
        left -= buc;
        if (!(buc > 0)) continue;
        /* codul e al glisierei confirmate de firma: sta la furnizorul randului doar cand si articolul din pret e tot ea */
        const known = !!code && UM_A30.test(row.nume), nume = `${OTHER_RUNNER[reason]}${push ? ' pentru deschidere prin apăsare' : ''}${a.size ? `, ${Math.round(a.size)} mm` : ''}${code ? '' : ' (cod lipsă: cereți-l furnizorului)'}`;
        (known ? coded : apart).push(sized({ ...row, id: `${row.id}@${of}`, nume, cod: code ?? '', furnizor: known ? row.furnizor : '' }, buc));
      }
      return [...(left > 0 ? [sized(row, left)] : []), ...coded];
    });
    if (kept.length) feronerie[supplier] = kept;
  }
  if (apart.length) feronerie[NO_SUPPLIER] = [...(feronerie[NO_SUPPLIER] ?? []), ...apart];
  return { ...needs, feronerie };
}

/* necesarul si rezerva firmei: placile se comanda intregi, metrii la centimetru, amandoua in sus */
const withExtra = (need: number, pct: number, step: number): number => Math.round(Math.ceil((need * (1 + pct / 100)) / step - 1e-6) * step * 100) / 100;

/** `rules.lists` (doar la firma cu regulile ei de constructie) adauga cat se comanda in plus si codurile cantului; `construction` = grosimea
    adevarata a cantului. Fara ele lista e cea dinainte: necesarul */
export function orderList(model: ProductionModel, plan: CutPlan, rules?: Partial<Pick<ProductionRules, 'lists' | 'runners'>>, construction?: ConstructionRules | null): OrderList {
  const lists = rules?.lists, materials = new Map(model.materials.map((m) => [m.id, m]));
  const sheets = plan.materials.flatMap((p): OrderSheets[] => {
    const m = materials.get(p.materialId);
    if (!m?.sheet) return [];
    return [{
      materialId: m.id, name: m.name, code: m.code, supplier: m.supplier, kind: m.kind, thickness: m.thickness, grain: m.grain, length: m.sheet.length, width: m.sheet.width,
      sheets: p.sheetCount, pieces: p.pieceCount, areaM2: m2(p.sheetCount * m.sheet.length * m.sheet.width), usage: p.usage,
      lastUsage: p.sheets.length ? Math.min(...p.sheets.map((s) => s.usage)) : null, unplaced: p.unplaced,
      ...(lists ? { withExtra: withExtra(p.sheetCount, lists.extraSheetsPct, 1) } : {}),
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
  const fittings = looseFittings(model), bands = edgeTotals(model, construction).map((b): OrderBand => (lists ? { ...b, withExtra: withExtra(b.metres, lists.extraBandPct, 0.01), code: b.band === '2' ? lists.bandThick : lists.bandThin } : b));
  return {
    sheets, bands, ready: [...ready.values()], hardware: hardwareTotals(model, rules?.runners ? { runners: rules.runners } : undefined), ...(fittings.length ? { fittings } : {}),
    ...(lists ? { extra: { sheetsPct: lists.extraSheetsPct, bandPct: lists.extraBandPct } } : {}),
    otherSizes: {
      parts: own.map((p) => ({ partId: p.id, cabinetId: p.cabinetId, materialId: p.materialId, quantity: p.quantity, mark: wrong.has(p.id) ? 'ERROR' : 'WARN' })),
      pieces: own.reduce((s, p) => s + p.quantity, 0),
      sheets: plan.materials.reduce((s, m) => s + m.sheets.reduce((n, x) => n + (x.pieces.some((p) => notes.has(p.partId)) ? x.repeat : 0), 0), 0),
    },
  };
}
