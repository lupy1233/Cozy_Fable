/* Productie: textele desenelor. Romana e implicita (documentele sunt mereu in romana); engleza e pentru interfata in engleza. */
import { bandMm, type ConstructionRules } from '../../v2/construction';
import type { WorldSide } from '../programs';
import type { EdgeBand, GrooveOp, HolePurpose, ProductionPart } from '../types';
import type { HoleTableFace } from './drawing';

export type DrawingLocale = 'ro' | 'en';
type Hand = 'HINGES_LEFT' | 'HINGES_RIGHT' | 'HINGES_TOP' | 'PIECE_LEFT' | 'PIECE_RIGHT';
export interface DrawingTexts {
  purposes: Record<HolePurpose, string>;
  faces: Record<HoleTableFace, string>;
  grooves: Record<GrooveOp['purpose'], string>;
  sides: Record<WorldSide, string>;                 // cuvintele de pe marginile desenului
  between: Record<WorldSide, string>;               // incotro priveste fata unei piese fara „interior” si „exterior”
  frontBack: string; frontFace: string; inside: string; outside: string;
  up: (face: string) => string;
  finished: (size: string) => string; toCut: (size: string) => string; pieces: (n: number) => string;
  over: Record<'LONG' | 'SHORT', string>;
  sideOne: (over: string) => string; sideTwo: (over: string) => string; beforeBanding: (size: string) => string;
  hand: Record<Hand, string>; pair: (what: string, id: string) => string; notTheOther: (what: string) => string;
  manyPlaces: (n: number) => string; noHoles: string; band: (mm: string) => string; through: string; fromBelow: (axis: string, along: string, z: string) => string;
  grain: string; origin: string; grainAlong: (mm: string) => string; edgeHole: string; doubleCircle: string; wordsMean: string; notAllFit: string;
  holes: (n: number) => string; grooveCount: (n: number) => string; inMm: string; deep: (mm: string) => string;
  groove: (width: string, depth: string, below?: boolean) => string; axisFrom: (x0: string, y0: string, x1: string, y1: string) => string;
  title: (id: string, name: string, finished: string, up: string, side: number | null) => string;
  /* doar la piesele facute dupa regulile firmei */
  own: Partial<Record<HolePurpose, string>>; cupDowel: string; bandKind: Record<Exclude<EdgeBand, ''>, string>;
  below: string; dashedCircle: string; onePass: string;                    // masina care da ambele fete dintr-o trecere
  /* placa din planul de debitare */
  offcutTitle: (size: string) => string; offcut: (size: string) => string; turned: string; sheetGrain: string;
  sheetTitle: (index: number, material: string, pieces: number, usage: number) => string;
  /* vederile corpului */
  isoTitle: (no: string, name: string, apart: boolean) => string; frontTitle: (no: string, name: string, size: string) => string;
  noParts: string; notSeen: (parts: string) => string;
}

const RO: DrawingTexts = {
  purposes: {
    CAM: 'Excentric', CAM_BOLT_EDGE: 'Bolț excentric, în muchie', CAM_BOLT_FACE: 'Bolț excentric, în placă', CONFIRMAT_FACE: 'Confirmat, trecere', CONFIRMAT_EDGE: 'Confirmat, în muchie',
    DOWEL_FACE: 'Diblu, în placă', DOWEL_EDGE: 'Diblu, în muchie', SHELF_PIN: 'Suport de poliță', HINGE_CUP: 'Cupa balamalei', HINGE_SCREW: 'Șurub balama', HINGE_PLATE: 'Plăcuța balamalei',
    RUNNER: 'Glisieră', HANDLE: 'Mâner', RAIL: 'Bară de haine', LEG: 'Picior', LIFT: 'Mecanism de ridicare', HANGER: 'Colțar de suspendare', OTHER: 'Altă gaură',
    SEEN_CUP: 'Carcasa prinderii Ø25', SEEN_SCREW: 'Șurubul prinderii Ø25, în muchie', RAFIX_HOUSING: 'Rafix, carcasa', RAFIX_BOLT: 'Rafix, bolțul', MARK: 'Semn de poziție',
  },
  faces: { SUS: 'de sus', STANGA: 'muchia din stânga', DREAPTA: 'muchia din dreapta', MUCHIE_JOS: 'muchia de jos a desenului', MUCHIE_SUS: 'muchia de sus a desenului' },
  grooves: { BACK: 'Canal pentru spate', BOTTOM: 'Canal pentru fund', OTHER: 'Canal' },
  sides: { FRONT: 'FAȚĂ', BACK: 'SPATE', TOP: 'SUS', BOTTOM: 'JOS', LEFT: 'STÂNGA', RIGHT: 'DREAPTA' },
  between: { TOP: 'fața de deasupra', BOTTOM: 'fața de dedesubt', LEFT: 'fața din stânga', RIGHT: 'fața din dreapta', FRONT: 'fața dinspre cameră', BACK: 'fața dinspre perete' },
  frontBack: 'spatele frontului', frontFace: 'fața văzută a frontului', inside: 'fața interioară', outside: 'fața exterioară',
  up: (face) => `${face} în sus`,
  finished: (size) => `Cotă finită ${size} mm`, toCut: (size) => `De tăiat ${size} mm`, pieces: (n) => `${n} buc.`,
  over: { LONG: 'lungă (marginea de jos ajunge sus)', SHORT: 'scurtă (stânga ajunge în dreapta)' },
  sideOne: (over) => `Partea 1 din 2. Se găurește pe ambele fețe: după partea 1 întoarceți placa peste latura ${over}.`,
  sideTwo: (over) => `Partea 2 din 2. Placa este întoarsă peste latura ${over}. Găurile de trecere și cele din muchii se fac la partea 1.`,
  beforeBanding: (size) => `Se găurește înainte de cant: cotele de pe desen sunt ale plăcii tăiate, ${size} mm.`,
  hand: { HINGES_LEFT: 'Balamale pe STÂNGA', HINGES_RIGHT: 'Balamale pe DREAPTA', HINGES_TOP: 'Balamale SUS', PIECE_LEFT: 'Piesă de STÂNGA', PIECE_RIGHT: 'Piesă de DREAPTA' },
  pair: (what, id) => `${what ? `${what}. ` : ''}Perechea în oglindă este ${id}: nu le schimbați între ele.`,
  notTheOther: (what) => `${what}: nu o confundați cu cea de pe partea cealaltă.`,
  manyPlaces: (n) => `Aceeași piesă se montează în ${n} locuri, întoarsă diferit: de aceea nu toate marginile au nume.`,
  noHoles: 'Fără găuri.', band: (t) => `cant ${t} mm`, through: 'străpunsă', fromBelow: (axis, along, z) => `${axis} ${along}, la ${z} mm de fața de jos`,
  grain: 'fibră', origin: 'originea (0, 0): colțul din stânga jos', grainAlong: (t) => `fibra: pe latura de ${t} mm, nu se rotește`,
  edgeHole: 'gaură în muchie, la scară', doubleCircle: 'cerc dublu: gaură străpunsă', wordsMean: 'cuvintele de pe margini: cum stă piesa în corp',
  notAllFit: 'Pe margini nu au încăput toate cotele: restul sunt în tabel.',
  holes: (n) => `Găuri: ${n}`, grooveCount: (n) => `Canale: ${n}`, inMm: 'Cote în mm, de la origine', deep: (t) => `× ${t} mm adâncime`,
  groove: (w, d, below) => `${w} mm lățime × ${d} mm adâncime, ${below ? 'pe fața dinspre masă' : 'de sus'}`, axisFrom: (x0, y0, x1, y1) => `axul de la X ${x0}, Y ${y0} la X ${x1}, Y ${y1}`,
  title: (id, name, finished, up, side) => `Desenul piesei ${id}, ${name}: ${finished}, ${up}${side ? `, partea ${side} din 2` : ''}`,
  own: { CONFIRMAT_FACE: 'Euroșurub 7 × 50, trecere', CONFIRMAT_EDGE: 'Euroșurub 7 × 50, în muchie' }, cupDowel: 'Diblul cupei', bandKind: { '0.4': 'cant subțire', '2': 'cant gros' },
  below: 'pe fața dinspre masă', dashedCircle: 'cerc întrerupt: gaură pe fața dinspre masă', onePass: 'Placa nu se întoarce: mașina dă găurile din ambele fețe dintr-o trecere.',
  offcutTitle: (size) => `Rest de păstrat ${size} mm`, offcut: (size) => `rest ${size}`, turned: 'rotită', sheetGrain: 'fibra',
  sheetTitle: (index, material, pieces, usage) => `Placa ${index}, ${material}: ${pieces} piese, folosită ${usage} %`,
  isoTitle: (no, name, apart) => `Corpul ${no}, ${name}: vedere izometrică${apart ? ', cu piesele depărtate' : ''}`, frontTitle: (no, name, size) => `Corpul ${no}, ${name}: vedere din față, ${size} mm`,
  noParts: 'Corpul nu are piese desenate.', notSeen: (parts) => `Nu se văd în desen: ${parts}.`,
};

const EN: DrawingTexts = {
  purposes: {
    CAM: 'Cam', CAM_BOLT_EDGE: 'Cam bolt, in the edge', CAM_BOLT_FACE: 'Cam bolt, in the face', CONFIRMAT_FACE: 'Confirmat, clearance', CONFIRMAT_EDGE: 'Confirmat, in the edge',
    DOWEL_FACE: 'Dowel, in the face', DOWEL_EDGE: 'Dowel, in the edge', SHELF_PIN: 'Shelf pin', HINGE_CUP: 'Hinge cup', HINGE_SCREW: 'Hinge screw', HINGE_PLATE: 'Hinge plate',
    RUNNER: 'Runner', HANDLE: 'Handle', RAIL: 'Wardrobe rail', LEG: 'Leg', LIFT: 'Flap lift', HANGER: 'Wall hanger', OTHER: 'Other hole',
    SEEN_CUP: 'Housing of the Ø25 fitting', SEEN_SCREW: 'Screw of the Ø25 fitting, in the edge', RAFIX_HOUSING: 'Rafix, housing', RAFIX_BOLT: 'Rafix, bolt', MARK: 'Position mark',
  },
  faces: { SUS: 'from above', STANGA: 'left edge', DREAPTA: 'right edge', MUCHIE_JOS: 'bottom edge of the drawing', MUCHIE_SUS: 'top edge of the drawing' },
  grooves: { BACK: 'Groove for the back panel', BOTTOM: 'Groove for the bottom', OTHER: 'Groove' },
  sides: { FRONT: 'FRONT', BACK: 'BACK', TOP: 'TOP', BOTTOM: 'BOTTOM', LEFT: 'LEFT', RIGHT: 'RIGHT' },
  between: { TOP: 'upper face', BOTTOM: 'lower face', LEFT: 'left face', RIGHT: 'right face', FRONT: 'face towards the room', BACK: 'face towards the wall' },
  frontBack: 'back of the front panel', frontFace: 'visible face of the front panel', inside: 'inner face', outside: 'outer face',
  up: (face) => `${face} up`,
  finished: (size) => `Finished size ${size} mm`, toCut: (size) => `Cut to ${size} mm`, pieces: (n) => `${n} ${n === 1 ? 'pc' : 'pcs'}`,
  over: { LONG: 'long side (the bottom edge ends up on top)', SHORT: 'short side (left ends up on the right)' },
  sideOne: (over) => `Side 1 of 2. Drilled on both faces: after side 1, turn the panel over its ${over}.`,
  sideTwo: (over) => `Side 2 of 2. The panel is turned over its ${over}. Through holes and edge holes are done on side 1.`,
  beforeBanding: (size) => `Drilled before edge banding: the sizes on the drawing are those of the cut panel, ${size} mm.`,
  hand: { HINGES_LEFT: 'Hinges on the LEFT', HINGES_RIGHT: 'Hinges on the RIGHT', HINGES_TOP: 'Hinges on TOP', PIECE_LEFT: 'LEFT-hand part', PIECE_RIGHT: 'RIGHT-hand part' },
  pair: (what, id) => `${what ? `${what}. ` : ''}Its mirror twin is ${id}: do not swap them.`,
  notTheOther: (what) => `${what}: do not confuse it with the one on the other side.`,
  manyPlaces: (n) => `The same part is fitted in ${n} places, turned differently: that is why not every edge has a name.`,
  noHoles: 'No holes.', band: (t) => `edge band ${t} mm`, through: 'through', fromBelow: (axis, along, z) => `${axis} ${along}, ${z} mm from the lower face`,
  grain: 'grain', origin: 'origin (0, 0): bottom left corner', grainAlong: (t) => `grain: along the ${t} mm side, do not rotate`,
  edgeHole: 'hole in the edge, to scale', doubleCircle: 'double circle: through hole', wordsMean: 'words on the edges: how the part sits in the cabinet',
  notAllFit: 'Not every size fits on the edges: the rest are in the table.',
  holes: (n) => `Holes: ${n}`, grooveCount: (n) => `Grooves: ${n}`, inMm: 'Sizes in mm, from the origin', deep: (t) => `× ${t} mm deep`,
  groove: (w, d, below) => `${w} mm wide × ${d} mm deep, ${below ? 'on the face towards the table' : 'from above'}`, axisFrom: (x0, y0, x1, y1) => `centre line from X ${x0}, Y ${y0} to X ${x1}, Y ${y1}`,
  title: (id, name, finished, up, side) => `Drawing of part ${id}, ${name}: ${finished}, ${up}${side ? `, side ${side} of 2` : ''}`,
  own: { CONFIRMAT_FACE: '7 × 50 confirmat screw, clearance', CONFIRMAT_EDGE: '7 × 50 confirmat screw, in the edge' }, cupDowel: 'Hinge cup dowel', bandKind: { '0.4': 'thin edge band', '2': 'thick edge band' },
  below: 'on the face towards the table', dashedCircle: 'dashed circle: hole on the face towards the table', onePass: 'Do not turn the panel: the machine drills both faces in one go.',
  offcutTitle: (size) => `Offcut to keep ${size} mm`, offcut: (size) => `offcut ${size}`, turned: 'rotated', sheetGrain: 'grain',
  sheetTitle: (index, material, pieces, usage) => `Sheet ${index}, ${material}: ${pieces} parts, ${usage} % used`,
  isoTitle: (no, name, apart) => `Cabinet ${no}, ${name}: isometric view${apart ? ', with the parts pulled apart' : ''}`, frontTitle: (no, name, size) => `Cabinet ${no}, ${name}: front view, ${size} mm`,
  noParts: 'The cabinet has no drawn parts.', notSeen: (parts) => `Not visible in the drawing: ${parts}.`,
};

export const DRAWING_TEXTS: Record<DrawingLocale, DrawingTexts> = { ro: RO, en: EN };

/* ------------------------------ cuvintele firmei ------------------------------ */
/* piesa facuta dupa regulile de constructie ale firmei isi stie felul din lista ei (codeKey). Doar la ea confirmatul se numeste
   eurosurub 7 × 50, iar gaura de langa cupa, de la Ø6 in sus, e diblul balamalei; in rest cuvintele raman cele dinainte */
export const isOwn = (part: Pick<ProductionPart, 'codeKey'>): boolean => part.codeKey !== undefined;
export const CUP_DOWEL_FROM_MM = 6;
export const isCupDowel = (purpose: HolePurpose, d: number, own: boolean): boolean => own && purpose === 'HINGE_SCREW' && d >= CUP_DOWEL_FROM_MM;
/** numele rostului unei gauri pe desen si in tabelul lui */
export function purposeWord(purpose: HolePurpose, d: number, own: boolean, locale: DrawingLocale): string {
  const t = DRAWING_TEXTS[locale];
  return isCupDowel(purpose, d, own) ? t.cupDowel : (own && t.own[purpose]) || t.purposes[purpose];
}
/** grosimea adevarata a cantului, mm; null = piesa e a regulilor firmei, dar cine deseneaza nu le are: se spune doar felul cantului */
export const bandSize = (band: EdgeBand, own: boolean, construction?: ConstructionRules | null): number | null => (construction ? bandMm(band, construction) : own ? null : Number(band));
/* zecimale: virgula in romana, punct in engleza */
export const drawingNumber = (text: string, locale: DrawingLocale): string => (locale === 'en' ? text.replace(',', '.') : text);
