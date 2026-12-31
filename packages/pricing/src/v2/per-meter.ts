/* Estimarea pe metru liniar pe motorul v2 (OR-4 livrabilul 3; o reia serverul in OR-8).
   Portata din src/legacy/rapid.js (COMPOZITII, distribuieModule, estimarePeMetru), cu doua schimbari cerute de docs/20 (OR-8):
   intrarea e stricta (o camera necunoscuta nu mai devine bucatarie, o lungime lipsa nu mai devine 3 m) si avertizarile sunt
   coduri, nu texte. Aici stau compozitia si forma rezultatului; pretul il pune fatada (estimatePerMeterV2 in index.ts), cu
   acelasi lant ca ciorna din spatiul de lucru (cutListV2 → nestedSheets → priceOfferV2), fara import circular. */
import { DEFAULT_OPTIONS, cabinetTypeDef } from './cabinet-types';
import type { ConstructionRules } from './construction';
import { ownCabinet } from './own-cabinet';

/* ------------------------------ compozitiile ------------------------------ */
export type PerMeterRow = 'lower' | 'upper';

/** Un modul al compozitiei: tipul de corp, latimea standard, ponderea in lungime, maximul de bucati, randul (altfel din tip). */
export interface PerMeterModule {
  readonly tip: string;
  readonly latime: number;
  readonly pondere: number;
  readonly maxBuc?: number;
  readonly rand?: PerMeterRow;
}

export interface PerMeterComposition {
  readonly modules: readonly PerMeterModule[];
  /** optiunile camerei estimate (la bucatarie: fara cornisa, fara banda LED) */
  readonly roomOptions: Readonly<Record<string, unknown>>;
}

/** Tipurile de camera cu compozitie (cheile ROOM_TYPE_DEFS; numele afisat il traduce interfata). */
export const PER_METER_ROOM_TYPES = ['bucatarie', 'dormitor', 'dressing', 'living', 'hol', 'baie', 'birou'] as const;
export type PerMeterRoomType = (typeof PER_METER_ROOM_TYPES)[number];

const freeze = <T>(o: T): T => {
  if (o && typeof o === 'object') {
    for (const v of Object.values(o as Record<string, unknown>)) freeze(v);
    Object.freeze(o);
  }
  return o;
};

/* aceleasi module, latimi, ponderi si maxime ca COMPOZITII din aplicatia veche (testul v2-per-meter le compara) */
export const PER_METER_COMPOSITIONS: Readonly<Record<PerMeterRoomType, PerMeterComposition>> = freeze({
  /* pe un modul de 600 mm: un corp de baza (unul din patru cu sertare) si un suspendat */
  bucatarie: {
    modules: [
      { tip: 'buc_baza', latime: 600, pondere: 0.75 },
      { tip: 'buc_sertare', latime: 600, pondere: 0.25 },
      { tip: 'buc_suspendat', latime: 600, pondere: 1 },
    ],
    roomOptions: { cornisa: false, bandouLed: false },
  },
  dormitor: { modules: [{ tip: 'dor_dulap', latime: 1000, pondere: 1 }], roomOptions: {} },
  dressing: {
    modules: [
      { tip: 'dre_modul_polite', latime: 600, pondere: 0.5 },
      { tip: 'dre_modul_bara', latime: 1000, pondere: 0.35 },
      { tip: 'dre_modul_sertare', latime: 600, pondere: 0.15 },
    ],
    roomOptions: {},
  },
  living: {
    modules: [
      { tip: 'liv_comoda_tv', latime: 1600, pondere: 0.45, maxBuc: 1 },
      { tip: 'liv_biblioteca', latime: 900, pondere: 0.55 },
    ],
    roomOptions: {},
  },
  hol: {
    modules: [
      { tip: 'hol_dulap', latime: 600, pondere: 0.7 },
      { tip: 'hol_pantofar', latime: 800, pondere: 0.3 },
    ],
    roomOptions: {},
  },
  baie: {
    modules: [
      { tip: 'bai_masca', latime: 600, pondere: 0.7 },
      { tip: 'bai_coloana', latime: 350, pondere: 0.3 },
    ],
    roomOptions: {},
  },
  birou: {
    modules: [
      { tip: 'bir_birou', latime: 1400, pondere: 0.45, maxBuc: 1 },
      { tip: 'bir_corp_sertare', latime: 400, pondere: 0.2, maxBuc: 2 },
      { tip: 'bir_etajera', latime: 800, pondere: 0.35 },
    ],
    roomOptions: {},
  },
});

/* ------------------------------ limitele ------------------------------ */
/** Lungimea minima (m), ca in aplicatia veche; sub ea estimarea se refuza (vechea o ridica in tacere la 0,6 m). */
export const PER_METER_MIN_METRES = 0.6;
/** Lungimea maxima (m): o estimare la telefon, nu un proiect; la 30 m bucataria (cea mai densa) are 102 corpuri si ~1.000 de
 *  piese la nesting (limita e MAX_NESTED_PIECES = 5.000). */
export const PER_METER_MAX_METRES = 30;
/** Plafonul de corpuri al unei estimari (ciorna accepta 1000); plasa de siguranta pentru o compozitie schimbata: cu tabelul de
 *  azi nu se atinge sub 30 m. Peste el estimarea se refuza cu INVALID_LENGTH. */
export const PER_METER_MAX_CABINETS = 200;
/** Abaterea relativa peste care lungimea construita primeste avertizarea COVERAGE_DIFFERS (8 %, ca in aplicatia veche). */
export const PER_METER_COVERAGE_TOLERANCE = 0.08;
/** Id-ul camerei estimate; corpurile primesc est1, est2 … (la inserarea intr-o ciorna se redenumesc). */
export const PER_METER_ROOM_ID = 'estimate';

/* ------------------------------ distribuirea pe rand ------------------------------ */
/* acelasi num ca motorul (orice valoare ne-numerica devine implicitul) */
const num = (v: unknown, fallback = 0): number => {
  const n = v === null || v === undefined || v === '' ? NaN : Number(v);
  return Number.isFinite(n) ? n : fallback;
};

export interface ModuleAllocation {
  module: PerMeterModule;
  count: number;
}

/** Cate corpuri din fiecare modul intra pe un rand de lungimea data — portul exact al lui distribuieModule (rapid.js).
 *  Se adauga mereu modulul cel mai „in urma” fata de ponderea lui, cat timp randul nu depaseste lungimea cu mai mult de
 *  `tol`; modulul principal (ponderea cea mai mare) exista mereu, la lungimea ceruta daca nu incape la latimea standard;
 *  restul neacoperit de cel putin 200 mm devine un corp la masura din modulul principal. Cu `fillRespectsMax` (compunerea
 *  estimarii, runda 1 2a) restul nu trece de maximul modulului principal: vezi mai jos. Fara optiune: portul exact. */
export function distributeModules(modules: readonly PerMeterModule[], lengthMm: number, tol = 0.08, opts: { fillRespectsMax?: boolean } = {}): ModuleAllocation[] {
  const list = (modules || []).filter((m) => m && num(m.latime, 0) > 0 && num(m.pondere, 1) > 0);
  if (!list.length || !(lengthMm > 0)) return [];
  const weightSum = list.reduce((s, m) => s + num(m.pondere, 1), 0);
  const state = list.map((m) => ({ m, count: 0, target: (lengthMm * num(m.pondere, 1)) / weightSum, customWidth: 0 }));
  const max = lengthMm * (1 + tol);
  let used = 0;
  const main = state.reduce((x, y) => (num(x.m.pondere, 1) >= num(y.m.pondere, 1) ? x : y));
  if (main.m.latime > max && lengthMm >= main.m.latime * 0.6) {
    main.customWidth = Math.max(300, Math.round(lengthMm));
    main.count = 1;
    used += main.customWidth;
  }
  for (let step = 0; step < 500; step++) {
    let best: (typeof state)[number] | null = null;
    let bestDeficit = -Infinity;
    for (const x of state) {
      if (used + x.m.latime > max) continue;
      if (x.m.maxBuc && x.count >= x.m.maxBuc) continue;
      const deficit = x.target - x.count * x.m.latime;
      if (deficit > bestDeficit) {
        best = x;
        bestDeficit = deficit;
      }
    }
    if (!best || bestDeficit <= -best.m.latime / 2) break;
    best.count += 1;
    used += best.m.latime;
  }
  const out: ModuleAllocation[] = state
    .filter((x) => x.count > 0)
    .map((x) => ({ module: x.customWidth ? { ...x.m, latime: x.customWidth } : x.m, count: x.count }));
  const gap = Math.round(lengthMm - used);
  if (!used) return [{ module: { ...main.m, latime: Math.max(300, Math.round(lengthMm)) }, count: 1 }];
  if (gap >= 200) {
    if (!opts.fillRespectsMax || !main.m.maxBuc || main.count < main.m.maxBuc) out.push({ module: { ...main.m, latime: gap }, count: 1 });
    else {
      /* OR-4 etapa 2a, runda 1 (birou-filler-second-desk): modulul principal e la maximul lui (un singur birou, o singura
         comoda TV) → restul nu mai devine inca un principal la masura (in aplicatia veche: un birou de 5–16 m la 12–30 m), ci
         modulul fara maxim cu ponderea cea mai mare, la latimea lui standard, plus un rest la masura de cel putin 200 mm.
         Fara un astfel de modul restul ramane neacoperit (avertizarea de acoperire o spune). */
      const free = state.filter((x) => x !== main && !x.m.maxBuc).reduce<(typeof state)[number] | null>((a, x) => (!a || num(x.m.pondere, 1) > num(a.m.pondere, 1) ? x : a), null);
      if (free) {
        let n = Math.floor(gap / free.m.latime);
        let rest = gap - n * free.m.latime;
        /* un rest sub 200 mm intra in ultimul corp (latime standard + rest): lungimea construita ramane cea veche */
        if (rest < 200 && n > 0) {
          n -= 1;
          rest += free.m.latime;
        }
        if (n) {
          const same = out.find((o) => o.module === free.m);
          if (same) same.count += n;
          else out.push({ module: free.m, count: n });
        }
        if (rest >= 200) out.push({ module: { ...free.m, latime: rest }, count: 1 });
      }
    }
  }
  return out;
}

/* ------------------------------ corpul nou ------------------------------ */
/** Un corp nou de ciorna (forma lui newCabinet din spatiul de lucru), fara materiale: se aplica materialele proiectului. */
export type EstimateCabinet = {
  id: string;
  tip: string;
  cameraId: string;
  latime: number;
  inaltime: number;
  adancime: number;
  latime2?: number;
  cantitate: number;
  usi: number;
  sertare: number;
  polite: number;
  bara?: boolean;
  inaltimeUsi?: number;
  optiuni: Record<string, unknown>;
};

/** Corp nou dintr-un tip al registrului v2 (ca corpNouDinTip din aplicatia veche): cotele tipului, bucatile implicite,
 *  optiunile implicite (DEFAULT_OPTIONS peste care vin implicitele tipului). Fara palId / palFrontId / blatId.
 *  Un tip necunoscut e o eroare de programare (TypeError), nu o rezerva pe „custom”. */
export function newCabinetFromType(tip: string, id: string, cameraId: string): EstimateCabinet {
  const def = cabinetTypeDef(tip);
  if (!def) throw new TypeError(`Unknown cabinet type "${String(tip)}".`);
  const imp = def.implicite || {};
  const optiuni: Record<string, unknown> = {};
  for (const k of Object.keys(DEFAULT_OPTIONS)) optiuni[k] = Object.hasOwn(imp, k) ? imp[k] : DEFAULT_OPTIONS[k];
  return {
    id,
    tip,
    cameraId,
    latime: def.dims.latime,
    inaltime: def.dims.inaltime,
    adancime: def.dims.adancime,
    ...(def.dims.latime2 ? { latime2: def.dims.latime2 } : {}),
    cantitate: 1,
    usi: Number(imp.usi) || 0,
    sertare: Number(imp.sertare) || 0,
    polite: Number(imp.polite) || 0,
    ...(imp.bara ? { bara: true } : {}),
    ...(imp.inaltimeUsi ? { inaltimeUsi: Number(imp.inaltimeUsi) } : {}),
    optiuni,
  };
}

/* ------------------------------ compunerea ------------------------------ */
export type PerMeterErrorCode = 'UNKNOWN_ROOM_TYPE' | 'INVALID_LENGTH';
export interface PerMeterFailure {
  ok: false;
  error: PerMeterErrorCode;
}

export type PerMeterWarning =
  | { code: 'COVERAGE_DIFFERS'; builtMetres: number; requestedMetres: number }
  | { code: 'NO_MODULES' };

export type PerMeterRoom = {
  id: string;
  tip: PerMeterRoomType;
  optiuni: Record<string, unknown>;
};

export interface PerMeterComposed {
  ok: true;
  roomType: PerMeterRoomType;
  requestedMetres: number;
  /** randul cel mai lung (m, la milimetru); pretul pe metru se imparte la el */
  builtMetres: number;
  /** metrii construiti pe fiecare rand (la bucatarie suspendatele sunt randul de sus, deasupra bazei) */
  rows: { lower: number; upper: number };
  room: PerMeterRoom;
  cabinets: EstimateCabinet[];
  warnings: PerMeterWarning[];
}

export type ComposePerMeterResult = PerMeterComposed | PerMeterFailure;

const validLength = (m: unknown): m is number =>
  typeof m === 'number' && Number.isFinite(m) && m >= PER_METER_MIN_METRES && m <= PER_METER_MAX_METRES;

/** Compozitia pentru `metres` metri liniari dintr-un tip de camera. Strict: tipul trebuie sa fie in PER_METER_ROOM_TYPES,
 *  lungimea un numar finit intre PER_METER_MIN_METRES si PER_METER_MAX_METRES (nicio rezerva tacuta). Cu regulile de
 *  constructie ale firmei (`own`), corpurile pornesc de la cotele ei; latimile si numarul lor raman ale compozitiei. */
export function composePerMeter(roomType: string, metres: number, own?: ConstructionRules | null): ComposePerMeterResult {
  if (typeof roomType !== 'string' || !Object.hasOwn(PER_METER_COMPOSITIONS, roomType)) return { ok: false, error: 'UNKNOWN_ROOM_TYPE' };
  const type = roomType as PerMeterRoomType;
  return composeFrom(type, PER_METER_COMPOSITIONS[type], metres, own);
}

/** Compunerea pe o compozitie data (exportata pentru teste; fatada foloseste doar composePerMeter). */
export function composeFrom(roomType: PerMeterRoomType, composition: PerMeterComposition, metres: number, own?: ConstructionRules | null): ComposePerMeterResult {
  if (!validLength(metres)) return { ok: false, error: 'INVALID_LENGTH' };
  /* modulele pe randuri, in ordinea primei aparitii (ca Map-ul din aplicatia veche): suspendatele nu consuma metrii bazei */
  const byRow = new Map<PerMeterRow, PerMeterModule[]>();
  for (const m of composition.modules) {
    const row: PerMeterRow = m.rand ?? (cabinetTypeDef(m.tip)?.superior ? 'upper' : 'lower');
    const list = byRow.get(row) ?? [];
    list.push(m);
    byRow.set(row, list);
  }
  const cabinets: EstimateCabinet[] = [];
  const rows = { lower: 0, upper: 0 };
  for (const [row, modules] of byRow) {
    let rowMm = 0;
    for (const { module, count } of distributeModules(modules, metres * 1000, undefined, { fillRespectsMax: true })) {
      for (let i = 0; i < count; i++) {
        if (cabinets.length >= PER_METER_MAX_CABINETS) return { ok: false, error: 'INVALID_LENGTH' };
        const c = newCabinetFromType(module.tip, `est${cabinets.length + 1}`, PER_METER_ROOM_ID);
        c.latime = module.latime;
        cabinets.push(own ? { ...ownCabinet(c, module.tip, own), latime: module.latime } : c);
        rowMm += module.latime;
      }
    }
    rows[row] = rowMm / 1000;
  }
  const warnings: PerMeterWarning[] = [];
  if (!cabinets.length) warnings.push({ code: 'NO_MODULES' });
  const builtMetres = Math.max(0, rows.lower, rows.upper);
  if (builtMetres > 0 && Math.abs(builtMetres - metres) / metres > PER_METER_COVERAGE_TOLERANCE) {
    warnings.push({ code: 'COVERAGE_DIFFERS', builtMetres, requestedMetres: metres });
  }
  return {
    ok: true,
    roomType,
    requestedMetres: metres,
    builtMetres,
    rows,
    room: { id: PER_METER_ROOM_ID, tip: roomType, optiuni: { ...composition.roomOptions } },
    cabinets,
    warnings,
  };
}

/** Oferta cu o singura camera a compozitiei (copii: motorul nu atinge compozitia intoarsa). */
export function perMeterOffer(c: PerMeterComposed) {
  const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
  return { camere: [copy(c.room)], corpuri: copy(c.cabinets), extra: [] as unknown[], ajustari: {} };
}

/* ------------------------------ rezultatul cu pret ------------------------------ */
/** Totalurile estimarii (lei; ore de atelier). Fara ajustari: net = produse. */
export interface PerMeterTotals {
  products: number;
  net: number;
  vat: number;
  final: number;
  hours: number;
}

/** Date de cost: se scot intregi pentru cine nu vede costurile (QUOTING_COSTS_VIEW). */
export interface PerMeterCosts {
  /** costul de productie (materiale + feronerie + manopera), lei */
  cost: number;
  /** pretul produselor / costul materialelor */
  materialsRatio: number;
  /** tinta raportului (dupa fronturile PAL / MDF) */
  targetRatio: number;
  /** avertizarile ofertei (pretul net fata de cost, cu sume): textele motorului, neschimbate */
  warnings: string[];
}

export interface PerMeterEstimateV2 extends PerMeterComposed {
  totals: PerMeterTotals;
  /** lei pe metru CONSTRUIT, rotunjit la leu (ca in aplicatia veche) */
  perMetre: { net: number; final: number };
  /** avertizarile camerei si ale corpurilor (o data fiecare): textele motorului, neschimbate; pot contine sume */
  engineWarnings: string[];
  /** articolele (si cursul EUR) cu pret neactualizat folosite de estimare, o data fiecare (runda 1 2a: avertizarea lor sta o
   *  data in dialog, nu pe fiecare corp); fara sume */
  stalePrices: PerMeterStalePrice[];
  costs: PerMeterCosts;
}

export interface PerMeterStalePrice {
  id: string;
  name: string;
  days: number;
}

export type EstimatePerMeterV2Result = PerMeterEstimateV2 | PerMeterFailure;

/* forma minima a totalurilor motorului (totaluriOferta) citita aici */
export interface PerMeterEngineTotals {
  produse: number;
  net: number;
  tva: number;
  final: number;
  ore: number;
  cost: number;
  raportMateriale: number;
  raportTinta: number;
  avertizari: unknown[];
  rezultate: { r: { avertizari: unknown[] } }[];
  camereCalc: Record<string, { avertizari: unknown[] } | undefined>;
  preturiVechi?: unknown[];
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const staleOf = (v: unknown): PerMeterStalePrice[] =>
  (Array.isArray(v) ? v : []).filter((x) => x && typeof x === 'object').map((x) => ({ id: String(x.id ?? ''), name: String(x.nume ?? ''), days: Number(x.zile) || 0 }));
const texts = (v: unknown): string[] => (Array.isArray(v) ? v.filter((w): w is string => typeof w === 'string') : []);

/** Rezultatul estimarii din compozitie si totalurile motorului pe oferta ei. */
export function perMeterEstimateFromTotals(c: PerMeterComposed, t: PerMeterEngineTotals): PerMeterEstimateV2 {
  /* ca in aplicatia veche: pe metrii construiti; fara corpuri (NO_MODULES) pe cei ceruti */
  const per = c.builtMetres > 0 ? c.builtMetres : c.requestedMetres;
  const room = texts(t.camereCalc?.[c.room.id]?.avertizari);
  const cabinets = (t.rezultate ?? []).flatMap((x) => texts(x?.r?.avertizari));
  return {
    ...c,
    totals: { products: round2(t.produse), net: round2(t.net), vat: t.tva, final: t.final, hours: t.ore },
    perMetre: { net: Math.round(t.net / per), final: Math.round(t.final / per) },
    engineWarnings: [...new Set([...room, ...cabinets])],
    stalePrices: staleOf(t.preturiVechi),
    costs: { cost: round2(t.cost), materialsRatio: t.raportMateriale, targetRatio: t.raportTinta, warnings: texts(t.avertizari) },
  };
}
