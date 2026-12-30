/* Productie: foaia de debitare cu 14 coloane (docs/23 §11), pentru programul de optimizare al firmei: CORP, PANOU, TEXTURA … BARCODE.
   Un rand pentru fiecare piesa din fiecare corp, la cota de TAIERE; stanga si dreapta raman randuri separate, fiindca au programe
   diferite (de aceea nu se foloseste cutLines, care le uneste). .xls cu numere si texte adevarate, si acelasi tabel in CSV.
   Codurile sunt ale firmei (rules.lists). Foaia nu are loc de observatii, deci ce nu se taie la cota calculata (piesa cu o eroare, piesa cu
   alta cota, placa dublata, piesa fara cota) nu primeste rand: lipseste din foaie si e spus in `notes`. NEVERIFICAT: importul in Cut Rite nu a fost incercat. */
import { partCode, type ListRules, type PartCodeKey } from '../export-rules';
import { clean } from '../geometry';
import type { ProductionRules } from '../rules';
import type { EdgeBand, EdgeBands, ProductionModel, ProductionPart } from '../types';
import { blockedParts } from '../validate';
import { programBarcode } from './cnc';
import { asciiText, cutSizeNotes, CUT_FORMATS, type CutFormat, type CutFormatId } from './cut-files';
import { xlsFile } from './xls';

/* a treisprezecea coloana nu are nume si ramane goala: importul merge pe pozitia coloanelor */
export const SHEET14_HEADER = ['CORP', 'PANOU', 'TEXTURA', 'GROSIME', 'LUNGIME', 'LATIME', 'CANTITATE', 'STRUCTURA', 'L1', 'L2', 'W1', 'W2', '', 'BARCODE'] as const;
const WIDTHS = [7, 24, 16, 10, 10, 9, 12, 13, 13, 13, 13, 13, 3, 12];

export interface Sheet14Row {
  part: ProductionPart;
  /** cum se gaseste randul in foaie: numarul corpului si codul piesei, „1 PL_ST” */
  label: string;
  cells: (string | number)[];
}
/** NO_TEXTURE = numele materialului nu are codul decorului (in TEXTURA e scris numele); SAME_TEXTURE = doua materiale au ajuns la acelasi
    cod, deci s-ar taia din aceeasi placa; la celelalte piesele nu au rand in foaie: NO_SIZE = nu au cota, STOPPED = au o eroare,
    OTHER_SIZE = se taie la alta cota decat cea calculata, DOUBLED = placa lipita din doua */
export const SHEET14_NOTES = ['NO_TEXTURE', 'SAME_TEXTURE', 'NO_SIZE', 'STOPPED', 'OTHER_SIZE', 'DOUBLED'] as const;
export interface Sheet14Note { code: (typeof SHEET14_NOTES)[number]; params: Record<string, string>; parts: string[]; message: string }
/** codul din TEXTURA al fiecarei placi din foaie si de unde vine: FIRM = scris de firma, NAME = citit din numele materialului,
    RULE = din regulile listei (spatele subtire, MDF), NONE = nu s-a putut citi, trebuie scris */
export interface Sheet14Texture { materialId: string; name: string; thickness: number; code: string; from: 'FIRM' | 'NAME' | 'RULE' | 'NONE' }
export interface Sheet14 { rows: Sheet14Row[]; notes: Sheet14Note[]; textures: Sheet14Texture[] }
export interface Sheet14Options {
  /* codurile scrise de firma, dupa id-ul materialului; trec inaintea celor citite. Unul nevalid e ca si lipsa */
  textures?: Readonly<Record<string, string>>;
}
const NOTE_TEXTS: Record<Sheet14Note['code'], (p: Record<string, string>) => string> = {
  NO_TEXTURE: (p) => `Din numele materialului „${p.name}” nu se înțelege codul decorului. În coloana TEXTURA scrie „${p.texture}”: scrieți codul plăcii așa cum este în programul de debitare.`,
  SAME_TEXTURE: (p) => `Materiale diferite au același cod în coloana TEXTURA („${p.texture}”): ${p.names}. Dacă nu sunt aceeași placă, scrieți alt cod la unul dintre ele.`,
  DOUBLED: (p) => `Placa de ${p.thickness} mm se lipește din două: piesa nu are rând în foaie. Adăugați-o de mână, cu adaosul pe care îl lăsați la lipire.`,
  NO_SIZE: () => 'Piesa nu are o cotă care se poate tăia, deci nu are rând în foaie. Verificați cotele corpului.',
  STOPPED: () => 'Piesa are o eroare, deci nu are rând în foaie până nu se corectează. Mesajul ei este la verificări.',
  OTHER_SIZE: () => 'Piesa nu se taie la cota calculată, deci nu are rând în foaie. La verificări scrie ce cotă îi trebuie: adăugați-o de mână.',
};

/* in aplicatie L1 e mereu muchia din FATA a placii; in foaia firmei, la placile culcate, fata e L2 (la laterale si la peretele
   despartitor ramane L1). Se schimba doar aici, la scriere */
const FRONT_ON_L2: ReadonlySet<PartCodeKey> = new Set(['BOTTOM', 'RAIL_FRONT', 'RAIL_BACK', 'TOP_BETWEEN', 'TOP_OVER', 'SHELF_LOOSE', 'SHELF_FIXED']);
const listEdges = (part: ProductionPart): EdgeBands => {
  const { L1, L2, W1, W2 } = part.edges;
  return part.codeKey && FRONT_ON_L2.has(part.codeKey) ? { L1: L2, L2: L1, W1, W2 } : { L1, L2, W1, W2 };
};
const DIGIT: Record<EdgeBand, string> = { '': '0', '0.4': '1', '2': '2' };
/* de aici cantul obisnuit nu mai acopera placa */
const WIDE_BOARD_MM = 30;
const bandCode = (band: EdgeBand, part: ProductionPart, lists: ListRules): string => (band === '' ? '' : band === '0.4' ? lists.bandThin : part.thickness >= WIDE_BOARD_MM ? lists.bandDouble : lists.bandThick);

/* decorul si structura din numele materialului: „… H1180 ST37 18,6mm” → H1180_ST37. Codul materialului din catalog e al furnizorului,
   nu al decorului. null = numele nu le spune, sau spune doua feluri */
export function decorCode(name: string): string | null {
  const found = new Set([...String(name ?? '').matchAll(/(?:^|[^A-Za-z0-9])([A-Z]{0,2}\d{3,5})[ _-]+((?!MM|CM)[A-Z]{2}\d{0,2})(?![A-Za-z0-9])/g)].map((m) => `${m[1]}_${m[2]}`));
  return found.size === 1 ? [...found][0] : null;
}
const codeOf = (text: string): string => asciiText(text).toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_/, '').slice(0, 50).replace(/_$/, '');
/** codul scris de om: litere mari, cifre, „_”, „-”, „.”, „/” si spatii; null = nu se poate scrie in foaie (virgula, ghilimele, semn la inceput) */
export const TEXTURE_PATTERN = /^[A-Z0-9][A-Z0-9_./ -]{0,49}$/;
export function textureCode(text: unknown): string | null {
  const code = typeof text === 'string' ? text.trim().replace(/\s+/g, ' ').toUpperCase() : '';
  return TEXTURE_PATTERN.test(code) ? code : null;
}

/* numarul corpului din proiect; piesele camerei (cornisa) nu au corp */
const corpOf = (part: ProductionPart): number => Number(/^C(\d+)$/.exec(part.cabinetNo)?.[1] ?? 0);
const pieceOf = (part: ProductionPart): number => Number(/(\d+)$/.exec(part.id)?.[1] ?? 0);

/** randurile foii: pe materiale, apoi corp, apoi numarul piesei; doar ce se taie din placi (sticla, MDF vopsit si blatul se comanda) */
export function sheet14(model: ProductionModel, rules: Pick<ProductionRules, 'files' | 'machine'> & { lists: ListRules }, options: Sheet14Options = {}): Sheet14 {
  const { lists } = rules, blocked = blockedParts(model), otherSize = cutSizeNotes(model), notes: Sheet14Note[] = [], textures = new Map<string, Sheet14Texture>();
  const note = (code: Sheet14Note['code'], params: Record<string, string>, part: ProductionPart) => {
    const known = notes.find((n) => n.code === code && JSON.stringify(n.params) === JSON.stringify(params));
    if (known) known.parts.push(part.id); else notes.push({ code, params, parts: [part.id], message: NOTE_TEXTS[code](params) });
  };
  /* doua materiale cu nume diferite nu ajung la acelasi text: ar fi taiate din aceeasi placa */
  const used = new Set<string>();
  const fromName = (text: string): string => {
    const base = codeOf(text) || 'MATERIAL';
    let own = base;
    for (let n = 2; used.has(own); n++) own = `${base.slice(0, 47)}_${n}`;
    used.add(own);
    return own;
  };
  const texture = (materialId: string, part: ProductionPart): string => {
    let own = textures.get(materialId);
    if (!own) {
      const firm = textureCode(options.textures && Object.hasOwn(options.textures, materialId) ? options.textures[materialId] : null);
      const rule = part.materialKind === 'pfl' ? lists.backTexture : part.materialKind === 'mdf' ? 'MDF' : null, read = decorCode(part.materialName);
      const [code, from]: [string, Sheet14Texture['from']] = firm ? [firm, 'FIRM'] : rule ? [rule, 'RULE'] : read ? [read, 'NAME'] : [fromName(part.materialName || part.materialCode), 'NONE'];
      own = { materialId, name: part.materialName, thickness: clean(part.thickness, 2), code, from };
      textures.set(materialId, own);
    }
    if (own.from === 'NONE') note('NO_TEXTURE', { name: own.name, texture: own.code }, part);
    return own.code;
  };

  const materials = new Map(model.materials.map((m, i) => [m.id, { rank: i, thickness: m.thickness, sheet: m.sheet !== null }]));
  const listed = model.parts.flatMap((part) => { const id = part.materialId, m = id === null ? undefined : materials.get(id); return id !== null && m?.sheet ? [{ part, id, m }] : []; })
    .sort((a, b) => a.m.rank - b.m.rank || corpOf(a.part) - corpOf(b.part) || pieceOf(a.part) - pieceOf(b.part));
  const rows = listed.flatMap(({ part, id, m }): Sheet14Row[] => {
    const length = clean(part.cutLength, 2), width = clean(part.cutWidth, 2), thickness = clean(part.thickness, 2);
    if (!(length > 0 && width > 0)) { note('NO_SIZE', {}, part); return []; }
    if (blocked.has(part.id)) { note('STOPPED', {}, part); return []; }
    if (otherSize.has(part.id)) { note('OTHER_SIZE', {}, part); return []; }
    if (m.thickness > 0 && part.thickness >= 1.5 * m.thickness) { note('DOUBLED', { thickness: String(thickness).replace('.', ',') }, part); return []; }
    const corp = corpOf(part), code = partCode(part, lists), edges = listEdges(part), digits = [edges.L1, edges.L2, edges.W1, edges.W2].map((b) => DIGIT[b]).join('');
    const bands = [edges.L1, edges.L2, edges.W1, edges.W2].map((b) => bandCode(b, part, lists));
    return [{
      part, label: `${corp} ${code}`,
      cells: [corp, digits === '0000' ? code : `${code} [${digits}]`, texture(id, part), thickness, length, width, part.quantity, part.grain ? 'Y' : 'N', ...bands, '', programBarcode(part, rules, blocked)],
    }];
  });
  /* spatele alb si cel negru au acelasi cod in regulile listei: se spune, ca firma sa-l schimbe pe unul. Doua coduri scrise de ea raman cum le-a vrut */
  const all = [...textures.values()], same = (t: Sheet14Texture): Sheet14Texture[] => all.filter((x) => x.code === t.code && x.thickness === t.thickness);
  for (const t of all) {
    const twins = same(t);
    if (twins.length < 2 || twins[0] !== t || twins.every((x) => x.from === 'FIRM')) continue;
    for (const { part, id } of listed) if (twins.some((x) => x.materialId === id)) note('SAME_TEXTURE', { texture: t.code, names: twins.map((x) => x.name).join('; ') }, part);
  }
  return { rows, notes, textures: all };
}
const table = (sheet: Sheet14): (string | number)[][] => [[...SHEET14_HEADER], ...sheet.rows.map((r) => r.cells)];
export const sheet14Xls = (sheet: Sheet14): Uint8Array => xlsFile({ sheetName: 'Sheet1', rows: table(sheet), widths: WIDTHS });
/* celulele au doar litere, cifre si cateva semne (formele codurilor sunt in export-rules.ts): nu cer ghilimele si nu pot fi formule */
export const sheet14Csv = (sheet: Sheet14): string => table(sheet).map((r) => r.join(',')).join('\r\n') + '\r\n';

/* ------------------------------ formatele de pe pagina ------------------------------ */
export type SheetFormatId = 'sheet14-xls' | 'sheet14-csv';
export interface SheetFormat extends Omit<CutFormat, 'id'> { id: SheetFormatId }
const SHEET_NOTES = 'Cote de tăiere, câte un rând pentru fiecare piesă din fiecare corp. La import alegeți ordinea coloanelor din fișier și săriți un rând, cel cu titluri; coloana a treisprezecea rămâne goală. Codul din TEXTURA trebuie să existe în biblioteca de plăci.';
export const SHEET14_FORMATS: readonly SheetFormat[] = [
  { id: 'sheet14-xls', ext: 'xls', label: 'Cut Rite, foaie cu 14 coloane (.xls)', size: 'CUT', sizes: ['CUT'], needsPlan: false, experimental: true, notes: SHEET_NOTES },
  { id: 'sheet14-csv', ext: 'csv', label: 'Aceeași foaie cu 14 coloane, în CSV', size: 'CUT', sizes: ['CUT'], needsPlan: false, experimental: true, notes: SHEET_NOTES },
];
/** formatele listei de debitare, in ordinea de pe pagina: foaia firmei intai, cand ea a ales-o; fara regulile ei, cele dinainte */
export const cutFormatsFor = (rules: Pick<ProductionRules, 'lists'>): readonly (CutFormat | SheetFormat)[] => (rules.lists?.format === 'SHEET14' ? [...SHEET14_FORMATS, ...CUT_FORMATS] : CUT_FORMATS);
export const isSheet14 = (id: CutFormatId | SheetFormatId): id is SheetFormatId => id === 'sheet14-xls' || id === 'sheet14-csv';
/** numele fisierului spune ce cote are, ca la celelalte liste */
export const sheet14FileName = (id: SheetFormatId): string => `lista-debitare_14-coloane_cote-de-taiere.${id === 'sheet14-xls' ? 'xls' : 'csv'}`;
