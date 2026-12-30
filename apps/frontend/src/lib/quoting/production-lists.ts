import { production } from '@marketplace/pricing';
import { isTall } from './production-flow';
import { cabinetRooms, type Cabinet, type Issue, type Part, type ProductionIndex } from './production-model';

// docs/23 — listele statiilor „Livrează” si „Adună corpul”: corpurile pe camere, ce se prinde la fata locului si ce se strange
// pentru un singur corp. Functii pure, din raspunsul de productie; nu stiu greutati, ore sau adrese, deci nu le inventeaza.

export type HardwareRow = production.OrderHardware;

export interface DeliveryRoom {
  key: string;
  name: string;
  /** randurile proiectului; un corp facut de mai multe ori e un rand cu cantitate */
  cabinets: Cabinet[];
  /** cate corpuri se duc, cu tot cu cele la fel */
  count: number;
  wall: Cabinet[];
  /** dintre cele de pe perete, cele carora coltarele de suspendare li se pun dupa sablon */
  hangers: Cabinet[];
  tall: Cabinet[];
  /** fronturi si panouri fara corpul lor (masina de vase, frigider): se prind la montaj */
  loose: Cabinet[];
  /** clapete cu ridicator: ridicatorul se pune dupa sablon */
  lift: Cabinet[];
  bought: Cabinet[];
}

/** stau pe podea si nu se prind de nimic. Oglinda, tot fara corp, se prinde pe perete, deci ramane la „fără corp” */
const FREE_STANDING: ReadonlySet<string> = new Set(['pat', 'masa_libera', 'banca', 'taburet']);

const countOf = (cabinets: readonly Cabinet[]): number => cabinets.reduce((s, c) => s + c.quantity, 0);

export function deliveryRooms(index: ProductionIndex): DeliveryRoom[] {
  return cabinetRooms(index, '', false).map(({ key, name, cabinets }) => {
    const bought = cabinets.filter((c) => index.stateOf(c.id) === 'BOUGHT');
    const own = cabinets.filter((c) => !bought.includes(c));
    const told = (c: Cabinet, code: Issue['code']) => index.issuesOf(c.id).some((i) => i.code === code);
    return {
      key,
      name,
      cabinets,
      count: countOf(cabinets),
      wall: own.filter((c) => c.suspended),
      hangers: own.filter((c) => c.suspended && told(c, 'HANGER_TEMPLATE')),
      tall: own.filter((c) => isTall(c, index.dto.rules, !!index.dto.construction)),
      loose: own.filter((c) => c.support === 'CUT_ONLY' && !FREE_STANDING.has(c.shape)),
      lift: own.filter((c) => told(c, 'LIFT_TEMPLATE')),
      bought,
    };
  });
}

/** fasiile de cornisa ale camerelor: piese fara corp (CAM-01), deci nu sunt la niciun corp din lista */
export const looseStrips = (index: ProductionIndex): Part[] => index.dto.model.parts.filter((p) => !index.cabinets.has(p.cabinetId));

/** feronerie fara gauri in program: se pune dupa sablonul ei */
export const templateHardware = (index: ProductionIndex): HardwareRow[] => production.hardwareTotals(index.dto.model, index.dto.rules).filter((h) => !h.drilled);

export interface CollectList {
  cabinet: Cabinet;
  /** `count` = cate bucati intra intr-un singur corp */
  boards: { part: Part; count: number }[];
  pieces: number;
  /** tot pentru un singur corp */
  hardware: HardwareRow[];
  /** ce nu e in model si nu are cod (bucsele fronturilor); la firma fara regulile ei, gol */
  fittings: production.OrderFitting[];
  /** locul barei si al manerelor fara gauri in program, la corpul facut dupa regulile firmei */
  placed: production.PlacedHardware[];
  /** ce nu e in program: sabloane, ajustari la montaj */
  byHand: Issue[];
}

export function collectList(index: ProductionIndex, cabinetId: string): CollectList | null {
  const cabinet = index.cabinets.get(cabinetId);
  if (!cabinet) return null;
  const boards = index.partsOf(cabinetId).map((part) => ({ part, count: part.perCabinet })), one = { parts: index.dto.model.parts, cabinets: [{ ...cabinet, quantity: 1 }] };
  return {
    cabinet,
    boards,
    pieces: boards.reduce((s, b) => s + b.count, 0),
    hardware: production.hardwareTotals(one, index.dto.rules),
    fittings: production.looseFittings(one),
    placed: production.hardwarePlaces(cabinet, one.parts, index.dto.rules),
    byHand: index.issuesOf(cabinetId).filter((i) => i.severity === 'INFO'),
  };
}

/** corpurile care au ce aduna: placi facute de firma */
export const collectable = (index: ProductionIndex): Cabinet[] => index.dto.model.cabinets.filter((c) => index.partsOf(c.id).length > 0);
