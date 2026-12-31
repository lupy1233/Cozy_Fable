import { z } from 'zod';
import type { AiPackUsageDto } from './ai-messages';
import { cutAtCharBoundary, FURNITURE_BED_BASES, FURNITURE_BED_STORAGES, FURNITURE_BENCH_STYLES, FURNITURE_TABLE_SHAPES, QUOTING_ZONE_FILLS, QUOTING_ZONE_TYPES } from './quoting.schemas';
import { AI_SOURCE_KEY_RE, type ImportFlagCode } from './quoting-import';

/* OR-5 (D-OR-8, D-OR-13, D-OR-31…33) — AI-ul care citeste schita firmei si propune corpuri din cererea preluata.
   - Doar Claude, cu cheia platformei; modelul se alege din Admin (QUOTING_AI_MODELS).
   - Raspunsul are camp pentru TOT ce lipsea in aplicatia veche: materialul corpului si al fronturilor pe zone (jos / sus /
     coloane), suprascrierea pe corp si pe front, zonele corpurilor (OR-Z), piesele fara corp (OR-P), ordinea si legatura
     peretilor, optiunile (flacon, polita rotativa, imbinare, umpleri, manerul).
   - Mentiunile scrise de firma („fronturi PAL sus, MDF jos”) se citesc si determinist (readMaterialNote): ele bat ce a pus
     modelul pe zona respectiva, ca o greseala a modelului sa nu ceara corecturi de mana.
   - Schema JSON trimisa la API (aiResponseJsonSchema) e in subsetul acceptat de structured outputs: fara min / max, fara
     lungimi, toate obiectele cu additionalProperties: false. Limitele adevarate sunt in zod (aiSketchResponseSchema), care
     valideaza raspunsul inainte sa atinga ceva. */

// ---------------------------------------------------------------------------------------------------------------------
// Constante si setarile din Admin
// ---------------------------------------------------------------------------------------------------------------------
/** modelele Claude din care alege adminul (D-OR-8: doar Claude), de la cel mai nou; implicitul = QUOTING_AI_DEFAULT_MODEL */
export const QUOTING_AI_MODELS = ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-fable-5-2'] as const;
export type QuotingAiModel = (typeof QUOTING_AI_MODELS)[number];
export const QUOTING_AI_DEFAULT_MODEL: QuotingAiModel = 'claude-opus-5-5';
/** cheile din system_settings: modelul si comutatorul pozelor clientului (D-OR-13, oprit implicit) */
export const QUOTING_AI_SETTING_KEYS = { model: 'quoting_ai_model', clientPhotos: 'quoting_ai_client_photos_enabled' } as const;
export const QUOTING_AI_PROVIDER = 'anthropic';
/** cel mult atatea imagini pe o citire (schitele firmei sau pozele clientului) */
export const QUOTING_AI_MAX_IMAGES = 5;
/** mentiunile firmei (textul care pleaca la AI, mascat) */
export const QUOTING_AI_NOTE_MAX = 2_000;
/** schitele firmei: atasamente QUOTING_PROJECT, numarate cu documentele (D-OR-28) */
export const QUOTING_SKETCH_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const QUOTING_SKETCH_MAX_BYTES = 15 * 1024 * 1024;
/** limitele propunerii (o bucatarie mare are 40–60 de corpuri) */
export const AI_MAX_ROOMS = 12;
export const AI_MAX_WALLS = 8;
export const AI_MAX_CABINETS_PER_WALL = 40;
export const AI_MAX_CABINETS = 200;
/** cat timp se poate confirma o propunere (semnatura are momentul citirii) */
export const QUOTING_AI_PROPOSAL_TTL_MS = 24 * 60 * 60 * 1000;

// ---------------------------------------------------------------------------------------------------------------------
// Materialele: categoria (ce spune schita / mentiunea / clientul) + id-ul din catalogul firmei (din lista trimisa)
// ---------------------------------------------------------------------------------------------------------------------
export const AI_MATERIAL_CATEGORIES = ['', 'PAL', 'MDF', 'MDF_VOPSIT', 'MDF_INFOLIAT', 'MDF_FURNIR', 'LEMN_MASIV', 'STICLA', 'ALTUL'] as const;
export type AiMaterialCategory = (typeof AI_MATERIAL_CATEGORIES)[number];
/** de unde stie modelul materialul: mentiunea firmei, schita, raspunsul clientului sau o presupunere */
export const AI_MATERIAL_SOURCES = ['', 'MENTIUNE', 'SCHITA', 'CERERE', 'PRESUPUNERE'] as const;
/** grupa catalogului in care cauta serverul articolul unei categorii; null = nu e in catalogul de placi (alege firma) */
export function aiCategoryGroup(cat: string): 'SHEET' | 'MDF_FINISHED' | null {
  if (cat === 'PAL') return 'SHEET';
  if (cat === 'MDF' || cat.startsWith('MDF_')) return 'MDF_FINISHED';
  return null;
}
/** zonele de material ale unei camere, ca in motor (§9.6): carcass, frontLower, frontUpper, frontTall, worktop */
export const AI_ZONE_KEYS = ['carcass', 'frontLower', 'frontUpper', 'frontTall', 'worktop'] as const;
export type AiZoneKey = (typeof AI_ZONE_KEYS)[number];

// ---------------------------------------------------------------------------------------------------------------------
// Raspunsul modelului (zod = sursa de adevar; schema JSON de mai jos o oglindeste)
// ---------------------------------------------------------------------------------------------------------------------
export const AI_ROOM_TYPES = ['bucatarie', 'dormitor', 'dressing', 'living', 'hol', 'baie', 'birou'] as const;
export const AI_OPENINGS = ['balamale', 'push', 'glisante', 'fara'] as const;
export const AI_DRAWER_KINDS = ['bile', 'tandembox'] as const;
export const AI_SOCLES = ['picioare', 'plinta', 'fara'] as const;
export const AI_JOINERY = ['', 'demontabil', 'confirmat'] as const;
export const AI_HANDLES = ['', 'MANER', 'GOLA', 'FARA_MANER'] as const;
export const AI_CONFIDENCE = ['mare', 'medie', 'mica'] as const;
export const AI_FRONT_KINDS = ['DOOR', 'DOOR_UPPER', 'DOOR_LOWER', 'DRAWER_FRONT'] as const;
export const AI_ZONE_FILLS = ['', ...QUOTING_ZONE_FILLS] as const;

const txt = (max: number) => z.string().max(max);
// textele libere ale modelului: limitele nu se pot spune in schema (structured outputs) → peste limita se taie, nu pica citirea
const cut = (max: number) => z.string().transform((v) => cutAtCharBoundary(v, max));
const upTo = <T extends z.ZodTypeAny>(item: T, max: number) => z.array(item).transform((a) => a.slice(0, max));
const int = (max: number) => z.number().int().min(0).max(max);
const dimMm = int(20_000);

const aiMaterialSchema = z
  .object({
    categorie: z.enum(AI_MATERIAL_CATEGORIES),
    materialId: txt(64),
    decor: cut(120),
    sursa: z.enum(AI_MATERIAL_SOURCES),
  })
  .strict();
export type AiMaterial = z.infer<typeof aiMaterialSchema>;

const aiZoneCellSchema = z
  .object({
    fel: z.enum(QUOTING_ZONE_TYPES),
    umplere: z.enum(AI_ZONE_FILLS),
    numar: int(20),
    inaltimeMm: dimMm,
    foi: int(2),
    material: aiMaterialSchema,
  })
  .strict();
const aiZoneColumnSchema = z.object({ latimeMm: dimMm, compartimente: z.array(aiZoneCellSchema).max(10) }).strict();

const aiOptionsSchema = z
  .object({
    deschidere: z.enum(AI_OPENINGS),
    tipSertar: z.enum(AI_DRAWER_KINDS),
    soclu: z.enum(AI_SOCLES),
    subBlat: z.boolean(),
    contrablat: z.boolean(),
    decupaje: int(10),
    led: z.boolean(),
    sticla: z.boolean(),
    spateVazut: z.boolean(),
    usiStivuite: z.boolean(),
    lateralaVazutaSt: z.boolean(),
    lateralaVazutaDr: z.boolean(),
    flacon: z.boolean(),
    politaRotativa: z.boolean(),
    imbinare: z.enum(AI_JOINERY),
    umplereSt: dimMm,
    umplereDr: dimMm,
  })
  .strict();

const aiPieceSchema = z
  .object({
    depozitare: z.enum(['', ...FURNITURE_BED_STORAGES]),
    baza: z.enum(['', ...FURNITURE_BED_BASES]),
    forma: z.enum(['', ...FURNITURE_TABLE_SHAPES]),
    stil: z.enum(['', ...FURNITURE_BENCH_STYLES]),
    tablie: z.boolean(),
    tapitat: z.boolean(),
    rama: z.boolean(),
    picioare: int(8),
  })
  .strict();

export const aiCabinetSchema = z
  .object({
    tip: txt(64),
    nume: cut(120),
    latimeMm: dimMm,
    latime2Mm: dimMm,
    inaltimeMm: dimMm,
    adancimeMm: dimMm,
    cantitate: int(100),
    polite: int(50),
    usi: int(50),
    sertare: int(50),
    bara: z.boolean(),
    nisaMm: dimMm,
    inaltimeUsiMm: dimMm,
    maner: z.enum(AI_HANDLES),
    optiuni: aiOptionsSchema,
    materialCorp: aiMaterialSchema,
    materialFront: aiMaterialSchema,
    fronturi: z.array(z.object({ fel: z.enum(AI_FRONT_KINDS), index: int(49), material: aiMaterialSchema }).strict()).max(50),
    zone: z.array(aiZoneColumnSchema).max(10),
    piesa: aiPieceSchema,
    produs: cut(200),
    incredere: z.enum(AI_CONFIDENCE),
    observatii: cut(500),
  })
  .strict();
export type AiCabinet = z.infer<typeof aiCabinetSchema>;

const aiWallSchema = z
  .object({
    eticheta: cut(60),
    lungimeMm: dimMm,
    /** indicele peretelui de care se leaga la capatul din dreapta (colt); -1 = liber */
    legatDreapta: z.number().int().min(-1).max(AI_MAX_WALLS - 1),
    corpuri: z.array(aiCabinetSchema).max(AI_MAX_CABINETS_PER_WALL),
  })
  .strict();

export const aiRoomSchema = z
  .object({
    tip: z.enum(AI_ROOM_TYPES),
    nume: cut(120),
    materialCorp: aiMaterialSchema,
    frontJos: aiMaterialSchema,
    frontSus: aiMaterialSchema,
    frontColoane: aiMaterialSchema,
    blat: aiMaterialSchema,
    pereti: z.array(aiWallSchema).max(AI_MAX_WALLS),
  })
  .strict();
export type AiRoom = z.infer<typeof aiRoomSchema>;

/** marimea maxima a raspunsului (JSON): cu semnatura si cheile, „Adauga” ramane sub limita de 1 MB a corpului cererii */
export const AI_RESPONSE_MAX_CHARS = 700_000;
export const aiSketchResponseSchema = z
  .object({
    descriereGenerala: cut(2_000),
    camere: z.array(aiRoomSchema).max(AI_MAX_ROOMS),
    extra: upTo(z.object({ nume: cut(200), cantitate: z.number().finite().min(0).max(10_000), um: cut(20) }).strict(), 60),
    ipoteze: upTo(cut(500), 40),
    intrebariClient: upTo(cut(500), 40),
  })
  .strict()
  .superRefine((r, ctx) => {
    const n = r.camere.reduce((s, c) => s + c.pereti.reduce((a, p) => a + p.corpuri.length, 0), 0);
    if (n > AI_MAX_CABINETS) ctx.addIssue({ code: 'custom', path: ['camere'], message: `max ${AI_MAX_CABINETS} cabinets` });
    // raspunsul se trimite inapoi la „Adauga” (semnat): trebuie sa incapa in corpul unei cereri (1 MB pe server)
    if (JSON.stringify(r).length > AI_RESPONSE_MAX_CHARS) ctx.addIssue({ code: 'custom', path: [], message: 'response too large' });
  });
export type AiSketchResponse = z.infer<typeof aiSketchResponseSchema>;

// ---------------------------------------------------------------------------------------------------------------------
// Schema JSON pentru output_config.format (subsetul structured outputs)
// ---------------------------------------------------------------------------------------------------------------------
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
const jBool = (description: string): Js => ({ type: 'boolean', description });

function jMaterial(what: string): Js {
  return jObj(
    {
      categorie: jStr(`categoria materialului pentru ${what}; "" = nu se stie (ramane implicitul firmei)`, AI_MATERIAL_CATEGORIES),
      materialId: jStr('id-ul EXACT al unui articol din lista firmei (perechile id | nume din instructiuni), doar daca schita sau mentiunea il numesc; altfel ""'),
      decor: jStr('decorul sau culoarea scrise (ex. stejar, alb mat), daca nu sunt in lista firmei; altfel ""'),
      sursa: jStr('de unde stii: MENTIUNE (scris de firma), SCHITA, CERERE (raspunsul clientului), PRESUPUNERE; "" daca categoria e ""', AI_MATERIAL_SOURCES),
    },
    `materialul pentru ${what}`,
  );
}

/** Schema raspunsului pentru Claude. `typeIds` = tipurile de corp pe care le stie motorul (fara cele ascunse). */
export function aiResponseJsonSchema(typeIds: readonly string[]): Js {
  const cell = jObj({
    fel: jStr('OPEN (deschis), DOOR (usa), DRAWERS (sertare), FLAP (clapeta)', QUOTING_ZONE_TYPES),
    umplere: jStr('ce e in compartiment: SHELVES (polite), HANGING (bara de haine), SHOE_RACK (pantofar); "" = nimic', AI_ZONE_FILLS),
    numar: jInt('cate polite / sertare / bare (0 daca nu e cazul)'),
    inaltimeMm: jInt('inaltimea compartimentului; 0 = impartit egal'),
    foi: jInt('la DOOR: 1 sau 2 foi; altfel 0'),
    material: jMaterial('frontul acestui compartiment (doar daca difera de al corpului)'),
  });
  const cabinet = jObj({
    tip: jStr('id-ul tipului de corp (EXACT din lista)', typeIds),
    nume: jStr('denumire scurta, ex: Corp baza chiuveta 800'),
    latimeMm: jInt('latimea corpului'),
    latime2Mm: jInt('a doua latime, doar la corpurile de colt; altfel 0'),
    inaltimeMm: jInt('inaltimea carcasei, fara blat si fara soclu'),
    adancimeMm: jInt('adancimea corpului'),
    cantitate: jInt('cate corpuri identice'),
    polite: jInt('polite reglabile (la corpurile fara zone)'),
    usi: jInt('usi (la corpurile fara zone)'),
    sertare: jInt('sertare (la corpurile fara zone)'),
    bara: jBool('bara de haine (la corpurile fara zone)'),
    nisaMm: jInt('inaltimea nisei pentru electrocasnic (cuptor ~600, frigider ~1780); 0 daca nu e'),
    inaltimeUsiMm: jInt('inaltimea zonei cu usi daca doar o parte are usi; 0 = tot corpul'),
    maner: jStr('manerul: MANER, GOLA (profil), FARA_MANER (push); "" = nu se stie', AI_HANDLES),
    optiuni: jObj({
      deschidere: jStr('balamale | push | glisante | fara (fara front)', AI_OPENINGS),
      tipSertar: jStr('bile | tandembox', AI_DRAWER_KINDS),
      soclu: jStr('picioare | plinta | fara (suspendat)', AI_SOCLES),
      subBlat: jBool('corpul sta sub blat de bucatarie'),
      contrablat: jBool('contrablat pe perete'),
      decupaje: jInt('decupaje in blat / fund (chiuveta, plita, sifon)'),
      led: jBool('kit LED'),
      sticla: jBool('fronturi din sticla'),
      spateVazut: jBool('spatele se vede'),
      usiStivuite: jBool('usi suprapuse pe verticala (coloane)'),
      lateralaVazutaSt: jBool('latura stanga se vede (panou de capat)'),
      lateralaVazutaDr: jBool('latura dreapta se vede (panou de capat)'),
      flacon: jBool('corp tip jolly / flacon (sticle) cu glisiere'),
      politaRotativa: jBool('polita rotativa (carusel) in corpul de colt'),
      imbinare: jStr('imbinarea: demontabil | confirmat; "" = a firmei', AI_JOINERY),
      umplereSt: jInt('panou de umplere la stanga, mm; 0 daca nu e'),
      umplereDr: jInt('panou de umplere la dreapta, mm; 0 daca nu e'),
    }),
    materialCorp: jMaterial('carcasa acestui corp, DOAR daca difera de a camerei'),
    materialFront: jMaterial('toate fronturile acestui corp, DOAR daca difera de zona lui din camera'),
    fronturi: jArr(
      jObj({
        fel: jStr('DOOR, DOOR_UPPER (usa de sus la coloane), DOOR_LOWER (usa de jos la coloane), DRAWER_FRONT', AI_FRONT_KINDS),
        index: jInt('al catelea front de acest fel (0 = primul, de sus / din stanga)'),
        material: jMaterial('acest front'),
      }),
      'suprascrieri pe un singur front (ex. o usa de sticla); [] daca nu e cazul',
    ),
    zone: jArr(
      jObj({ latimeMm: jInt('latimea coloanei; 0 = egal'), compartimente: jArr(cell, 'de sus in jos') }),
      'coloanele corpului (OR-Z), de la stanga la dreapta, DOAR la dulapuri / biblioteci / comode cu coloane diferite; [] altfel',
    ),
    piesa: jObj({
      depozitare: jStr('pat: NONE | LIFT_UP | DRAWERS; altfel ""', ['', ...FURNITURE_BED_STORAGES]),
      baza: jStr('pat: LAMELE | SOMIERA; altfel ""', ['', ...FURNITURE_BED_BASES]),
      forma: jStr('masa: RECTANGULAR | ROUND | EXTENDABLE; altfel ""', ['', ...FURNITURE_TABLE_SHAPES]),
      stil: jStr('banca: SIMPLE | WITH_STORAGE | WITH_SHOE_SPACE; altfel ""', ['', ...FURNITURE_BENCH_STYLES]),
      tablie: jBool('pat cu tablie'),
      tapitat: jBool('pat / banca tapitat(a)'),
      rama: jBool('masa / taburet / oglinda cu rama'),
      picioare: jInt('numarul de picioare (masa, taburet); 0 = implicit'),
    }),
    produs: jStr('la produsele cumparate (canapea, fotoliu, lavoar): ce produs; altfel ""'),
    incredere: jStr('mare = cota scrisa; medie = dedusa din proportii; mica = presupusa', AI_CONFIDENCE),
    observatii: jStr('ce trebuie stiut la productie; "" daca nimic'),
  });
  return jObj({
    descriereGenerala: jStr('descrierea pe scurt a mobilierului'),
    camere: jArr(
      jObj({
        tip: jStr('tipul camerei', AI_ROOM_TYPES),
        nume: jStr('numele camerei, ex: Bucatarie'),
        materialCorp: jMaterial('carcasele din camera'),
        frontJos: jMaterial('fronturile corpurilor de jos'),
        frontSus: jMaterial('fronturile corpurilor de sus (suspendate)'),
        frontColoane: jMaterial('fronturile coloanelor si dulapurilor inalte'),
        blat: jMaterial('blatul'),
        pereti: jArr(
          jObj({
            eticheta: jStr('numele peretelui din schita, ex: perete stanga'),
            lungimeMm: jInt('lungimea peretelui daca se poate citi; 0 altfel'),
            legatDreapta: jInt('indicele peretelui care continua din coltul din dreapta; -1 daca nu e legat'),
            corpuri: jArr(cabinet, 'corpurile de pe perete, de la stanga la dreapta'),
          }),
          'peretii, in ordinea din schita',
        ),
      }),
    ),
    extra: jArr(jObj({ nume: jStr('element care nu e corp (chiuveta, plita, hota, baterie, electrocasnic)'), cantitate: { type: 'number', description: 'cantitatea' }, um: jStr('buc, ml, m2') })),
    ipoteze: jArr(jStr('presupunere facuta unde schita nu e clara')),
    intrebariClient: jArr(jStr('intrebare de clarificat cu clientul')),
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Mentiunile firmei, citite determinist: „fronturi PAL sus, MDF jos”, „corp alb PAL”, „coloanele MDF vopsit”
// ---------------------------------------------------------------------------------------------------------------------
export type AiZoneHints = Partial<Record<AiZoneKey, AiMaterialCategory>>;
export const aiZoneHintsSchema = z
  .object({
    carcass: z.enum(AI_MATERIAL_CATEGORIES).optional(),
    frontLower: z.enum(AI_MATERIAL_CATEGORIES).optional(),
    frontUpper: z.enum(AI_MATERIAL_CATEGORIES).optional(),
    frontTall: z.enum(AI_MATERIAL_CATEGORIES).optional(),
    worktop: z.enum(AI_MATERIAL_CATEGORIES).optional(),
  })
  .strict();

const strip = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
// categoria dintr-un fragment (cel mai lung potrivit primul)
const CATEGORY_PATTERNS: [RegExp, AiMaterialCategory][] = [
  [/\bmdf\s*(-|\s)?\s*vopsit\b/, 'MDF_VOPSIT'],
  [/\bmdf\s*(-|\s)?\s*infoliat\b/, 'MDF_INFOLIAT'],
  [/\bmdf\s*(-|\s)?\s*(furniruit|furnir)\b/, 'MDF_FURNIR'],
  [/\bmdf\b/, 'MDF'],
  [/\bpal\b/, 'PAL'],
  [/\blemn\s+masiv\b|\bmasiv\b/, 'LEMN_MASIV'],
  [/\bsticla\b/, 'STICLA'],
];
// zona dintr-un fragment; „corp” singur = carcasa, dar „corpurile de jos” = fronturile de jos
const ZONE_PATTERNS: [RegExp, AiZoneKey[]][] = [
  [/\b(sus|superioare|suspendate|suspendat|de sus|partea de sus|upper)\b/, ['frontUpper']],
  [/\b(jos|inferioare|de jos|baza|bazele|partea de jos|lower)\b/, ['frontLower']],
  [/\b(coloane|coloana|coloanele|inalte|dulapuri inalte|tall)\b/, ['frontTall']],
  [/\b(blat|blatul)\b/, ['worktop']],
  [/\b(carcasa|carcase|carcasele|corp|corpul|corpuri|corpurile|interior)\b/, ['carcass']],
];
const FRONT_WORD = /\b(front|fronturi|fronturile|frontul|usi|usile|fete|fata)\b/;

type Hit<T> = { start: number; end: number; val: T };
// toate potrivirile, fara suprapuneri (cea mai lunga castiga), in ordinea din text
function hits<T>(text: string, patterns: [RegExp, T][]): Hit<T>[] {
  const all: Hit<T>[] = [];
  for (const [re, val] of patterns) {
    const g = new RegExp(re.source, 'g');
    for (const m of text.matchAll(g)) all.push({ start: m.index ?? 0, end: (m.index ?? 0) + m[0].length, val });
  }
  all.sort((x, y) => y.end - y.start - (x.end - x.start));
  const kept: Hit<T>[] = [];
  for (const h of all) if (!kept.some((k) => h.start < k.end && k.start < h.end)) kept.push(h);
  return kept.sort((x, y) => x.start - y.start);
}
// „fara MDF”, „nu vreau MDF”, „nici MDF”, „in afara de MDF” = nu e o cerere pentru materialul acela
const NEGATED_BEFORE = /\b(fara|nu|nici|in afara de)\s+(\S+\s+){0,2}$/;
const ALL_FRONTS: AiZoneKey[] = ['frontLower', 'frontUpper', 'frontTall'];

/**
 * Ce spun mentiunile firmei despre materiale, pe zone. Un fragment fara zona dar cu „fronturi” → toate zonele de front.
 * Un fragment cu mai multe materiale („PAL sus MDF jos”) le leaga de zone in ordinea din text, doar cand numarul lor e
 * egal; altfel nu da nicio indicatie (modelul decide). Materialele negate („fara MDF”) nu dau indicatii.
 */
export function readMaterialNote(note: string): AiZoneHints {
  const out: AiZoneHints = {};
  const text = strip(note);
  // fragmentele: propozitii, enumerari („PAL sus si MDF jos”, „PAL sus, MDF jos”, „PAL sus / MDF jos”, „(jos MDF)”)
  // si „corp PAL cu fronturi MDF”
  const parts = text.split(/[.;,\n/()]|\s-\s|\bsi\b|\biar\b|\bdar\b|\bcu\b(?=\s+(?:pal|mdf|sticla|lemn|front|fronturi|fronturile|frontul|usi|usile|blat|blatul))/);
  for (const raw of parts) {
    const part = raw.trim();
    if (!part) continue;
    const cats = hits(part, CATEGORY_PATTERNS).filter((h) => !NEGATED_BEFORE.test(part.slice(0, h.start)));
    if (!cats.length) continue;
    const zoneHits = hits(part, ZONE_PATTERNS);
    const hasFront = FRONT_WORD.test(part);
    if (cats.length === 1) {
      let zones: AiZoneKey[] = [];
      for (const h of zoneHits) zones.push(...h.val);
      // „corpurile de jos” / „corpuri suspendate” = fronturile acelei zone, nu carcasa
      if (zones.includes('carcass') && zones.length > 1) zones = zones.filter((z) => z !== 'carcass');
      if (!zones.length && hasFront) zones = ALL_FRONTS;
      for (const z of [...new Set(zones)]) out[z] = cats[0].val;
      continue;
    }
    // mai multe materiale: fiecare cu zona lui, in ordine; „fronturi” conteaza ca zona doar fara o zona de front anume
    const slots: AiZoneKey[][] = zoneHits.map((h) => h.val);
    if (hasFront && !zoneHits.some((h) => h.val[0] !== 'carcass')) {
      const f = FRONT_WORD.exec(part);
      const at = f?.index ?? 0;
      const i = zoneHits.filter((h) => h.start < at).length;
      slots.splice(i, 0, ALL_FRONTS);
    }
    if (slots.length !== cats.length) continue;
    cats.forEach((c, i) => { for (const z of slots[i]) out[z] = c.val; });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Rutele: intrarile (zod) si raspunsurile (DTO)
// ---------------------------------------------------------------------------------------------------------------------
export const quotingSketchReadInputSchema = z
  .object({
    projectId: z.string().uuid(),
    attachmentIds: z.array(z.string().uuid()).min(1).max(QUOTING_AI_MAX_IMAGES),
    note: z.string().max(QUOTING_AI_NOTE_MAX).default(''),
  })
  .strict();
export type QuotingSketchReadInput = z.infer<typeof quotingSketchReadInputSchema>;

export const quotingRequestProposalInputSchema = z
  .object({
    claimSlotId: z.string().uuid(),
    /** camerele cererii pentru care se cere propunerea (cele fara piese 3D: bucatarii, camere din formular) */
    roomIds: z.array(z.string().min(1).max(64)).min(1).max(AI_MAX_ROOMS),
    note: z.string().max(QUOTING_AI_NOTE_MAX).default(''),
  })
  .strict();
export type QuotingRequestProposalInput = z.infer<typeof quotingRequestProposalInputSchema>;

export const aiSourceKey = (readId: string, room: number, wall: number, cabinet: number): string =>
  `ai:${readId.replace(/-/g, '').slice(0, 12)}:${room}-${wall}-${cabinet}`;

export const quotingAiImportInputSchema = z
  .object({
    readId: z.string().uuid(),
    token: z.string().regex(/^[0-9a-f]{64}$/),
    issuedAt: z.number().int().positive(),
    response: aiSketchResponseSchema,
    hints: aiZoneHintsSchema,
    keys: z.array(z.string().regex(AI_SOURCE_KEY_RE)).min(1).max(AI_MAX_CABINETS),
    /** schita citita in proiect: corpurile intra in proiectul ei */
    projectId: z.string().uuid().optional(),
    /** propunerea din cerere intra in proiectul preluarii (creat la primul import) */
    claimSlotId: z.string().uuid().optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (!!v.projectId === !!v.claimSlotId) ctx.addIssue({ code: 'custom', path: ['projectId'], message: 'exactly one of projectId / claimSlotId' });
    if (new Set(v.keys).size !== v.keys.length) ctx.addIssue({ code: 'custom', path: ['keys'], message: 'duplicate keys' });
  });
export type QuotingAiImportInput = z.infer<typeof quotingAiImportInputSchema>;

export interface AiMaterialPickDto {
  /** id-ul articolului din catalogul firmei; null = implicitul firmei (sau de ales) */
  id: string | null;
  name: string | null;
  category: AiMaterialCategory;
  /** categoria a venit din mentiunea firmei (citita determinist) */
  fromNote: boolean;
  /** CHOOSE = categoria nu are articol in catalogul firmei */
  flag: 'decor' | 'front' | null;
}

export interface AiProposalCabinetDto {
  key: string;
  wall: number;
  order: number;
  tip: string;
  nume: string;
  latime: number;
  inaltime: number;
  adancime: number;
  cantitate: number;
  usi: number;
  sertare: number;
  polite: number;
  zonesSummary: { columns: number; cells: number } | null;
  /** zona fronturilor corpului in camera (ca in motor) */
  frontZone: 'frontLower' | 'frontUpper' | 'frontTall';
  carcass: AiMaterialPickDto | null;
  front: AiMaterialPickDto | null;
  frontOverrides: number;
  semne: ImportFlagCode[];
  incredere: (typeof AI_CONFIDENCE)[number];
  observatii: string;
  /** pretul de vanzare propus (fara montaj, transport, discount); null = de completat / nu se poate calcula */
  sale: number | null;
}

export interface AiProposalRoomDto {
  index: number;
  tip: string;
  nume: string;
  materials: Record<AiZoneKey, AiMaterialPickDto | null>;
  walls: { index: number; label: string; lengthMm: number; linkedRight: number }[];
  cabinets: AiProposalCabinetDto[];
}

export interface QuotingAiProposalDto {
  readId: string;
  issuedAt: number;
  token: string;
  model: string;
  /** raspunsul validat (se trimite inapoi la „Adauga”, semnat; serverul nu il pastreaza) */
  response: AiSketchResponse;
  hints: AiZoneHints;
  rooms: AiProposalRoomDto[];
  description: string;
  extra: { nume: string; cantitate: number; um: string }[];
  assumptions: string[];
  clientQuestions: string[];
  totalSale: number;
  usage: QuotingAiUsageDto;
  /** pentru propunerea din cerere: s-au trimis si pozele clientului (D-OR-13) */
  clientPhotosSent: boolean;
}

export interface QuotingAiUsageDto {
  enabled: boolean;
  limit: number;
  used: number;
  periodStart: string;
  /** cheia platformei e pusa pe server (altfel butonul e inactiv, fara consum) */
  configured: boolean;
  /** D-OR-13: pozele clientului pot pleca la AI (comutatorul din Admin) */
  clientPhotosEnabled: boolean;
  /** D-OR-41: mesajele cumparate, folosite dupa limita lunii */
  pack: AiPackUsageDto;
}

export interface QuotingSketchDto {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  status: string;
  url: string | null;
  createdAt: string;
}
