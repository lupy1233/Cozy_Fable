import { production } from '@marketplace/pricing';
import type { QuoteJoinery, Rules } from './production-rules-model';

// Productie — corpurile de proba ale paginii regulilor: un catalog mic, inventat, trecut prin acelasi motor ca proiectele.
// Desenele iau de aici locul gaurilor, deci arata ce se gaureste cu adevarat, nu o formula rescrisa (de ex. cu primul conector
// la 15 mm motorul il muta la 47, iar randul politei retrase cu 30 mm iese la 69, nu la 37). Un corp costa cateva milisecunde.
// Corpul de baza are plinta, ca in proiecte: ea hotaraste cat de in fata pot sta picioarele.

type AnyRec = Record<string, unknown>;
export type SampleKind = 'base' | 'ballDrawers' | 'metalDrawers' | 'wardrobe';

const board = (id: string, nume: string, grosime: number): AnyRec => ({ id, nume, grosime, latime: 2800, inaltime: 2070, pretPlaca: 1, activ: true, fibra: false });
const article = (id: string): AnyRec => ({ id, nume: id, pret: 1, um: 'buc', activ: true });
const catalogOf = (joinery: QuoteJoinery): AnyRec => ({
  pal: [board('pal', 'PAL alb', 18)], pfl: [board('pfl', 'PFL alb', 3)], cant: [], mdf: [], blaturi: [], consumabile: [],
  feronerie: [article('maner'), article('picior_reglabil')],
  setari: { imbinare: joinery },
});
const CABINETS: Record<SampleKind, AnyRec> = {
  base: { tip: 'buc_baza', latime: 600, inaltime: 742, adancime: 560, usi: 1, polite: 1, sertare: 0, optiuni: { soclu: 'plinta', subBlat: true } },
  ballDrawers: { tip: 'buc_sertare', latime: 600, inaltime: 742, adancime: 560, usi: 0, polite: 0, sertare: 3, optiuni: { soclu: 'picioare', subBlat: true, tipSertar: 'bile' } },
  metalDrawers: { tip: 'buc_sertare', latime: 600, inaltime: 742, adancime: 560, usi: 0, polite: 0, sertare: 3, optiuni: { soclu: 'picioare', subBlat: true, tipSertar: 'tandembox' } },
  wardrobe: { tip: 'dor_dulap', latime: 800, inaltime: 2300, adancime: 600, usi: 2, polite: 2, sertare: 0, bara: true, optiuni: { soclu: 'picioare' } },
};

export interface SampleHole { x: number; y: number; d: number; depth: number; through: boolean; purpose: production.HolePurpose }
// o fata a piesei, cu originea in stanga sus. Laterala stanga din interior: x de la muchia din FATA, y de sus.
// Usa / frontul din fata: x de la muchia cu balamale (stanga). Fundul: x de la capatul din stanga, y de la muchia din fata.
export interface SampleFace { w: number; h: number; holes: SampleHole[] }
export interface Sample {
  side: SampleFace;
  bottom: SampleFace | null;
  door: SampleFace | null;
  drawerFront: SampleFace | null;
  shelf: { front: number; y: number } | null;     // muchia din fata a politei si fata ei de jos, pe laterala
  legs: { W: number; D: number; at: { x: number; y: number }[] };   // axele picioarelor: x de la fata din afara a lateralei stangi, y din fata
  runnerLength: number | null;
}

function faceOf(part: production.ProductionPart | undefined, from: 'TOP' | 'BOTTOM' | 'FLAT'): SampleFace | null {
  if (!part) return null;
  const holes = part.ops.flatMap((o): SampleHole[] => {
    if (o.kind !== 'HOLE' || (o.face !== 'A' && o.face !== 'B')) return [];
    const at = from === 'FLAT' ? { x: o.p, y: o.q } : { x: o.q, y: from === 'TOP' ? o.p : part.length - o.p };
    return [{ ...at, d: o.d, depth: o.depth, through: !!o.through, purpose: o.purpose }];
  });
  return from === 'FLAT' ? { w: part.length, h: part.width, holes } : { w: part.width, h: part.length, holes };
}

// `options` = optiuni in plus ale corpului (testul probeaza cu ele si cazurile rare, de ex. laterala vazuta)
export function sampleModel(kind: SampleKind, rules: Rules, joinery: QuoteJoinery, options: AnyRec = {}): production.ProductionModel {
  const cabinet = CABINETS[kind];
  const offer: AnyRec = {
    camere: [{ id: 'camera', tip: 'bucatarie', nume: '' }],
    corpuri: [{ id: 'proba', cameraId: 'camera', nume: '', cantitate: 1, palId: 'pal', palFrontId: 'pal', ...cabinet, optiuni: { ...(cabinet.optiuni as AnyRec), ...options } }],
  };
  const day = '2027-01-01';
  return production.buildProduction(offer, catalogOf(joinery), { azi: day, today: day }, rules);
}
// laturile identice sunt o singura piesa, fara „stanga / dreapta”; gaurile ei sunt cele ale laturii stangi
const leftSide = (model: production.ProductionModel) => model.parts.find((p) => p.kind === 'SIDE' && p.position !== 'RIGHT');

// Acelasi corp e cerut de mai multe desene si de lamuriri: se calculeaza o data pentru aceleasi reguli (acelasi obiect).
const done = new WeakMap<Rules, Map<string, Sample | null>>();
// null = motorul nu a putut face corpul de proba (desenul ramane atunci fara gauri, pagina merge mai departe)
export function sampleCabinet(kind: SampleKind, rules: Rules, joinery: QuoteJoinery): Sample | null {
  const known = done.get(rules) ?? new Map<string, Sample | null>(), key = `${kind} ${joinery}`;
  if (!known.has(key)) known.set(key, compute(kind, rules, joinery));
  done.set(rules, known);
  return known.get(key) ?? null;
}
function compute(kind: SampleKind, rules: Rules, joinery: QuoteJoinery): Sample | null {
  try {
    const model = sampleModel(kind, rules, joinery);
    const find = (k: production.BoardKind, hinge?: production.HingeSide) => model.parts.find((p) => p.kind === k && (!hinge || p.hinge === hinge));
    const side = faceOf(leftSide(model), 'TOP');
    if (!side) return null;
    const shelf = find('SHELF'), cabinet = model.cabinets[0];
    const top = (cabinet?.plinth ?? 0) + (cabinet?.H ?? 0), front = (cabinet?.D ?? 0) / 2;
    const at = shelf?.frames[0]?.origin;
    return {
      side,
      bottom: faceOf(find('BOTTOM'), 'FLAT'),
      door: faceOf(find('DOOR', 'LEFT'), 'BOTTOM'),
      drawerFront: faceOf(find('DRAWER_FRONT'), 'BOTTOM'),
      // cadrul politei are fata A in jos si muchia lunga v = 0 in fata: originea e pe fata ei de sus
      shelf: at && shelf ? { front: front - at[2], y: top - at[1] + shelf.thickness } : null,
      legs: { W: cabinet?.W ?? 0, D: cabinet?.D ?? 0, at: (cabinet?.hardware ?? []).filter((h) => h.kind === 'LEG').map((h) => ({ x: (cabinet?.W ?? 0) / 2 + h.position[0], y: front - h.position[2] })) },
      runnerLength: cabinet?.hardware.find((h) => h.kind === 'RUNNER')?.size ?? null,
    };
  } catch {
    return null;
  }
}

// laterala din stanga a corpului de proba, desenata ca pe fisa tiparita (SVG din pachetul nostru)
export function sampleSideSvg(kind: SampleKind, rules: Rules, joinery: QuoteJoinery, o: { widthPx: number; locale: production.DrawingLocale; partName: string; boardName: string }): string | null {
  try {
    const model = sampleModel(kind, rules, joinery), side = leftSide(model);
    if (!side) return null;
    const program = production.programsFor(side, rules.files)[0] ?? null;
    return production.partDrawingSvg({ ...side, materialName: o.boardName }, program, { widthPx: o.widthPx, theme: 'screen', maxBoardPx: 360, locale: o.locale, partName: o.partName, pairId: production.mirrorPairOf(model, side)?.id });
  } catch {
    return null;
  }
}

// unde a pus motorul randul din spate al suportilor si picioarele, masurate ca in reguli; null = nu sunt
export function placesOf(sample: Sample | null): { rearRow: number | null; legFront: number | null; legRear: number | null; legSide: number | null } {
  const rows = distinct(holesOf(sample?.side, 'SHELF_PIN').map((h) => h.x)), legs = sample?.legs.at ?? [];
  const xs = legs.map((p) => p.x), ys = legs.map((p) => p.y);
  return {
    rearRow: sample && rows.length > 1 ? sample.side.w - rows[rows.length - 1]! : null,
    legFront: legs.length ? Math.min(...ys) : null, legRear: sample && legs.length ? sample.legs.D - Math.max(...ys) : null, legSide: legs.length ? Math.min(...xs) : null,
  };
}

export const holesOf = (face: SampleFace | null | undefined, ...purposes: production.HolePurpose[]): SampleHole[] => (face?.holes ?? []).filter((h) => purposes.includes(h.purpose));
export const distinct = (values: number[]): number[] => [...new Set(values.map((v) => Math.round(v * 100) / 100))].sort((a, b) => a - b);
