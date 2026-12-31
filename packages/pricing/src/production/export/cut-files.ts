/* Productie: lista pieselor de taiat si fisierele pentru furnizor si pentru programele de optimizare.

   Doua feluri de cote, care nu se amesteca NICIODATA intr-un fisier fara sa se spuna:
     FINISHED = cota finita, cu cantul inclus (asa cer furnizorii romani; ei scad cantul)
     CUT      = cota de taiere, ca in lista de debitare: fara cantul de 2 mm (cantul de 0,4 nu se scade); la firma cu regulile ei de
                constructie, fara cat spun ele
   Daca scade si firma, si furnizorul, piesa iese prea mica si nu mai are reparatie.

   Fisierul pentru oameni (Excel romanesc): „;”, BOM, zecimale cu virgula, diacritice. Fisierele pentru programe: doar ASCII,
   zecimale cu punct, fara ghilimele (separatorul se scoate din texte). Celulele care ar fi citite ca formule primesc un apostrof. */
import { bandMm, type ConstructionRules } from '../../v2/construction';
import { boxOf, clean } from '../geometry';
import type { ProductionRules } from '../rules';
import { blockedParts } from '../validate';
import { programBarcode } from './cnc';
import { trimEndChars } from './zip';
import type { CutPlacement, CutPlan, CutSheet, EdgeBand, EdgeBands, ProductionCabinet, ProductionModel, ProductionPart } from '../types';

export type SizeBasis = 'FINISHED' | 'CUT';

export interface CutListLine {
  nr: number;
  code: string;                // „P001”: acelasi cod in toate fisierele facute din aceeasi lista
  name: string;
  /* piesele de productie din rand, cu numarul de bucati al fiecareia */
  parts: { id: string; quantity: number }[];
  cabinetNos: string[];
  materialId: string | null;
  materialName: string;
  materialCode: string;
  materialKind: string;        // pal | mdf | pfl | sticla
  thickness: number;
  length: number; width: number;         // finite; lungimea e mereu pe fibra, chiar cand e mai mica decat latimea
  cutLength: number; cutWidth: number;   // de taiere
  quantity: number;
  grain: boolean;              // true = nu se roteste la debitare
  /* asezate cu cantul mai gros pe L1 / W1: o piesa intoarsa e aceeasi la taiere si la cant */
  edges: EdgeBands;
  fromSheet: boolean;          // false = nu se taie din placa (MDF vopsit, sticla): se comanda
  /* piesele din rand care NU se taie la cota din lista, cu ce trebuie facut (CUT_SIZE_ISSUES) */
  notes: { text: string; parts: string[] }[];
  /* piesele din rand oprite de o eroare care nu tine de cota (doua gauri care se ating), la firma cu regulile ei; lipsa = niciuna */
  stopped?: string[];
  /* piesele din rand prea mici pentru cantuitoarea firmei; lipsa = niciuna. Cota din lista ramane buna. `bandCheck` = sub limita pusa
     de noi: firma nu a spus-o pe a ei */
  bandFirst?: string[];
  bandCheck?: string[];
  /* piesele din rand ale corpurilor cu nisa de aparat, la firma cu regulile ei: cotele nisei sunt scrise de mana; lipsa = niciuna */
  provisional?: string[];
}

/* ------------------------------ piesele care se taie la alta cota decat cea din lista ------------------------------
   Lista are cotele din oferta, aceleasi cu pretul, iar unele nu sunt bune de taiat: polita din spatele usilor glisante trebuie mai
   ingusta, cutia de sertar tine de glisiera aleasa. Avertizarile acestea sunt ale corpului, nu ale piesei, deci aici scrie, cod cu
   cod, ce placi ating si ce se spune la „Observații”. Un cod nou de felul acesta se adauga aici. SLIDING_DOOR_CUT, CORNER_DOORS_CUT,
   CORNER_PLINTH_CUT si DRAWER_BOTTOM_SIZE lipsesc cu buna stiinta: piesa lor are deja in lista si in plan cota de taiat. */
interface CutWarning {
  touches: (p: ProductionPart, n: (name: string) => number, c: ProductionCabinet | undefined) => boolean;
  /** la avertizarile care stiu piesa: ce alte placi ale corpului asteapta dupa ea, si ce scrie la ele */
  also?: { touches: (p: ProductionPart) => boolean; text: string };
  text: (v: (name: string) => string, p: ProductionPart, n: (name: string) => number) => string;
}
/* planul are piesa la cota din lista: una mai mare nu se poate taia din locul ei */
const bigger = (yes: boolean): string => (yes ? '. E mai mare decât în plan: îi trebuie alt loc pe placă' : '');
const BETWEEN_SIDES: ReadonlySet<string> = new Set(['BOX_FRONT', 'BOX_BACK', 'BOX_BOTTOM']);
const metalBox = (p: ProductionPart): boolean => (p.kind === 'BOX_BOTTOM' || p.kind === 'BOX_BACK') && p.name.includes('tandembox');
/* sinele usilor glisante stau in fata carcasei: ating doar placile din spatele usilor */
function inTracks(p: ProductionPart, depth: number, c: ProductionCabinet | undefined): boolean {
  if (!c || c.D - p.width >= depth) return false;
  const openings = c.doors.filter((d) => d.hinge === null);
  return p.frames.some((frame) => {
    const b = boxOf({ frame, length: p.length, width: p.width, thickness: p.thickness });
    return openings.some((o) => b.max[0] + c.W / 2 > o.x0 + 1 && b.min[0] + c.W / 2 < o.x1 - 1 && b.max[1] - c.plinth > o.y0 + 1 && b.min[1] - c.plinth < o.y1 - 1);
  });
}
const same = (a: number, b: number): boolean => Math.abs(a - b) <= 1;
const tooDeep = (box: string, body: string): string => `Nu se taie la cota din listă: cutia de ${box} mm nu încape în corpul de ${body} mm; alegeți întâi o glisieră mai scurtă`;
export const CUT_SIZE_ISSUES: Readonly<Record<string, CutWarning>> = {
  SLIDING_SHELF_DEPTH: {
    touches: (p, n, c) => p.kind === 'SHELF' && inTracks(p, n('doors'), c),
    text: (v) => `Lățimea finită e de cel mult ${v('max')} mm: la cota din listă atinge șinele ușilor glisante`,
  },
  SLIDING_DIVIDER_DEPTH: {
    touches: (p, n, c) => (p.kind === 'DIVIDER' || p.kind === 'FIXED_SHELF') && inTracks(p, n('doors'), c),
    /* gaurile lor sunt puse pentru cota din lista: nu se ingusteaza de mana, se schimba regula si se recalculeaza */
    text: (v) => `Nu se taie la cota din listă: atinge șinele ușilor glisante. Puneți întâi „Reducerea la mediana ușilor glisante” din Reguli, fila Avansat, la cel puțin ${v('less')} mm`,
  },
  BOX_SYSTEM_TEMPLATE: { touches: metalBox, text: () => 'Nu se taie la cota din listă: alegeți sistemul sertarului și luați cota din fișa lui' },
  BOX_SYSTEM_SIZES: {
    /* exact cota randului din oferta: doua coloane pot fi mai late una decat alta si cu 1 mm */
    touches: (p, n) => metalBox(p) && (p.kind === 'BOX_BOTTOM' ? p.length === n('quoteW') && p.width === n('quoteL') : p.length === n('quoteBackW')),
    text: (v, p, n) => (p.kind === 'BOX_BOTTOM' ? `Se taie la ${v('bottomW')} × ${v('bottomL')} mm finit` : `Se taie la ${v('backW')} mm lungime finită`) + `, nu la cota din listă (sertar ${v('system')})`
      + bigger(p.kind === 'BOX_BOTTOM' ? n('bottomW') > p.length || n('bottomL') > p.width : n('backW') > p.length),
  },
  BOX_SYSTEM_BOARDS: {
    touches: metalBox,
    text: (v, p) => (p.kind === 'BOX_BOTTOM' ? `Din placă de ${v('thick')} mm (sertar ${v('system')})` : `Lățimea finită e una dintre înălțimile sistemului: ${v('heights')} mm`
      + (Math.max(...v('heights').split(',').map(Number)) > p.width ? `. Peste ${p.width} mm nu are loc în plan: îi trebuie alt loc pe placă` : '')),
  },
  RUNNER_BOX_WIDTH: {
    /* exact: doua coloane pot fi mai late una decat alta si cu 1 mm. La cutia pe glisiere ascunse a firmei fata, spatele si fundul stau intre
       laterale, deci cota lor e cea a cutiei fara ele */
    touches: (p, n, c) => !metalBox(p) && (c?.boxKind === 'HIDDEN' ? BETWEEN_SIDES.has(p.kind) && Math.abs(p.length + 2 * n('t') - n('box')) < 0.05 : (p.kind === 'BOX_FRONT' || p.kind === 'BOX_BACK') && p.length === n('box')),
    text: (v, p, n) => { const need = p.length === n('box') ? n('need') : Math.round((n('need') - 2 * n('t')) * 10) / 10; return `Se taie la ${String(need).replace('.', ',')} mm lungime finită, nu la cota din listă: așa cere glisiera${bigger(need > p.length)}`; },
  },
  RUNNER_BOX_DEPTH: {
    touches: (p, n) => p.kind === 'BOX_SIDE' && same(p.length + 2 * p.thickness, n('box')),
    text: (v, p, n) => `Se taie la ${v('side')} mm lungime finită, nu la cota din listă: așa cere glisiera${bigger(n('side') > p.length)}`,
  },
  RUNNER_BOX_SIDES: {
    touches: (p, n) => p.kind === 'BOX_SIDE' && p.thickness > n('max'),
    text: (v) => `Din altă placă: glisiera primește laterale de cel mult ${v('max')} mm grosime`,
  },
  DRAWER_BOX_DEEP: {
    touches: (p, n) => (p.kind === 'BOX_SIDE' ? same(p.length + 2 * p.thickness, Number.isNaN(n('quoted')) ? n('box') : n('quoted')) : p.kind === 'BOX_BOTTOM' && !metalBox(p) && same(p.width, n('box'))),
    text: (v) => tooDeep(v('box'), v('depth')),
  },
  DRAWER_BOX_TIGHT: {
    touches: (p, n) => (p.kind === 'BOX_SIDE' || p.kind === 'BOX_FRONT' || p.kind === 'BOX_BACK') && !metalBox(p) && same(p.width, n('box')),
    text: (v) => `Verificați întâi sertarul: cutia de ${v('box')} mm înălțime are un loc de ${v('room')} mm`,
  },
  /* erorile: motorul stie piesa */
  SLIDING_DOOR_SIZE: { touches: () => false, text: () => 'Nu se taie la cota din listă: e cât golul, fără locul șinelor' },
  SLIDING_DOOR_LOW: { touches: () => false, text: () => 'Nu se taie: după ce se scad șinele nu mai rămâne ușă' },
  SLIDING_DRAWERS: {
    touches: () => false, text: () => 'Nu se taie la cota din listă: frontul nu intră între ușile glisante',
    also: { touches: (p) => p.kind.startsWith('BOX_'), text: 'Nu se taie încă: sertarul nu încape în spatele ușilor glisante, corpul trebuie schimbat' },
  },
  PART_NO_SIZE: { touches: () => false, text: () => 'Nu se poate tăia: verificați cotele corpului' },
  /* doar la corpul facut dupa regulile firmei: cutia e mai lunga decat corpul, prea inalta pentru frontul ei sau pentru placa de deasupra */
  DRAWER_BLOCKED: { touches: () => false, text: (v) => (v('reason') === 'DEEP' ? tooDeep(v('box'), v('body')) : `Nu se taie la cota din listă: când iese sertarul, placa se lovește de „${v('b')}” (${v('mm')} mm). Faceți cutia mai joasă sau schimbați fronturile`) },
  /* cutia pe glisiere ascunse are cotele glisierei Matrix UM; glisiera aleasa cere laterale mai subtiri si mai scurte, deci alta cutie */
  RUNNER_OTHER_BOX: { touches: (p) => p.kind.startsWith('BOX_') && !metalBox(p), text: () => 'Nu se taie la cota din listă: cutia e făcută pentru Matrix UM, iar glisiera din regulile firmei cere alta; hotărâți întâi glisiera' },
};

/** codurile avertizarilor de mai sus: pagina le imparte pe grupe, iar un test tine cele doua liste la pas */
export const CUT_SIZE_ISSUE_CODES: readonly string[] = Object.keys(CUT_SIZE_ISSUES);

/* piesa → ce scrie la „Observații”; piesele care lipsesc se taie la cota din lista */
export function cutSizeNotes(model: Pick<ProductionModel, 'cabinets' | 'parts' | 'issues'>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const cabinets = new Map(model.cabinets.map((c) => [c.id, c]));
  for (const i of model.issues) {
    if (!Object.hasOwn(CUT_SIZE_ISSUES, i.code)) continue;
    const { touches, text, also } = CUT_SIZE_ISSUES[i.code];
    const v = (name: string): string => String(i.params?.[name] ?? '…').replace(/(\d)\.(\d)/g, '$1,$2'), n = (name: string): number => Number(i.params?.[name] ?? NaN);
    for (const p of model.parts) {
      const waits = !!i.partId && p.id !== i.partId && p.cabinetId === i.cabinetId && !!also?.touches(p);
      if (!waits && (i.partId ? p.id !== i.partId : !i.cabinetId || p.cabinetId !== i.cabinetId || !touches(p, n, cabinets.get(p.cabinetId)))) continue;
      const own = out.get(p.id) ?? [], note = waits ? also!.text : text(v, p, n);
      if (!own.includes(note)) out.set(p.id, [...own, note]);
    }
  }
  return out;
}

/* piesa mai mica decat ia cantuitoarea firmei: cota din lista e buna, dar nu se taie direct la ea. Nu intra la „alta cota”: se scrie doar
   la observatii. Avertizarea exista numai cu regulile masinilor firmei */
const BAND_FIRST = 'Se cantuiește pe o bucată mai mare, apoi se taie la cotă', BAND_CHECK = 'Dacă mașina de cant nu ia piesa: cantul se pune pe o bucată mai mare, care se taie apoi la cotă';
/* cota ei e buna, dar ce se schimba ca sa dispara eroarea o poate schimba si pe ea: foaia cu 14 coloane nici nu ii da rand */
const STOPPED = 'Nu se taie încă: piesa are o eroare de corectat';
/* corpul aparatului ramane provizoriu pana se verifica nisa: aceleasi cuvinte pe fise si in lista */
export const NICHE_CHECK = 'verificați nișa pe fișa aparatului înainte de tăiere';
/** nisa libera a aparatului, latime × inaltime, mm; null = corp fara aparat */
export const nicheSize = ({ W, G, niche }: Pick<ProductionCabinet, 'W' | 'G' | 'niche'>): { w: number; h: number } | null => (niche ? { w: W - 2 * G, h: niche.y1 - niche.y0 } : null);
const bandSmall = (model: Pick<ProductionModel, 'issues'>): ReadonlyMap<string, 'bandFirst' | 'bandCheck'> =>
  new Map(model.issues.flatMap((i) => (i.code === 'PART_BAND_SMALL' && i.partId ? [[i.partId, i.params?.reason === 'ASSUMED' ? 'bandCheck' : 'bandFirst'] as const] : [])));

/* ------------------------------ gruparea ------------------------------ */
const BAND_RANK: Record<EdgeBand, number> = { '': 0, '0.4': 1, '2': 2 };
/* placa e la fel pe ambele fete, deci se poate intoarce peste orice latura: L1 ↔ L2 si W1 ↔ W2, separat.
   Asa latura stanga si cea dreapta (cant sus / jos) sunt un singur rand, ca in lista de debitare din oferta. */
export function canonicalEdges(e: EdgeBands): EdgeBands {
  const pair = (a: EdgeBand, b: EdgeBand): [EdgeBand, EdgeBand] => (BAND_RANK[b] > BAND_RANK[a] ? [b, a] : [a, b]);
  const [L1, L2] = pair(e.L1, e.L2), [W1, W2] = pair(e.W1, e.W2);
  return { L1, L2, W1, W2 };
}

/* comparare pe coduri de caractere: aceeasi ordine pe orice calculator */
const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/* piesele cu acelasi nume, material, cote, cant si fibra, adunate din tot proiectul */
export function cutLines(model: ProductionModel): CutListLine[] {
  const rank = new Map(model.materials.map((m, i) => [m.id, i]));
  const sheets = new Map(model.materials.map((m) => [m.id, m.sheet !== null]));
  const other = cutSizeNotes(model), small = bandSmall(model), waiting = new Set(model.cabinets.flatMap((c) => (c.niche ? [c.id] : [])));
  const held = model.parts.some((p) => p.codeKey !== undefined) ? blockedParts(model) : new Set<string>();
  const groups = new Map<string, CutListLine & { first: number }>();
  model.parts.forEach((p, first) => {
    const edges = canonicalEdges(p.edges);
    const key = JSON.stringify([p.materialId, p.materialName, p.thickness, p.name, p.length, p.width, p.cutLength, p.cutWidth, p.grain, edges.L1, edges.L2, edges.W1, edges.W2]);
    let g = groups.get(key);
    if (!g) {
      g = {
        nr: 0, code: '', name: p.name, parts: [], cabinetNos: [],
        materialId: p.materialId, materialName: p.materialName, materialCode: p.materialCode, materialKind: p.materialKind, thickness: p.thickness,
        length: p.length, width: p.width, cutLength: p.cutLength, cutWidth: p.cutWidth, quantity: 0, grain: p.grain, edges,
        fromSheet: p.materialId !== null && sheets.get(p.materialId) === true, notes: [], first,
      };
      groups.set(key, g);
    }
    g.parts.push({ id: p.id, quantity: p.quantity });
    for (const text of other.get(p.id) ?? []) {
      const n = g.notes.find((x) => x.text === text);
      if (n) n.parts.push(p.id); else g.notes.push({ text, parts: [p.id] });
    }
    if (held.has(p.id) && !other.has(p.id)) (g.stopped ??= []).push(p.id);
    const band = small.get(p.id);
    if (band) (g[band] ??= []).push(p.id);
    if (waiting.has(p.cabinetId)) (g.provisional ??= []).push(p.id);
    if (!g.cabinetNos.includes(p.cabinetNo)) g.cabinetNos.push(p.cabinetNo);
    g.quantity += p.quantity;
  });
  const at = (l: CutListLine) => (l.materialId !== null ? rank.get(l.materialId) : undefined) ?? model.materials.length;
  const sorted = [...groups.values()].sort((a, b) => at(a) - at(b) || b.length - a.length || b.width - a.width || byText(a.name, b.name) || a.first - b.first);
  const digits = Math.max(3, String(sorted.length).length);
  return sorted.map(({ first: _first, ...line }, i) => ({ ...line, nr: i + 1, code: `P${String(i + 1).padStart(digits, '0')}` }));
}

/* ------------------------------ texte si numere ------------------------------ */
const SPECIAL: Record<string, string> = {
  '„': '"', '”': '"', '“': '"', '«': '"', '»': '"', '‘': "'", '’': "'", '–': '-', '—': '-', '−': '-', '×': 'x', '·': '-', '•': '-', '…': '...',
  'Ø': 'D', 'ø': 'o', '²': '2', '³': '3', '°': ' grade', '½': '1/2', '€': 'EUR', 'ß': 'ss', 'æ': 'ae', 'Æ': 'AE', 'œ': 'oe', 'Œ': 'OE', 'ł': 'l', 'Ł': 'L',
  'đ': 'd', 'Đ': 'D', 'ı': 'i', '\u00a0': ' ', '\u202f': ' ', '\u2009': ' ',
};
/* text fara diacritice, doar caractere tiparibile ASCII; ce nu are pereche devine „_” */
export function asciiText(text: string): string {
  let out = '';
  for (const c of String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')) {
    if (c >= ' ' && c <= '~') out += c;
    else if (Object.hasOwn(SPECIAL, c)) out += SPECIAL[c];
    else out += c < ' ' || c === '\u007f' ? ' ' : '_';
  }
  return out.replace(/ {2,}/g, ' ').trim();
}

/* numar pentru programe: punct, fara exponent, fara „-0”, fara zerouri la coada */
const dot = (x: number, digits = 2): string => {
  if (!Number.isFinite(x)) throw new Error(`cut-files: numar nevalid (${x})`);
  return String(clean(x, digits));
};
const comma = (x: number): string => dot(x).replace('.', ',');

/* formula in foaia de calcul: = + - @, tab sau rand nou la inceput (si variantele late) */
const FORMULA = /^[=+\-@\t\r\n\uff1d\uff0b\uff0d\uff20]/;
const guard = (s: string): string => (FORMULA.test(s) ? `'${s}` : s);
/* celula pentru Excel: apostrof la formule, ghilimele cand are separatorul, ghilimele sau rand nou */
const excelCell = (v: string | number, separator: string): string => {
  const s = typeof v === 'number' ? comma(v) : guard(v);
  return s.includes(separator) || /["\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
/* text pentru programe: ASCII, fara separator si fara ghilimele, ca sa-l citeasca si un cititor simplu */
function plainCell(text: string, separator: string, maxLength = 100): string {
  /* „3,2 mm” devine „3.2 mm” in toate fisierele: acelasi material are acelasi nume peste tot */
  const s = asciiText(text).replace(/"/g, '').replace(/(\d),(?=\d)/g, '$1.').split(separator).join(' ');
  return guard(s.replace(/ {2,}/g, ' ').trim().slice(0, maxLength).trim());
}
/* cod pentru fierastraie: litere mari, cifre, „-” si „_” */
const codeText = (text: string, maxLength: number): string =>
  trimEndChars(asciiText(text).toUpperCase().replace(/[^A-Z0-9_]+/g, '-').replace(/^[-_]+/, '').slice(0, maxLength), '-_');

/* doua materiale diferite nu au voie sa ajunga la acelasi text dupa curatare */
function uniqueTexts<K>(entries: [K, string][], maxLength: number): Map<K, string> {
  const used = new Set<string>(), out = new Map<K, string>();
  for (const [key, wanted] of entries) {
    if (out.has(key)) continue;
    const base = wanted || 'MATERIAL';
    let text = base;
    for (let n = 2; used.has(text.toLowerCase()); n++) text = `${base.slice(0, Math.max(1, maxLength - String(n).length - 1))}-${n}`;
    used.add(text.toLowerCase());
    out.set(key, text);
  }
  return out;
}
const materialKey = (l: Pick<CutListLine, 'materialId' | 'materialName' | 'thickness'>): string => JSON.stringify([l.materialId, l.materialName, l.thickness]);
const materialNames = (lines: CutListLine[], separator: string): Map<string, string> => uniqueTexts(lines.map((l) => [materialKey(l), plainCell(l.materialName || l.materialCode, separator, 80)]), 80);
const materialCodes = (lines: Pick<CutListLine, 'materialId' | 'materialName' | 'thickness' | 'materialCode'>[]): Map<string, string> =>
  uniqueTexts(lines.map((l) => [materialKey(l), codeText(l.materialCode || l.materialName, 50)]), 50);

const EOL = '\r\n', BOM = '\ufeff';
const file = (rows: string[]): string => (rows.length ? rows.join(EOL) + EOL : '');

/* ------------------------------ fisierele ------------------------------ */
export interface CutFileOptions {
  /* alte cote decat cele implicite ale formatului */
  size?: SizeBasis;
  /* un singur material (furnizorii cer un fisier pe decor) */
  materialId?: string;
  /* randul cu numele coloanelor, la formatele unde e la alegere (OptiCut) */
  header?: boolean;
  /* Cut Rite: textul ghidului cere 0 / 1, exemplele lui au Y / N */
  grainCode?: 'NUMBER' | 'LETTER';
  /* Cut Rite PNX: titlul listei (primul rand din fisier) */
  title?: string;
  /* Cut Rite PNX / PTX: cotele scrise „742.0”, ca in exemplele producatorului */
  oneDecimal?: boolean;
  /* regulile de constructie ale firmei: cantul are grosimea lor. Lipsa = 0,4 si 2 mm */
  construction?: ConstructionRules | null;
}
/* grosimea cantului, cum se scrie in fisiere */
const bandNumber = (e: EdgeBand, construction?: ConstructionRules | null): string => (e === '' || !construction ? e : dot(bandMm(e, construction)));
const sizeOf = (l: CutListLine, size: SizeBasis): [number, number] => (size === 'FINISHED' ? [l.length, l.width] : [l.cutLength, l.cutWidth]);
const pick = (lines: CutListLine[], options: CutFileOptions): CutListLine[] => (options.materialId === undefined ? lines : lines.filter((l) => l.materialId === options.materialId));
const onlySheets = (lines: CutListLine[]): CutListLine[] => lines.filter((l) => l.fromSheet);

/* observatia e a tuturor pieselor din rand sau doar a unora: atunci le numeste */
const remarks = (l: CutListLine): string => [
  ...(l.fromSheet ? [] : ['Nu se taie din placă: se comandă']),
  ...[...l.notes, ...(l.stopped ? [{ text: STOPPED, parts: l.stopped }] : []), ...(l.bandFirst ? [{ text: BAND_FIRST, parts: l.bandFirst }] : []), ...(l.bandCheck ? [{ text: BAND_CHECK, parts: l.bandCheck }] : []), ...(l.provisional ? [{ text: `Corp provizoriu: ${NICHE_CHECK}`, parts: l.provisional }] : [])].map((n) => (n.parts.length === l.parts.length ? n.text : `${n.parts.join(', ')}: ${n.text}`)),
].join('. ');

/* lista pentru furnizor (Excel romanesc) */
export function supplierCsv(lines: CutListLine[], options: CutFileOptions = {}): string {
  const size = options.size ?? 'FINISHED', which = size === 'FINISHED' ? 'finită' : 'de tăiere';
  const header = [
    'Nr.', 'Cod', 'Denumire piesă', 'Material', 'Cod material', 'Grosime (mm)', `Lungime ${which} (mm)`, `Lățime ${which} (mm)`, 'Bucăți', 'Fibră (DA = nu se rotește)',
    'Cant față, pe lungime (mm)', 'Cant spate, pe lungime (mm)', 'Cant stânga, pe lățime (mm)', 'Cant dreapta, pe lățime (mm)', 'Corpuri', 'Piese', 'Observații',
  ];
  const band = (e: EdgeBand) => bandNumber(e, options.construction).replace('.', ',');
  const rows = pick(lines, options).map((l) => {
    const [length, width] = sizeOf(l, size);
    return [
      l.nr, l.code, l.name, l.materialName, l.materialCode, l.thickness, length, width, l.quantity, l.grain ? 'DA' : 'NU',
      band(l.edges.L1), band(l.edges.L2), band(l.edges.W1), band(l.edges.W2),
      l.cabinetNos.join(', '), l.parts.map((p) => (p.quantity > 1 ? `${p.id} (${p.quantity})` : p.id)).join(', '), remarks(l),
    ];
  });
  return BOM + file([header, ...rows].map((r) => r.map((c) => excelCell(c, ';')).join(';')));
}

/* CutList Optimizer (cutlistoptimizer.com): coloanele se recunosc dupa nume. Left / Right = muchiile lungi, Bottom / Top = cele scurte */
export function cutListOptimizerCsv(lines: CutListLine[], options: CutFileOptions = {}): string {
  const size = options.size ?? 'CUT', list = onlySheets(pick(lines, options)), names = materialNames(list, ',');
  const band = (e: EdgeBand) => (e === '' ? '' : `ABS ${bandNumber(e, options.construction)}`);
  const rows = list.map((l) => {
    const [length, width] = sizeOf(l, size);
    return [
      dot(length), dot(width), dot(l.quantity, 0), names.get(materialKey(l)) as string, plainCell(`${l.code} ${l.name}`, ','), 'true', l.grain ? 'v' : '',
      band(l.edges.W2), band(l.edges.L1), band(l.edges.W1), band(l.edges.L2),
    ].join(',');
  });
  return file(['Length,Width,Qty,Material,Label,Enabled,Grain direction,Top band,Left band,Bottom band,Right band', ...rows]);
}

/* OptiCut: ordinea coloanelor din exemplul producatorului; se verifica in Import > Format.
   Programul ia fibra pe latura mai lunga a piesei, deci o piesa cu fibra pe latura scurta (front de sertar) are 2 = inversata */
export function optiCutCsv(lines: CutListLine[], options: CutFileOptions = {}): string {
  const size = options.size ?? 'CUT', list = onlySheets(pick(lines, options)), names = materialNames(list, ';');
  const rows = list.map((l) => {
    const [length, width] = sizeOf(l, size);
    return [names.get(materialKey(l)) as string, dot(l.quantity, 0), plainCell(`${l.code} ${l.name}`, ';'), dot(length), dot(width), !l.grain ? '0' : length >= width ? '1' : '2'].join(';');
  });
  return file([...(options.header ? ['Material;Quantity;Reference;Height;Width;Grain'] : []), ...rows]);
}

/* Optimik 4: primul rand are codurile campurilor din manual (tabelul Part); in sablon se sare un rand.
   Are ambele cote; EdgeChangeDim = N, ca programul sa nu mai scada o data cantul. T / B = muchiile lungi, L / R = cele scurte */
export function optimikCsv(lines: CutListLine[], options: CutFileOptions = {}): string {
  const size = options.size ?? 'FINISHED', list = onlySheets(pick(lines, options)), names = materialNames(list, ';'), codes = materialCodes(list);
  const thick = (e: EdgeBand) => bandNumber(e, options.construction), name = (e: EdgeBand) => (e === '' ? '' : `ABS ${thick(e)}`);
  const rows = list.map((l) => {
    const [length, width] = sizeOf(l, size), e = l.edges, key = materialKey(l);
    return [
      l.code, plainCell(l.name, ';'), dot(l.quantity, 0), dot(length), dot(width), dot(l.thickness), dot(l.cutLength), dot(l.cutWidth), l.grain ? 'Y' : 'N',
      codes.get(key) as string, names.get(key) as string, name(e.L2), name(e.W2), name(e.L1), name(e.W1), thick(e.L2), thick(e.W2), thick(e.L1), thick(e.W1), 'N',
    ].join(';');
  });
  return file([
    'Code;Name;Count;Length;Width;Thickness;CutLength;CutWidth;Grain;MaterialCode;MaterialName;EdgeNameT;EdgeNameR;EdgeNameB;EdgeNameL;EdgeThickT;EdgeThickR;EdgeThickB;EdgeThickL;EdgeChangeDim',
    ...rows,
  ]);
}

/* cota pentru Cut Rite: „742” sau „742.0” */
const saw = (x: number, oneDecimal?: boolean): string => { const s = dot(x, 1); return oneDecimal && !s.includes('.') ? `${s}.0` : s; };

/* Cut Rite, lista de piese (PNX): Cod, Material, Lungime, Latime, Bucati, peste, sub, Fibra */
export function cutRitePnx(lines: CutListLine[], options: CutFileOptions = {}): string {
  const size = options.size ?? 'CUT', list = onlySheets(pick(lines, options)), codes = materialCodes(list);
  const grain = (g: boolean) => (options.grainCode === 'LETTER' ? (g ? 'Y' : 'N') : g ? '1' : '0');
  const title = options.title === undefined ? '' : plainCell(options.title, ',', 50);
  const rows = list.map((l) => {
    const [length, width] = sizeOf(l, size);
    return [codeText(`${l.code}-${l.name}`, 25), codes.get(materialKey(l)) as string, saw(length, options.oneDecimal), saw(width, options.oneDecimal), dot(l.quantity, 0), '', '', grain(l.grain)].join(',');
  });
  return file([...(title ? [title] : []), ...rows]);
}

/* ------------------------------ PTX: planul optimizat, pentru fierastraie ------------------------------
   Cut Rite / CADmatic (Pattern Exchange, specificatia V1.14). EXPERIMENTAL: scris dupa ghid, neverificat pe un utilaj.
   Doar tipare TYPE 0: intai fasiile pe lungimea placii. Calculul e in zecimi de mm, ca suma cotelor sa inchida exact. */
export interface PtxOptions {
  /* un singur material in fisier (recomandat); fara el, toate materialele din plan */
  materialId?: string;
  jobName?: string;            // implicit „PLAN”; unele fierastraie accepta cel mult 8 caractere, fara spatii
  title?: string;              // cel mult 25 de caractere
  /* randul MAIN (toata placa) inaintea taieturilor, ca in exemplul din ghid */
  mainRecord?: boolean;
  oneDecimal?: boolean;
  construction?: ConstructionRules | null;
  /* cu regulile listei firmei, programul de gaurire al piesei are numele fisierului lui. Lipsa = codul piesei */
  rules?: Pick<ProductionRules, 'files' | 'lists' | 'machine'>;
}
interface PtxNode { phase: number; size: number; repeat: number; part: number; waste: boolean; children: PtxNode[] }
interface TenthPiece { x0: number; x1: number; y0: number; y1: number; part: number }
interface TenthBox { x0: number; x1: number; y0: number; y1: number }
const tenths = (x: number): number => Math.round(x * 10);

/* taieturile unei placi, din locul pieselor: faza 1, 3, 5… pe lungime (impart latimea), 2, 4… de-a curmezisul */
function ptxTree(pieces: TenthPiece[], box: TenthBox, kerf: number, phase: number, stuck: boolean): PtxNode[] {
  if (phase > 9) throw new Error('ptx: planul are mai mult de 9 faze de taiere');
  const rip = phase % 2 === 1;
  const lo = (p: TenthPiece | TenthBox) => (rip ? p.y0 : p.x0), hi = (p: TenthPiece | TenthBox) => (rip ? p.y1 : p.x1);
  const groups: { lo: number; hi: number; items: TenthPiece[] }[] = [];
  for (const p of [...pieces].sort((a, b) => lo(a) - lo(b) || hi(a) - hi(b) || a.x0 - b.x0 || a.y0 - b.y0)) {
    const g = groups[groups.length - 1];
    if (g && lo(p) < g.hi + kerf - 1) { g.items.push(p); g.hi = Math.max(g.hi, hi(p)); } else groups.push({ lo: lo(p), hi: hi(p), items: [p] });
  }
  const whole = groups.length === 1 && groups[0].lo === lo(box) && groups[0].hi === hi(box);
  if (whole && stuck) throw new Error('ptx: planul nu se poate taia doar cu taieturi complete');
  const nodes: PtxNode[] = [];
  let free = lo(box);
  for (const g of groups) {
    /* tivirea din fata sau un gol intre piese: fasia care cade, fara panza */
    if (g.lo - free > 1) nodes.push({ phase, size: g.lo - free - kerf, repeat: 1, part: 0, waste: true, children: [] });
    const own: TenthBox = rip ? { ...box, y0: g.lo, y1: g.hi } : { ...box, x0: g.lo, x1: g.hi };
    const only = g.items.length === 1 ? g.items[0] : null;
    const exact = only !== null && (rip ? only.x0 === box.x0 && only.x1 === box.x1 : only.y0 === box.y0 && only.y1 === box.y1);
    const last = nodes[nodes.length - 1];
    if (exact && last && last.part === only.part && !last.waste && last.size === g.hi - g.lo) last.repeat += 1;
    else nodes.push({ phase, size: g.hi - g.lo, repeat: 1, part: exact ? only.part : 0, waste: false, children: exact ? [] : ptxTree(g.items, own, kerf, phase + 1, whole) });
    free = g.hi + kerf;
  }
  /* restul care cade la capat se scrie din suma, ca nivelul sa inchida exact */
  const used = nodes.reduce((s, n) => s + n.repeat * (n.size + kerf), 0);
  const rest = hi(box) - lo(box) - used;
  if (rest > -kerf) nodes.push({ phase, size: rest, repeat: 0, part: 0, waste: true, children: [] });
  else {
    /* potrivire exacta: ultima piesa nu mai are taietura ei */
    const last = nodes[nodes.length - 1];
    if (last.repeat > 1) { last.repeat -= 1; nodes.push({ ...last, repeat: 0 }); } else last.repeat = 0;
  }
  return nodes;
}

/* verifica fiecare nivel (suma cotelor + panzele = placa) si intoarce bucatile produse */
function checkPtx(nodes: PtxNode[], size: number, across: number, kerf: number, parts: Map<number, [number, number]>, made: Map<number, number>): void {
  const count = nodes.reduce((s, n) => s + Math.max(1, n.repeat), 0);
  const sum = nodes.reduce((s, n) => s + n.size * Math.max(1, n.repeat), 0) + kerf * (count - 1);
  if (sum !== size) throw new Error(`ptx: taieturile dau ${sum / 10} mm, placa are ${size / 10} mm`);
  for (const n of nodes) {
    if (n.children.length) checkPtx(n.children, across, n.size, kerf, parts, made);
    if (!n.part) continue;
    const want = parts.get(n.part);
    const same = want && ((want[0] === n.size && want[1] === across) || (want[1] === n.size && want[0] === across));
    if (!same) throw new Error(`ptx: piesa ${n.part} iese ${n.size / 10} x ${across / 10} mm`);
    made.set(n.part, (made.get(n.part) ?? 0) + Math.max(1, n.repeat));
  }
}

export function ptxForPlan(model: ProductionModel, plan: CutPlan, options: PtxOptions = {}): string {
  const plans = plan.materials.filter((m) => m.sheets.length > 0 && (options.materialId === undefined || m.materialId === options.materialId));
  if (!plans.length) throw new Error('ptx: planul nu are placi');
  const partById = new Map(model.parts.map((p) => [p.id, p])), materialById = new Map(model.materials.map((m) => [m.id, m]));
  const kerf = tenths(plan.settings.kerfMm), trim = dot(plan.settings.marginMm, 1), d = (t: number) => saw(t / 10, options.oneDecimal);
  const text = (s: string, max: number) => plainCell(s, ',', max);
  const job = codeText(options.jobName ?? 'PLAN', 50) || 'PLAN';

  /* piesele, in ordinea din model; doar cele asezate pe placi */
  const placed = new Map<string, number>();
  for (const m of plans) for (const s of m.sheets) for (const p of s.pieces) placed.set(p.partId, (placed.get(p.partId) ?? 0) + s.repeat);
  for (const id of placed.keys()) if (!partById.has(id)) throw new Error(`ptx: piesa ${id} nu e in model`);
  const used = model.parts.filter((p) => placed.has(p.id));
  const indexOf = new Map(used.map((p, i) => [p.id, i + 1]));
  const sizes = new Map<number, [number, number]>(used.map((p, i) => [i + 1, [tenths(p.cutLength), tenths(p.cutWidth)]]));
  const materialIndex = new Map(plans.map((m, i) => [m.materialId, i + 1]));
  const codes = uniqueTexts(plans.map((m) => { const x = materialById.get(m.materialId); return [m.materialId, codeText(x?.code || x?.name || m.materialId, 45)] as [string, string]; }), 45);
  const grainOf = (id: string) => (materialById.get(id)?.grain ? 1 : 0);

  const rows: (string | number)[][] = [];
  rows.push(['HEADER', '1.14', text(options.title ?? job, 25), 0, 0, 1]);
  rows.push(['JOBS', 1, job, '', '', '', '', 1, '', '', 0, 0]);
  const materialOfPart = (p: ProductionPart) => {
    const i = p.materialId === null ? undefined : materialIndex.get(p.materialId);
    if (i === undefined) throw new Error(`ptx: piesa ${p.id} e pe placa altui material`);
    return i;
  };
  used.forEach((p, i) => {
    const n = placed.get(p.id) as number;
    rows.push(['PARTS_REQ', 1, i + 1, codeText(`${p.id}-${p.name}`, 25), materialOfPart(p), d(tenths(p.cutLength)), d(tenths(p.cutWidth)), n, 0, 0, p.grain ? 1 : 0, n, 0, 0, 0]);
  });
  /* datele de eticheta: cota finita, cantul (jos, sus = muchiile lungi; stanga, dreapta = cele scurte), programul de gaurire */
  const cabinets = new Map(model.cabinets.map((c) => [c.id, c]));
  const { rules } = options, blocked = rules?.lists ? new Set([...blockedParts(model), ...(options.construction ? cutSizeNotes(model).keys() : [])]) : null;
  const drilling = (p: ProductionPart): string => (rules && blocked ? programBarcode(p, rules, blocked) : p.ops.length ? p.id : '');
  used.forEach((p, i) => {
    const band = (e: EdgeBand) => (e === '' ? '' : `ABS_${bandNumber(e, options.construction).replace('.', '')}`), c = cabinets.get(p.cabinetId);
    rows.push([
      'PARTS_INF', 1, i + 1, text(`${p.name} ${p.id}`, 100), 1, d(tenths(p.length)), d(tenths(p.width)), job, band(p.edges.L1), band(p.edges.L2), band(p.edges.W1), band(p.edges.W2),
      '', '', '', '', '', '', '', '', drilling(p), p.cabinetNo, text(c?.name ?? '', 100), c ? d(tenths(c.W)) : '', c ? d(tenths(c.H)) : '', c ? d(tenths(c.D)) : '', '', text(c?.roomName ?? '', 100), p.id,
    ]);
  });
  /* cate un rand de placa pentru fiecare format */
  const boards: { material: string; length: number; width: number; count: number }[] = [];
  const boardIndex = (material: string, s: CutSheet): number => {
    const k = boards.findIndex((b) => b.material === material && b.length === s.length && b.width === s.width);
    if (k >= 0) return k + 1;
    boards.push({ material, length: s.length, width: s.width, count: 0 });
    return boards.length;
  };
  for (const m of plans) for (const s of m.sheets) boards[boardIndex(m.materialId, s) - 1].count += s.repeat;
  boards.forEach((b, i) => rows.push([
    'BOARDS', 1, i + 1, `${codes.get(b.material)}/${String(boards.slice(0, i + 1).filter((x) => x.material === b.material).length).padStart(2, '0')}`, materialIndex.get(b.material) as number,
    d(tenths(b.length)), d(tenths(b.width)), b.count, b.count, 0, 0, '', '', grainOf(b.material), 0,
  ]));
  let pattern = 0;
  const made = new Map<number, number>(), deepest = new Map<string, number>();
  const patterns: (string | number)[][] = [];
  for (const m of plans) {
    for (const s of m.sheets) {
      pattern += 1;
      const L = tenths(s.length), W = tenths(s.width);
      const at = (p: CutPlacement): TenthPiece => ({ x0: tenths(p.x), x1: tenths(p.x) + tenths(p.l), y0: tenths(p.y), y1: tenths(p.y) + tenths(p.w), part: indexOf.get(p.partId) as number });
      const pieces = s.pieces.map(at);
      if (pieces.some((p) => p.x0 < 0 || p.y0 < 0 || p.x1 > L || p.y1 > W)) throw new Error('ptx: o piesa iese din placa');
      for (const p of s.pieces) {
        const part = partById.get(p.partId) as ProductionPart;
        if (part.grain && tenths(p.l) !== tenths(part.cutLength)) throw new Error(`ptx: piesa ${p.partId} are fibra si e asezata de-a curmezisul`);
      }
      const tree = ptxTree(pieces, { x0: 0, x1: L, y0: 0, y1: W }, kerf, 1, false);
      const own = new Map<number, number>();
      checkPtx(tree, W, L, kerf, sizes, own);
      for (const [part, n] of own) made.set(part, (made.get(part) ?? 0) + n * s.repeat);
      patterns.push(['PATTERNS', 1, pattern, boardIndex(m.materialId, s), 0, s.repeat, s.repeat, 1, '', 0, 0]);
      let cut = 0, sequence = 1;
      if (options.mainRecord) patterns.push(['CUTS', 1, pattern, ++cut, 0, 0, d(L), 0, 0, 0, 'MAIN']);
      const walk = (nodes: PtxNode[]): void => {
        for (const n of nodes) {
          patterns.push(['CUTS', 1, pattern, ++cut, n.repeat ? sequence : 0, n.waste ? 90 + n.phase : n.phase, d(n.size), n.repeat, n.part, n.part ? Math.max(1, n.repeat) * s.repeat : 0]);
          sequence += n.repeat;
          deepest.set(m.materialId, Math.max(deepest.get(m.materialId) ?? 3, n.phase));
          walk(n.children);
        }
      };
      walk(tree);
    }
  }
  for (const m of plans) {
    const x = materialById.get(m.materialId), k = dot(kerf / 10, 1);
    /* RULE1 = cea mai adanca faza de taiere; fara taieturi de cap, fara rotirea placii */
    rows.push(['MATERIALS', 1, materialIndex.get(m.materialId) as number, codes.get(m.materialId) as string, text(x?.name ?? '', 50), dot(x?.thickness ?? 0, 1), 1, k, k, trim, trim, trim, trim, 0, 0, 0, deepest.get(m.materialId) ?? 3, 0, 0, 0, '', grainOf(m.materialId)]);
  }
  used.forEach((p, i) => { if (made.get(i + 1) !== placed.get(p.id)) throw new Error(`ptx: piesa ${p.id}: ${made.get(i + 1) ?? 0} taiate din ${placed.get(p.id)}`); });
  return file([...rows, ...patterns].map((r) => r.join(',')));
}

/* ------------------------------ lista formatelor ------------------------------ */
export type CutFormatId = 'supplier-csv' | 'cutlist-optimizer' | 'opticut' | 'optimik' | 'cutrite-pnx' | 'cutrite-ptx';
export interface CutFormat {
  id: CutFormatId;
  ext: string;
  label: string;
  size: SizeBasis;             // cotele scrise implicit
  sizes: SizeBasis[];          // ce se poate alege
  needsPlan: boolean;          // true = are nevoie de planul de debitare, nu doar de lista
  experimental: boolean;       // scris dupa documentatie, neincercat in program / pe utilaj
  notes: string;
}
/* cota finita se ofera doar unde fisierul are si coloanele de cant: fara ele, nimeni nu stie pe ce laturi se scad cei 2 mm */
const BOTH: SizeBasis[] = ['FINISHED', 'CUT'];
export const CUT_FORMATS: readonly CutFormat[] = [
  {
    id: 'supplier-csv', ext: 'csv', label: 'Listă pentru furnizor (Excel)', size: 'FINISHED', sizes: BOTH, needsPlan: false, experimental: false,
    notes: 'Cote finite, cu cantul inclus: furnizorul scade cantul. Lungimea este pe direcția fibrei; „față” și „spate” sunt muchiile de pe lungime. Întrebați furnizorul ce cote vrea: dacă scădeți amândoi cantul, piesa iese prea mică.',
  },
  {
    id: 'cutlist-optimizer', ext: 'csv', label: 'CutList Optimizer (CSV)', size: 'CUT', sizes: BOTH, needsPlan: false, experimental: true,
    notes: 'Cote de tăiere: cantul de 2 mm este deja scăzut, cel de 0,4 mm nu se scade. Coloanele se recunosc după nume. Numele lor sunt luate dintr-un fișier exportat de program, nu din documentația lui.',
  },
  {
    id: 'opticut', ext: 'csv', label: 'OptiCut (CSV)', size: 'CUT', sizes: ['CUT'], needsPlan: false, experimental: true,
    notes: 'Cote de tăiere. Separator „;”, fără rând de titlu. La Import > Format alegeți ordinea: Material, Quantity, Reference, Height, Width, Grain, cu unitatea mm. Verificați direcția fibrei la piesele mai late decât lungi (codul 2).',
  },
  {
    id: 'optimik', ext: 'csv', label: 'Optimik 4 (CSV)', size: 'FINISHED', sizes: BOTH, needsPlan: false, experimental: true,
    notes: 'Are și cota finită (Length, Width), și cota de tăiere (CutLength, CutWidth). Primul rând are codurile câmpurilor din manual: în șablonul de import săriți un rând și alegeți separatorul „;” și punctul la zecimale.',
  },
  {
    id: 'cutrite-pnx', ext: 'pnx', label: 'Cut Rite, listă de piese (PNX)', size: 'CUT', sizes: ['CUT'], needsPlan: false, experimental: true,
    notes: 'Cote de tăiere. Codul materialului trebuie să existe în biblioteca de plăci din Cut Rite. Dacă fibra nu se citește corect, alegeți codurile Y / N în loc de 1 / 0.',
  },
  {
    id: 'cutrite-ptx', ext: 'ptx', label: 'Fierăstrău cu comandă numerică (PTX, plan optimizat)', size: 'CUT', sizes: ['CUT'], needsPlan: true, experimental: true,
    notes: 'Neverificat pe utilaj. Încercați întâi importul, fără să tăiați. Fișierul are planul de debitare cu cote de tăiere; pe ecranul fierăstrăului placa poate apărea întoarsă față de planul tipărit. Unele fierăstraie citesc doar fișiere cu nume de cel mult 8 litere și cifre.',
  },
];

function formatOf(id: CutFormatId): CutFormat {
  const format = CUT_FORMATS.find((f) => f.id === id);
  if (!format) throw new Error(`cut-files: format necunoscut (${id})`);
  return format;
}
/* cota ceruta, daca formatul o are; altfel a lui. Si continutul, si numele fisierului o iau de aici, deci spun acelasi lucru */
const sizeFor = (format: CutFormat, asked?: SizeBasis): SizeBasis => (asked && format.sizes.includes(asked) ? asked : format.size);

export interface CutFileRequest extends CutFileOptions, Omit<PtxOptions, 'title' | 'materialId' | 'oneDecimal'> { plan?: CutPlan }
/* un fisier dupa id-ul formatului; PTX cere planul */
export function cutFile(id: CutFormatId, model: ProductionModel, options: CutFileRequest = {}): string {
  if (id === 'cutrite-ptx') {
    if (!options.plan) throw new Error('ptx: lipseste planul de debitare');
    return ptxForPlan(model, options.plan, options);
  }
  const lines = cutLines(model), own = { ...options, size: sizeFor(formatOf(id), options.size) };
  switch (id) {
    case 'supplier-csv': return supplierCsv(lines, own);
    case 'cutlist-optimizer': return cutListOptimizerCsv(lines, own);
    case 'opticut': return optiCutCsv(lines, own);
    case 'optimik': return optimikCsv(lines, own);
    default: return cutRitePnx(lines, own);
  }
}
/* numele fisierului spune ce cote are: „lista-debitare_cote-finite.csv”.
   `short` = cel mult 8 litere si cifre, cum cer unele fierastraie pentru PTX. Se pastreaza coada numelui: la „OF-2026-0001”
   primele 8 semne ar fi aceleasi la toate proiectele din an */
export function cutFileName(id: CutFormatId, options: { base?: string; size?: SizeBasis; short?: boolean } = {}): string {
  const format = formatOf(id);
  if (options.short) return `${codeText(options.base ?? '', 200).replace(/[-_]/g, '').slice(-8) || 'PLAN'}.${format.ext}`;
  const size = sizeFor(format, options.size);
  const base = options.base ?? (id === 'supplier-csv' ? 'lista-debitare' : id === 'cutrite-ptx' ? 'plan-debitare' : `lista-debitare_${id}`);
  return `${base}_${size === 'FINISHED' ? 'cote-finite' : 'cote-de-taiere'}.${format.ext}`;
}
