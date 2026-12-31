import { z } from 'zod';
import type { AiPackUsageDto } from './ai-messages';
import { QUOTING_ZONE_FILLS, QUOTING_ZONE_TYPES } from './quoting.schemas';

/* OR-7c (docs/20 §OR-7c, D-OR-8) — chatul AI pe 3D. Firma scrie („muta frigiderul la stanga, insula de 2,4 m”), Claude
   raspunde DOAR cu o modificare de date: o lista de operatii din schema de mai jos (nu scrie cod). Serverul valideaza
   operatiile si le aplica prin aceleasi functii ca planificatorul (`planner3d` / `draftEdit` din @marketplace/pricing);
   intoarce ciorna noua, nesalvata: interfata o pune printr-o singura editare (un pas de anulare), apoi pretul si 3D-ul se
   refac pe drumul obisnuit. O operatie invalida → nimic din mesaj nu se aplica, cu explicatia.
   - Contorizarea: cheia de plan AI_3D_CHAT (lunara, separata de AI_SKETCH_READS); un mesaj = un raspuns AI. Un raspuns
     esuat din vina furnizorului (indisponibil, refuz, taiat, raspuns care nu trece schema) se restituie; un raspuns valid
     ale carui operatii nu se pot aplica ramane numarat (AI-ul a raspuns; explicatia e raspunsul).
   - Schema JSON trimisa la API e in subsetul structured outputs (fara min / max, toate campurile obligatorii, valori-santinela
     "" / 0 / -1); limitele adevarate sunt in zod (`chat3dResponseSchema`). */

export const CHAT3D_FEATURE = 'AI_3D_CHAT' as const;
/** mesajul firmei (dupa mascare pleaca la Claude) */
export const CHAT3D_MESSAGE_MAX = 1_000;
/** cel mult atatea operatii intr-un raspuns */
export const CHAT3D_MAX_OPS = 12;
export const CHAT3D_REPLY_MAX = 1_500;
/** dimensiunile primite de la AI (mm) */
export const CHAT3D_DIM_MIN_MM = 50;
export const CHAT3D_DIM_MAX_MM = 6_000;

export const CHAT3D_OPS = ['MUTA', 'ADAUGA', 'STERGE', 'REDIMENSIONEAZA', 'MATERIAL', 'ZONE'] as const;
export type Chat3dOpKind = (typeof CHAT3D_OPS)[number];
export const CHAT3D_SIDES = ['', 'STANGA', 'DREAPTA'] as const;
export const CHAT3D_ROLES = ['', 'CORP', 'FRONT', 'BLAT'] as const;
export const CHAT3D_ZONE_TYPES = QUOTING_ZONE_TYPES;
export const CHAT3D_ZONE_FILLS = ['', ...QUOTING_ZONE_FILLS] as const;

const id = z.string().max(64);
const int = (min: number, max: number) => z.number().int().min(min).max(max);
const dim = z.number().int().refine((v) => v === 0 || (v >= CHAT3D_DIM_MIN_MM && v <= CHAT3D_DIM_MAX_MM), { message: `0 or ${CHAT3D_DIM_MIN_MM}..${CHAT3D_DIM_MAX_MM} mm` });

const chat3dCellSchema = z
  .object({
    fel: z.enum(CHAT3D_ZONE_TYPES),
    umplere: z.enum(CHAT3D_ZONE_FILLS),
    numar: int(0, 20),
    inaltimeMm: z.number().int().refine((v) => v === 0 || (v >= CHAT3D_DIM_MIN_MM && v <= CHAT3D_DIM_MAX_MM)),
    foi: int(0, 2),
  })
  .strict();
const chat3dColumnSchema = z
  .object({ latimeMm: z.number().int().refine((v) => v === 0 || (v >= CHAT3D_DIM_MIN_MM && v <= CHAT3D_DIM_MAX_MM)), compartimente: z.array(chat3dCellSchema).min(1).max(10) })
  .strict();

export const chat3dOpSchema = z
  .object({
    op: z.enum(CHAT3D_OPS),
    corpId: id,
    bucata: int(0, 999),
    deplasareMm: int(-20_000, 20_000),
    langaCorpId: id,
    latura: z.enum(CHAT3D_SIDES),
    pereteId: z.string().max(20),
    distantaDeLaStangaMm: int(-1, 50_000),
    tip: z.string().max(64),
    cameraId: id,
    nume: z.string().max(120),
    latimeMm: dim,
    inaltimeMm: dim,
    adancimeMm: dim,
    rol: z.enum(CHAT3D_ROLES),
    materialId: z.string().max(64),
    coloane: z.array(chat3dColumnSchema).max(10),
  })
  .strict();
export type Chat3dOp = z.infer<typeof chat3dOpSchema>;

export const chat3dResponseSchema = z
  .object({
    raspuns: z.string().max(CHAT3D_REPLY_MAX),
    operatii: z.array(chat3dOpSchema).max(CHAT3D_MAX_OPS),
  })
  .strict();
export type Chat3dResponse = z.infer<typeof chat3dResponseSchema>;

/** cererea interfetei: mesajul si ciorna de acum (nesalvata poate), camera deschisa in 3D */
export const chat3dRequestSchema = z
  .object({
    message: z.string().trim().min(1).max(CHAT3D_MESSAGE_MAX),
    roomId: z.string().max(64).nullable().optional(),
    draft: z.unknown(),
  })
  .strict();
export type Chat3dRequest = z.infer<typeof chat3dRequestSchema>;

/** de ce o operatie nu s-a aplicat (interfata le arata in limba paginii) */
export const CHAT3D_REFUSALS = [
  'CABINET_NOT_FOUND',
  'ROOM_NOT_FOUND',
  'WALL_NOT_FOUND',
  'NOT_MOVABLE',
  'NO_ROOM_ON_WALL',
  'OVERLAP',
  'UNKNOWN_TYPE',
  'ROOM_REJECTS_TYPE',
  'DRAFT_LIMIT',
  'BAD_DIMENSIONS',
  'MATERIAL_NOT_FOUND',
  'MATERIAL_WRONG_GROUP',
  'ZONES_NOT_ALLOWED',
  'ZONES_INVALID',
  'NOTHING_TO_CHANGE',
  'PRICING_FAILED',
  'DRAFT_INVALID',
] as const;
export type Chat3dRefusal = (typeof CHAT3D_REFUSALS)[number];

export interface Chat3dAppliedOp {
  op: Chat3dOpKind;
  cabinetId: string | null;
  /** numele corpului (curatat de contacte) sau tipul, pentru lista din chat */
  label: string;
}

export interface Chat3dUsageDto {
  enabled: boolean;
  limit: number;
  used: number;
  periodStart: string;
  /** cheia platformei e pusa pe server (altfel chatul e inactiv, fara consum) */
  configured: boolean;
  /** D-OR-41: mesajele cumparate, folosite dupa limita lunii */
  pack: AiPackUsageDto;
}

export interface Chat3dResultDto {
  id: string;
  /** raspunsul AI-ului catre firma (mascat) */
  reply: string;
  /** 'APPLIED' = ciorna noua (de pus printr-o editare); 'NO_CHANGE' = doar raspuns; 'REFUSED' = nimic aplicat */
  status: 'APPLIED' | 'NO_CHANGE' | 'REFUSED';
  ops: Chat3dAppliedOp[];
  /** la REFUSED: operatia (de la 0) care nu s-a putut aplica si motivul */
  refusal: { index: number; op: Chat3dOpKind; reason: Chat3dRefusal; cabinetId: string | null } | null;
  /** ciorna cu operatiile aplicate (pentru cine nu vede costurile: fara campurile ascunse), doar la APPLIED */
  draft: unknown | null;
  usage: Chat3dUsageDto;
}

/* ------------------------------ schema JSON pentru output_config.format ------------------------------ */
type Js = Record<string, unknown>;
const jObj = (properties: Record<string, Js>, description?: string): Js => ({
  type: 'object',
  ...(description ? { description } : {}),
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const jArr = (items: Js, description?: string): Js => ({ type: 'array', items, ...(description ? { description } : {}) });
const jStr = (description: string, values?: readonly string[]): Js => ({ type: 'string', description, ...(values ? { enum: [...values] } : {}) });
const jInt = (description: string): Js => ({ type: 'integer', description });

/** Schema raspunsului pentru Claude. `typeIds` = tipurile de corp cunoscute (pentru ADAUGA; "" = nu se adauga). */
export function chat3dJsonSchema(typeIds: readonly string[]): Js {
  const cell = jObj({
    fel: jStr('OPEN (deschis), DOOR (usa), DRAWERS (sertare), FLAP (clapeta)', CHAT3D_ZONE_TYPES),
    umplere: jStr('SHELVES (polite), HANGING (bara), SHOE_RACK (pantofar); "" = nimic', CHAT3D_ZONE_FILLS),
    numar: jInt('cate polite / sertare / bare; 0 daca nu e cazul'),
    inaltimeMm: jInt('inaltimea compartimentului; 0 = impartit egal'),
    foi: jInt('la DOOR: 1 sau 2 foi; altfel 0'),
  });
  const op = jObj({
    op: jStr('MUTA (pe perete), ADAUGA (corp nou), STERGE, REDIMENSIONEAZA, MATERIAL, ZONE', CHAT3D_OPS),
    corpId: jStr('id-ul EXACT al corpului din proiect; "" la ADAUGA'),
    bucata: jInt('la corpurile cu cantitate > 1: a cata bucata (de la 0); altfel 0'),
    deplasareMm: jInt('MUTA: cat se muta de-a lungul peretelui, in mm; pozitiv = spre DREAPTA privind peretele din camera, negativ = spre stanga; 0 daca folosesti alt mod'),
    langaCorpId: jStr('MUTA / ADAUGA: corpul langa care se pune (lipit de el); "" daca nu'),
    latura: jStr('MUTA / ADAUGA cu langaCorpId: de care parte a lui, privind peretele (STANGA / DREAPTA); altfel ""', CHAT3D_SIDES),
    pereteId: jStr('MUTA / ADAUGA: id-ul peretelui tinta (din lista camerei); "" = peretele de acum / primul loc liber'),
    distantaDeLaStangaMm: jInt('MUTA / ADAUGA: unde incepe corpul pe perete, masurat de la capatul STANG al peretelui (privindu-l), in mm; -1 daca folosesti alt mod'),
    tip: jStr('ADAUGA: id-ul tipului de corp (EXACT din lista); altfel ""', ['', ...typeIds]),
    cameraId: jStr('ADAUGA: camera corpului nou; "" = camera deschisa'),
    nume: jStr('ADAUGA: denumire scurta (optional); altfel ""'),
    latimeMm: jInt('ADAUGA / REDIMENSIONEAZA: latimea in mm; 0 = neschimbata (implicitul tipului)'),
    inaltimeMm: jInt('ADAUGA / REDIMENSIONEAZA: inaltimea carcasei in mm; 0 = neschimbata'),
    adancimeMm: jInt('ADAUGA / REDIMENSIONEAZA: adancimea in mm; 0 = neschimbata'),
    rol: jStr('MATERIAL: CORP (carcasa), FRONT (toate fronturile corpului), BLAT; altfel ""', CHAT3D_ROLES),
    materialId: jStr('MATERIAL: id-ul EXACT al unui material din lista firmei; "" = revine la materialul proiectului'),
    coloane: jArr(jObj({ latimeMm: jInt('latimea coloanei; 0 = impartit egal'), compartimente: jArr(cell) }), 'ZONE: coloanele corpului, de la stanga; [] = fara zone (sau alta operatie)'),
  });
  return jObj({
    raspuns: jStr('ce ai facut sau de ce nu se poate, scurt, in limba firmei; fara cod'),
    operatii: jArr(op, 'operatiile, in ordine; [] daca doar raspunzi'),
  });
}
