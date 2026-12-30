/* Productie: locul barei de haine si al manerelor care nu au gauri in program (docs/23 §11), la corpul facut dupa regulile firmei.
   Modelul stie locul exact, iar bara nu are niciun sablon: aici cotele lui se masoara ca la banc, de la muchia si de la capatul de care se
   pune metrul. Functie pura; propozitiile (romana si engleza) sunt in export/place-texts.ts. */
import { boxOf, clean, type Box3 } from './geometry';
import type { ProductionRules } from './rules';
import type { HardwareItem, ProductionCabinet, ProductionPart } from './types';

export type HardwarePlace =
  /* axul barei: peste fata de sus a fundului si de la muchia din fata a carcasei */
  | { kind: 'RAIL'; up: number; front: number }
  /* maner pe usa: `edge` = de la muchia fara balamale. Usa obisnuita: prima gaura (la buton, chiar gaura lui) de la capatul `end` */
  | { kind: 'DOOR_END'; knob: boolean; edge: number; end: 'TOP' | 'BOTTOM'; first: number }
  /* usa inalta: mijlocul manerului, de la capatul ei de jos; `floor` = cat e de la podea, la corpul care sta pe ea */
  | { kind: 'DOOR_CENTRE'; knob: boolean; edge: number; up: number; floor: number | null }
  /* front de sertar: la mijlocul latimii; `down` = de la marginea de sus, null = si la mijlocul inaltimii */
  | { kind: 'DRAWER'; knob: boolean; down: number | null }
  | { kind: 'FLAP'; knob: boolean; up: number };
export interface PlacedHardware {
  place: HardwarePlace;
  /** indicii din cabinet.hardware care au chiar locul acesta */
  items: number[];
  /** codurile pieselor pe care sta manerul; la bara, gol */
  parts: string[];
  /** la corpul cu despartitoare: in al catelea gol din stanga sta bara */
  gaps?: number[];
  /** aceeasi piesa sta de doua ori in corp, cu manerul in alt loc: care dintre ele */
  row?: 'UPPER' | 'LOWER';
}

/* la usa mai inalta de atat manerul sta la inaltimea mainii, nu la capat (hardware.ts) */
const TALL_DOOR_MM = 1200;
const near = (a: number, b: number): boolean => Math.abs(a - b) <= 0.5;

/** locurile, in ordinea feroneriei; doar ce nu e gaurit de masina si doar la corpul firmei (piesele lui isi stiu felul din lista ei).
    `rules` spune la cat de capat sta manerul; fara ele se ia capatul mai apropiat */
export function hardwarePlaces(c: ProductionCabinet, parts: readonly ProductionPart[], rules?: { handles?: Pick<ProductionRules['handles'], 'doorEndMm'> }): PlacedHardware[] {
  const own = parts.filter((p) => p.cabinetId === c.id);
  if (!own.some((p) => p.codeKey !== undefined)) return [];
  const boxes = own.flatMap((part) => part.frames.map((frame, i) => ({ part, key: part.boardKeys[i], box: boxOf({ frame, length: part.length, width: part.width, thickness: part.thickness }) })));
  const middle = (b: Box3, axis: 0 | 1): number => (b.min[axis] + b.max[axis]) / 2, most = (kind: ProductionPart['kind'], axis: 1 | 2): number => Math.max(...boxes.filter((b) => b.part.kind === kind).map((b) => b.box.max[axis]));
  const bottom = most('BOTTOM', 1), face = most('SIDE', 2), out: (PlacedHardware & { box?: Box3 })[] = [];
  const placeOf = (h: HardwareItem): { place: HardwarePlace; part?: string; box?: Box3; gap?: number } | null => {
    const [x, y, z] = h.position;
    if (h.kind === 'RAIL') {
      if (!Number.isFinite(bottom) || !Number.isFinite(face)) return null;
      const dividers = boxes.filter((b) => b.part.kind === 'DIVIDER' && b.box.min[1] < y && b.box.max[1] > y);
      return { place: { kind: 'RAIL', up: clean(y - bottom, 1), front: clean(face - z, 1) }, ...(dividers.length ? { gap: dividers.filter((b) => middle(b.box, 0) < x).length + 1 } : {}) };
    }
    const on = h.kind === 'HANDLE' && h.boardKey !== undefined ? boxes.find((b) => b.key === h.boardKey) : undefined;
    if (!on) return null;
    const { box, part } = on, knob = h.variant === 'KNOB', half = knob ? 0 : (h.size ?? 0) / 2, down = box.max[1] - y, up = y - box.min[1], at = { part: part.id, box };
    if (part.kind === 'DRAWER_FRONT' || part.kind === 'PULLOUT_FRONT') return { ...at, place: { kind: 'DRAWER', knob, down: near(down, up) ? null : clean(down, 1) } };
    if (part.kind === 'FLAP') return { ...at, place: { kind: 'FLAP', knob, up: clean(up, 1) } };
    if (part.kind !== 'DOOR' || !part.hinge) return null;
    const edge = clean(part.hinge === 'RIGHT' ? x - box.min[0] : box.max[0] - x, 1), wanted = rules?.handles?.doorEndMm, atEnd = wanted === undefined ? Math.min(down, up) - half <= edge + 60 : near(down - half, wanted) || near(up - half, wanted);
    if (!atEnd && up + down > TALL_DOOR_MM) return { ...at, place: { kind: 'DOOR_CENTRE', knob, edge, up: clean(up, 1), floor: c.suspended ? null : clean(y, 1) } };
    const end = wanted !== undefined && near(down - half, wanted) ? 'TOP' : wanted !== undefined && near(up - half, wanted) ? 'BOTTOM' : down <= up ? 'TOP' : 'BOTTOM', first = (end === 'TOP' ? down : up) - half;
    /* pe o usa mai scunda decat manerul nu e niciun loc bun de spus */
    return Math.min(down, up) - half < 0 ? null : { ...at, place: { kind: 'DOOR_END', knob, edge, end, first: clean(first, 1) } };
  };
  c.hardware.forEach((h, i) => {
    const found = h.drilled === false ? placeOf(h) : null;
    if (!found) return;
    const same = out.find((x) => JSON.stringify(x.place) === JSON.stringify(found.place));
    if (!same) { out.push({ place: found.place, items: [i], parts: found.part ? [found.part] : [], ...(found.gap === undefined ? {} : { gaps: [found.gap] }), ...(found.box ? { box: found.box } : {}) }); return; }
    same.items.push(i);
    if (found.part && !same.parts.includes(found.part)) same.parts.push(found.part);
    if (found.gap !== undefined && same.gaps && !same.gaps.includes(found.gap)) same.gaps.push(found.gap);
  });
  return out.map(({ box, ...x }): PlacedHardware => {
    const twins = box ? out.filter((y) => y.box && y.parts.some((p) => x.parts.includes(p))) : [];
    return twins.length < 2 || !box ? x : { ...x, row: middle(box, 1) >= Math.max(...twins.map((y) => middle(y.box as Box3, 1))) - 0.5 ? 'UPPER' : 'LOWER' };
  });
}
