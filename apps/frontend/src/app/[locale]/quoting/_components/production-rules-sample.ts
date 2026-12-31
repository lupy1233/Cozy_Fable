import { production } from '@marketplace/pricing';
import type { QuestionSample } from '../rules/how-we-work/_components/registry';
import { sampleModel as cabinetModel, type SampleExtra } from '../rules/how-we-work/_components/sample-cabinet';
import type { QuoteJoinery, TabRules } from './production-rules-model';

// Productie — corpurile de proba ale filei: aceleasi ca la „Cum lucreaza firma”, trecute prin acelasi drum ca proiectele (regulile
// firmei → pretul → productia). Desenele iau de aici locul gaurilor, deci arata ce se gaureste cu adevarat, nu o formula rescrisa.
// Un corp costa cateva milisecunde.

type AnyRec = Record<string, unknown>;
export type SampleKind = 'base' | 'ballDrawers' | 'metalDrawers' | 'wardrobe';
const SAMPLES: Record<SampleKind, { cabinet: QuestionSample; extra?: SampleExtra }> = {
  base: { cabinet: 'base' },
  ballDrawers: { cabinet: 'drawers', extra: { options: { tipSertar: 'bile' } } },
  metalDrawers: { cabinet: 'drawers', extra: { options: { tipSertar: 'tandembox' } } },
  wardrobe: { cabinet: 'tall', extra: { cabinet: { polite: 2, bara: true } } },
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
  handleAt: number | null;          // mijlocul manerului de pe usa, de la podea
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

// `joinery` = desenul poate arata si cealalta prindere decat cea a firmei; `options` = optiuni in plus ale corpului (testul probeaza
// cu ele si cazurile rare, de ex. spatele vazut)
export function sampleModel(kind: SampleKind, tab: TabRules, joinery: QuoteJoinery = tab.joinery, options: AnyRec = {}): production.ProductionModel | null {
  const { cabinet, extra } = SAMPLES[kind];
  const screw = joinery === 'demontabil' ? 'CAM' : 'EURO';
  const stored = joinery === tab.joinery ? tab.stored : production.applyAnswers(tab.stored, { production: { construction: { joints: { screw } } } });
  return cabinetModel(cabinet, stored, tab.advanced, { ...extra, options: { ...extra?.options, ...options } });
}
// laturile identice sunt o singura piesa, fara „stanga / dreapta”; gaurile ei sunt cele ale laturii stangi
const leftSide = (model: production.ProductionModel) => model.parts.find((p) => p.kind === 'SIDE' && p.position !== 'RIGHT');

// Acelasi corp e cerut de mai multe desene si de lamuriri: se citeste o data pentru aceleasi reguli (acelasi obiect).
const done = new WeakMap<TabRules, Map<string, Sample | null>>();
// null = motorul nu a putut face corpul de proba (desenul ramane atunci fara gauri, pagina merge mai departe)
export function sampleCabinet(kind: SampleKind, tab: TabRules, joinery: QuoteJoinery = tab.joinery): Sample | null {
  const known = done.get(tab) ?? new Map<string, Sample | null>(), key = `${kind} ${joinery}`;
  if (!known.has(key)) known.set(key, read(sampleModel(kind, tab, joinery)));
  done.set(tab, known);
  return known.get(key) ?? null;
}
function read(model: production.ProductionModel | null): Sample | null {
  const find = (k: production.BoardKind, hinge?: production.HingeSide) => model?.parts.find((p) => p.kind === k && (!hinge || p.hinge === hinge));
  const side = model ? faceOf(leftSide(model), 'TOP') : null;
  if (!model || !side) return null;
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
    handleAt: cabinet?.hardware.find((h) => h.kind === 'HANDLE' && h.door !== undefined)?.position[1] ?? null,
  };
}

// laterala din stanga a corpului de proba, desenata ca pe fisa tiparita (SVG din pachetul nostru)
export function sampleSideSvg(kind: SampleKind, tab: TabRules, o: { widthPx: number; locale: production.DrawingLocale; partName: string; boardName: string }): string | null {
  const model = sampleModel(kind, tab), side = model && leftSide(model);
  if (!side) return null;
  try {
    const program = production.programsFor(side, tab.rules.files)[0] ?? null;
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
