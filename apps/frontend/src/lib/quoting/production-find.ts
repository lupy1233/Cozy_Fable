import { production } from '@marketplace/pricing';
import { plainText, type Part, type ProductionIndex } from './production-model';

// docs/23 — „Caută piesa după cod”: codul de pe eticheta (scris de om sau de cititorul de coduri de bare), numarul corpului,
// numele programului (PL_ST0101, la firma cu regulile ei), randul din lista furnizorului sau cuvinte din nume. Un text care arata a
// cod se potriveste doar exact: un cod din alt calcul nu deschide niciodata alta piesa.

export type Found =
  | { kind: 'part'; partId: string; side: 1 | 2 }
  | { kind: 'cabinet'; cabinetId: string }
  /** un rand dintr-o lista: P036 = lista de debitare din productie, R10 = lista din oferta; are una sau mai multe piese */
  | { kind: 'row'; code: string; from: 'supplier' | 'offer'; partIds: string[] };

export interface FindResult {
  /** textul e un cod (C15-08, 15-8, P036), nu cuvinte */
  code: boolean;
  /** potrivirea exacta a codului; null = nu exista in calculul asta */
  exact: Found | null;
  /** alte potriviri: codurile care incep asa sau piesele cu toate cuvintele scrise */
  more: Found[];
}

// „C15-08”, „c15 8”, „c15+08” (cititor setat pe alta tastatura) → C, 15, 8: literele si numerele, fara zerourile din fata
const tokensOf = (text: string): string[] => (plainText(text).toUpperCase().match(/[A-Z]+|\d+/g) ?? []).map((t) => (/^\d/.test(t) ? t.replace(/^0+(?=\d)/, '') : t));
const keyOf = (tokens: readonly string[]): string => tokens.join('|');
const isNumber = (t: string): boolean => /^\d/.test(t);
// numele programului, semn cu semn: „_” iese altfel dintr-un cititor pus pe alta tastatura, iar stelutele sunt capetele codului de bare
const programText = (text: string): string => plainText(text).trim().replace(/^\*+|\*+$/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '_');
// cinci semne din codul piesei, apoi corpul si piesa (cate doua cifre) si, uneori, fata a doua: intreg sau doar inceput
const PROGRAM_LIKE = /^[A-Z0-9_]{5}\d{1,4}(?:_\d?)?$/;

interface Codes {
  byKey: Map<string, Found>;
  /** codurile in ordinea listei, pentru „incep asa” */
  parts: { key: string; partId: string }[];
  letters: ReadonlySet<string>;
  /** programele numite dupa codul piesei; gol cand firma nu si-a ales numele acestea */
  programs: Map<string, Extract<Found, { kind: 'part' }>>;
}
const known = new WeakMap<ProductionIndex, Codes>();
function codesOf(index: ProductionIndex): Codes {
  const hit = known.get(index);
  if (hit) return hit;
  const byKey = new Map<string, Found>();
  const letters = new Set(['C', 'CAM', 'P', 'R']);
  const add = (text: string, found: Found) => {
    const tokens = tokensOf(text);
    if (!tokens.some(isNumber)) return '';
    const key = keyOf(tokens);
    // primul ramane: piesa inaintea corpului, corpul inaintea unui rand de lista
    if (!byKey.has(key)) byKey.set(key, found);
    if (!isNumber(tokens[0])) letters.add(tokens[0]);
    return key;
  };
  const parts: Codes['parts'] = [];
  const named: Codes['programs'] = new Map();
  for (const p of index.dto.model.parts) {
    parts.push({ key: add(p.id, { kind: 'part', partId: p.id, side: 1 }), partId: p.id });
    // codul de bare e numele programului: „C15-03_2” = aceeasi piesa, a doua fata in sus
    const programs = index.programsOf(p.id);
    for (const g of programs) {
      if (programs.length > 1) byKey.set(keyOf(tokensOf(`${p.id}_${g.side}`)), { kind: 'part', partId: p.id, side: g.side });
      if (p.program) named.set(programText(g.name), { kind: 'part', partId: p.id, side: g.side });
    }
  }
  for (const c of index.dto.model.cabinets) add(c.no, { kind: 'cabinet', cabinetId: c.id });
  for (const line of production.cutLines(index.dto.model)) add(line.code, { kind: 'row', code: line.code, from: 'supplier', partIds: line.parts.map((p) => p.id) });
  const offer = new Map<string, string[]>();
  for (const p of index.dto.model.parts) if (p.reperId) offer.set(p.reperId, [...(offer.get(p.reperId) ?? []), p.id]);
  for (const [code, partIds] of offer) add(code, { kind: 'row', code, from: 'offer', partIds });
  const codes: Codes = { byKey, parts, letters, programs: named };
  known.set(index, codes);
  return codes;
}

/** textul care arata a cod: cel mult un grup de litere cunoscut (C, P, R, CAM), apoi numere */
function looksLikeCode(codes: Codes, tokens: readonly string[]): boolean {
  const numbers = isNumber(tokens[0] ?? '') ? tokens : tokens.slice(1);
  return numbers.length > 0 && numbers.every(isNumber) && (numbers === tokens || codes.letters.has(tokens[0]));
}

const MORE_MAX = 60;

/** `textOf` = ce se citeste despre piesa in limba paginii (numele, partea, corpul); in el se cauta cuvintele */
export function findInProduction(index: ProductionIndex, text: string, textOf: (p: Part) => string): FindResult {
  const tokens = tokensOf(text);
  if (!tokens.length) return { code: false, exact: null, more: [] };
  const codes = codesOf(index);
  const name = programText(text);
  const program = codes.programs.get(name);
  if (program) return { code: true, exact: program, more: [] };
  if (looksLikeCode(codes, tokens)) {
    // „15-8” = „C15-08”: litera corpului se poate sari
    const key = keyOf(isNumber(tokens[0]) ? ['C', ...tokens] : tokens);
    const exact = codes.byKey.get(key) ?? null;
    const own = exact?.kind === 'part' ? exact.partId : null;
    // un rand isi arata piesele; un corp sau un cod inceput, piesele care incep asa
    const ids = exact?.kind === 'row' ? exact.partIds : codes.parts.filter((p) => p.partId !== own && p.key.startsWith(key)).map((p) => p.partId);
    return { code: true, exact, more: ids.slice(0, MORE_MAX).map((partId) => ({ kind: 'part', partId, side: 1 })) };
  }
  // un nume de program inceput arata piesele care incep asa; unul intreg, din alt calcul, nu arata nimic. „usa c12” ramane doua cuvinte
  if (codes.programs.size && !/\s/.test(text.trim()) && PROGRAM_LIKE.test(name)) {
    const ids = new Set([...codes.programs].flatMap(([own, f]) => (own.startsWith(name) ? [f.partId] : [])));
    return { code: true, exact: null, more: [...ids].slice(0, MORE_MAX).map((partId) => ({ kind: 'part', partId, side: 1 })) };
  }
  const words = plainText(text).split(/[^a-z0-9]+/).filter(Boolean);
  const all = (haystack: string): boolean => {
    const own = plainText(haystack).split(/[^a-z0-9]+/);
    // „c2” inseamna C2, nu si C20
    return words.every((w) => own.some((o) => (/\d/.test(w) ? o === w : o.startsWith(w))));
  };
  // codul piesei din lista firmei (coloana PANOU) si numele programului se cauta si ele ca niste cuvinte: „PL_ST” = toate lateralele stanga
  const { lists } = index.dto.rules;
  const listed = (p: Part): string => (lists ? `${production.partCode(p, lists)} ${p.program ?? ''}` : '');
  const more: Found[] = [];
  for (const p of index.dto.model.parts) {
    if (more.length >= MORE_MAX) break;
    if (all(`${p.id} ${p.cabinetNo} ${listed(p)} ${textOf(p)}`)) more.push({ kind: 'part', partId: p.id, side: 1 });
  }
  return { code: false, exact: null, more };
}

/** codul scris sau scanat → piesa, corpul ori randul lui; null = nu e in calculul asta */
export function findByCode(index: ProductionIndex, text: string): Found | null {
  const r = findInProduction(index, text, () => '');
  return r.code ? r.exact : null;
}
