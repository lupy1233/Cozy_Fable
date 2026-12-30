/* Lista de debitare si masina de gaurit ale firmei (docs/23 §11): codurile pieselor, ale cantului si ce incape in masina.
   Exista doar langa regulile de constructie; fara ele fisierele raman cele dinainte. Textele ajung in fisiere citite de alte
   programe, deci au forma fixa: litere mari, cifre si cateva semne. */

/* piesele cu cod propriu; FRONT_DRAWER primeste numarul frontului, de sus in jos */
export const PART_CODE_KEYS = [
  'SIDE_LEFT', 'SIDE_RIGHT', 'BOTTOM', 'RAIL_FRONT', 'RAIL_BACK', 'TOP_BETWEEN', 'TOP_OVER', 'SHELF_LOOSE', 'SHELF_FIXED', 'DIVIDER',
  'DOOR_LEFT', 'DOOR_RIGHT', 'DOOR_LIFT', 'DOOR_SLIDING', 'FRONT_DRAWER', 'FRONT_APPLIANCE', 'BOX_SIDE_LEFT', 'BOX_SIDE_RIGHT', 'BOX_FRONT', 'BOX_BACK', 'BOX_BOTTOM',
  'PLINTH', 'PANEL_LEFT', 'PANEL_RIGHT', 'FILLER_LEFT', 'FILLER_RIGHT', 'BACK_THIN', 'BACK_BOARD', 'OTHER',
] as const;
export type PartCodeKey = (typeof PART_CODE_KEYS)[number];

export const LIST_FORMATS = ['SHEET14', 'STANDARD'] as const;       // SHEET14 = foaia .xls cu 14 coloane; STANDARD = fisierele dinainte
export const PROGRAM_NAMES = ['CODE', 'PART'] as const;             // CODE = PL_ST0101, PART = C1-01
export interface ListRules {
  format: (typeof LIST_FORMATS)[number];
  codes: Record<PartCodeKey, string>;
  bandThin: string; bandThick: string; bandDouble: string;          // codurile cantului: subtire, gros, pe placa dublata
  backTexture: string;                                              // textura spatelui subtire
  programName: (typeof PROGRAM_NAMES)[number];
  extraSheetsPct: number; extraBandPct: number;                     // de comandat in plus
}

export const MACHINE_DIALECTS = ['STANDARD', 'WEEKE'] as const;     // WEEKE = programe cu variabilele l, w, t (neverificat pe o mostra)
export interface MachineRules {
  dialect: (typeof MACHINE_DIALECTS)[number];
  /* amandoua conteaza doar la programele WEEKE: ambele fete fara intoarcere, cu fata interioara in jos (un singur program pe piesa) */
  onePass: boolean;
  insideDown: boolean;
  throughMm: number;                                                // cu cat trece gaura strapunsa
  edgeDepthMm: number;                                              // cea mai adanca gaura in cant
  drills: number[]; edgeDrills: number[];
  minLengthMm: number; minWidthMm: number;
  maxLengthMm: number; maxWidthMm: number; maxThicknessMm: number;
  /* celelalte masini: sub cotele acestea piesa nu se taie, respectiv nu trece prin cantuitoare */
  cutLengthMm: number; cutWidthMm: number;
  bandLengthMm: number; bandWidthMm: number;
  /* ce nu a spus firma despre masina ei: valori de pornire. Ele doar avertizeaza; fisierul se opreste abia dupa raspunsul ei */
  assumed?: MachineLimitKey[];
}
/* ce poate si ce nu poate masina: burghiele, adancimea si marimile */
export const MACHINE_LIMIT_KEYS = ['drills', 'edgeDrills', 'edgeDepthMm', 'minLengthMm', 'minWidthMm', 'maxLengthMm', 'maxWidthMm', 'maxThicknessMm', 'cutLengthMm', 'cutWidthMm', 'bandLengthMm', 'bandWidthMm'] as const;
export type MachineLimitKey = (typeof MACHINE_LIMIT_KEYS)[number];

export const START_LIST_RULES: ListRules = {
  format: 'SHEET14',
  codes: {
    SIDE_LEFT: 'PL_ST', SIDE_RIGHT: 'PL_DR', BOTTOM: 'FNA', RAIL_FRONT: 'LEG_F', RAIL_BACK: 'LEG_S', TOP_BETWEEN: 'CAP_I', TOP_OVER: 'CAP_A',
    SHELF_LOOSE: 'PM_BP_50_5G32', SHELF_FIXED: 'PF_RX', DIVIDER: 'PD_MJ', DOOR_LEFT: 'UA_ST', DOOR_RIGHT: 'UA_DR', DOOR_LIFT: 'UA_RB', DOOR_SLIDING: 'UA_GL', FRONT_DRAWER: 'FS', FRONT_APPLIANCE: 'FR_EL',
    BOX_SIDE_LEFT: 'SL_ST', BOX_SIDE_RIGHT: 'SL_DR', BOX_FRONT: 'SF_IN', BOX_BACK: 'SS_PT', BOX_BOTTOM: 'SD_FU',
    PLINTH: 'PLINTA', PANEL_LEFT: 'ML_ST', PANEL_RIGHT: 'ML_DR', FILLER_LEFT: 'MP_ST', FILLER_RIGHT: 'MP_DR', BACK_THIN: 'PFL', BACK_BOARD: 'SP_PL', OTHER: 'PIESA',
  },
  bandThin: '22/1_PREF1', bandThick: '22/2_PREF1', bandDouble: '42/2_PREF1',
  backTexture: 'PFL_ALB', programName: 'CODE', extraSheetsPct: 15, extraBandPct: 10,
};
export const START_MACHINE_RULES: MachineRules = {
  dialect: 'STANDARD', onePass: true, insideDown: true, throughMm: 2, edgeDepthMm: 33,
  drills: [3, 5, 6, 8, 10, 15, 20, 25, 35], edgeDrills: [4.5, 5, 8],
  minLengthMm: 150, minWidthMm: 60, maxLengthMm: 2800, maxWidthMm: 1200, maxThicknessMm: 40,
  cutLengthMm: 70, cutWidthMm: 30, bandLengthMm: 100, bandWidthMm: 60,
};

/* aceleasi forme si limite in schema Zod (packages/shared), tinute egale de un test */
export const PART_CODE_PATTERN = /^(?=.{1,24}$)[A-Z][A-Z0-9_]*(?: [A-Z0-9_]+)*$/;
export const BAND_CODE_PATTERN = /^[A-Z0-9][A-Z0-9_./-]{0,23}$/;
export const LIST_LIMITS: Record<'extraSheetsPct' | 'extraBandPct', [number, number]> = { extraSheetsPct: [0, 100], extraBandPct: [0, 100] };
export const MACHINE_LIMITS: Record<Exclude<keyof MachineRules, 'dialect' | 'onePass' | 'insideDown' | 'drills' | 'edgeDrills' | 'assumed'>, [number, number]> = {
  throughMm: [0, 10], edgeDepthMm: [10, 80], minLengthMm: [0, 500], minWidthMm: [0, 500], maxLengthMm: [500, 6000], maxWidthMm: [300, 3000], maxThicknessMm: [10, 100],
  cutLengthMm: [0, 500], cutWidthMm: [0, 500], bandLengthMm: [0, 500], bandWidthMm: [0, 500],
};
export const DRILL_LIST = { max: 24, limits: [1, 60] as [number, number] };

type AnyRec = Record<string, unknown>;
const rec = (v: unknown): AnyRec => (v && typeof v === 'object' && !Array.isArray(v) ? (v as AnyRec) : {});
const text = (v: unknown, pattern: RegExp, fallback: string): string => (typeof v === 'string' && pattern.test(v) ? v : fallback);
const number = (v: unknown, [lo, hi]: [number, number], fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback);
const drills = (v: unknown, fallback: number[]): number[] => {
  const list = Array.isArray(v) ? [...new Set(v.filter((n): n is number => typeof n === 'number' && n >= DRILL_LIST.limits[0] && n <= DRILL_LIST.limits[1]))].slice(0, DRILL_LIST.max) : [];
  return (list.length ? list : [...fallback]).sort((a, b) => a - b);
};

/** codul cantului: latimea benzii / grosimea, apoi cat ia freza („22/1_PREF1”, „22/0.4”). Cat timp firma nu scrie altul, urmeaza cantul ei:
    altfel lista ar cere banda de 1 mm la o firma care lucreaza cu 0,4 */
export const bandCode = (widthMm: number, bandMm: number, premillMm: number): string => `${widthMm}/${bandMm}${premillMm > 0 ? `_PREF${premillMm}` : ''}`;
export function resolveListRules(input?: unknown, bands?: { thinMm: number; thickMm: number; premillMm: number }): ListRules {
  const g = rec(input), codes = rec(g.codes);
  const s = bands ? { ...START_LIST_RULES, bandThin: bandCode(22, bands.thinMm, bands.premillMm), bandThick: bandCode(22, bands.thickMm, bands.premillMm), bandDouble: bandCode(42, bands.thickMm, bands.premillMm) } : START_LIST_RULES;
  return {
    format: LIST_FORMATS.includes(g.format as ListRules['format']) ? (g.format as ListRules['format']) : s.format,
    codes: Object.fromEntries(PART_CODE_KEYS.map((k) => [k, text(codes[k], PART_CODE_PATTERN, s.codes[k])])) as ListRules['codes'],
    bandThin: text(g.bandThin, BAND_CODE_PATTERN, s.bandThin), bandThick: text(g.bandThick, BAND_CODE_PATTERN, s.bandThick), bandDouble: text(g.bandDouble, BAND_CODE_PATTERN, s.bandDouble),
    backTexture: text(g.backTexture, BAND_CODE_PATTERN, s.backTexture),
    programName: PROGRAM_NAMES.includes(g.programName as ListRules['programName']) ? (g.programName as ListRules['programName']) : s.programName,
    extraSheetsPct: number(g.extraSheetsPct, LIST_LIMITS.extraSheetsPct, s.extraSheetsPct), extraBandPct: number(g.extraBandPct, LIST_LIMITS.extraBandPct, s.extraBandPct),
  };
}
export function resolveMachineRules(input?: unknown): MachineRules {
  const g = rec(input), s = START_MACHINE_RULES;
  const out: MachineRules = {
    ...s,
    dialect: MACHINE_DIALECTS.includes(g.dialect as MachineRules['dialect']) ? (g.dialect as MachineRules['dialect']) : s.dialect,
    onePass: typeof g.onePass === 'boolean' ? g.onePass : s.onePass, insideDown: typeof g.insideDown === 'boolean' ? g.insideDown : s.insideDown,
    drills: drills(g.drills, s.drills), edgeDrills: drills(g.edgeDrills, s.edgeDrills),
  };
  for (const [key, limits] of Object.entries(MACHINE_LIMITS)) out[key as keyof typeof MACHINE_LIMITS] = number(g[key], limits, s[key as keyof typeof MACHINE_LIMITS]);
  /* versiunea inghetata tine toate valorile, deci si lista celor nespuse; in regulile firmei lista nu are voie sa fie scrisa. O limita
     aparuta mai tarziu lipseste din versiunile vechi: nici pe ea nu a spus-o firma, deci doar avertizeaza */
  const unsaid = Array.isArray(g.assumed) ? (g.assumed as unknown[]) : [], assumed = MACHINE_LIMIT_KEYS.filter((key) => unsaid.includes(key) || g[key] === undefined || g[key] === null);
  if (assumed.length) out.assumed = assumed;
  return out;
}
/** din limitele depasite (`false` = nu e depasita), macar una e spusa de firma, nu pusa de noi */
export const machineSays = (machine: MachineRules, ...over: (MachineLimitKey | false)[]): boolean => over.some((key) => key && !machine.assumed?.includes(key));

/** codul piesei in lista firmei; fronturile de sertar primesc si numarul lor, de sus in jos: „FS_01” */
export const partCode = (part: { codeKey?: PartCodeKey; codeNo?: number }, lists: ListRules): string => {
  const code = lists.codes[part.codeKey ?? 'OTHER'];
  return part.codeNo === undefined ? code : `${code}_${String(part.codeNo).padStart(2, '0')}`;
};
/** numele programului dupa codul piesei: primele 5 semne completate cu „_”, apoi corpul si piesa cu cate doua cifre. null = nu incape in 9 semne */
export function programCode(code: string, cabinet: number, piece: number): string | null {
  if (!(cabinet >= 1 && cabinet <= 99 && piece >= 1 && piece <= 99)) return null;
  const two = (n: number) => String(n).padStart(2, '0');
  return code.slice(0, 5).replace(/ /g, '_').padEnd(5, '_') + two(cabinet) + two(piece);
}
