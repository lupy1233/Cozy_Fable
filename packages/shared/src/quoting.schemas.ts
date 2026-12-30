// Ofertare Rapida v3, Sprint OR-3 — schemele de la granita API-ului (docs/19 §3, §5, §9.11).
// Aici si nu in @marketplace/pricing: pachetul motorului nu are dependente (zod e in shared).
// Tipurile tinta sunt cele din pricing (RuleSections, RecipeLine); campurile necunoscute se resping.
import { z } from 'zod';
import { importSourceSchema } from './quoting-import';
import { STUDIO_MAX_OPENINGS_PER_SCENE, STUDIO_OPENING_KINDS } from './studio.schemas';

const frac = (max = 10) => z.number().finite().min(0).max(max);
const mm = z.number().finite().min(0).max(20_000);
const lei = z.number().finite().min(0).max(10_000_000);
const recordNum = (max = 100_000) => z.record(z.string().min(1).max(64), z.number().finite().min(0).max(max));
const shortText = (max = 200) => z.string().trim().max(max);

export const QUOTING_CURRENCIES = ['RON', 'EUR'] as const;
/* OR-P (D-OR-32): PRODUCT = produsele cumparate si revandute de firma (canapea, fotoliu, lavoar...), pret pe bucata */
export const CATALOG_ITEM_GROUPS = ['SHEET', 'MDF_FINISHED', 'GLASS', 'EDGE_BAND', 'WORKTOP', 'HARDWARE', 'CONSUMABLE', 'SERVICE', 'PRODUCT'] as const;
export const CATALOG_ITEM_UNITS = ['SHEET', 'M2', 'ML', 'PIECE', 'SET', 'BAR'] as const;
export const CATALOG_PRICE_STATUSES = ['LIST', 'ESTIMATED', 'CONFIRMED'] as const;
export const CATALOG_PRICE_SOURCES = ['MANUAL', 'FILE_IMPORT', 'AGENT'] as const;
export const QUOTING_PROJECT_STATUSES = ['DRAFT', 'SENT', 'ARCHIVED'] as const;
export const LABOUR_B_CATEGORY_KEYS = ['CARCASS_PAL', 'FRONT_PAL', 'FRONT_MDF', 'GLASS', 'WORKTOP', 'EDGE_BAND', 'HARDWARE'] as const;
export type CatalogItemGroupCode = (typeof CATALOG_ITEM_GROUPS)[number];

/* D-OR-10: avertizarea de pret vechi (zile) */
export const STALE_PRICE_DAYS_DEFAULT = 90;
/* limitele de marime (aparare de payload-uri mari; ca la studio) */
export const QUOTING_DRAFT_MAX_BYTES = 1_000_000;
export const QUOTING_TEMPLATES_MAX = 100;
/* company-recipe-count-unbounded-per-cabinet (OR-3 runda 4): fiecare cod de reteta al firmei adauga liniile lui la fiecare
   corp calculat; cel mult atatea coduri pe firma, numarate pe ambele seturi (runda 5: un proiect v2 incarca v1 + v2;
   platforma are 16 coduri in v1 si 26 in v2), ca la sabloane */
export const QUOTING_RECIPES_MAX = 100;
/* liniile unui cod de reteta (recipeInputSchema); MAX_RECIPE_LINES din @marketplace/pricing le acopera pe toate */
export const QUOTING_RECIPE_LINES_MAX = 50;
export const CATALOG_IMPORT_MAX_ROWS = 5_000;

/* ------------------------------ regulile firmei pe sectiuni (§3.7, §9.11) ------------------------------ */
const installConfigSchema = z
  .object({
    method: z.enum(['PERCENT', 'PER_CABINET', 'PER_ML', 'HOURS']),
    percent: frac(1).optional(),
    perCabinet: lei.optional(),
    perMl: lei.optional(),
    people: z.number().int().min(1).max(50).optional(),
    hours: z.number().finite().min(0).max(10_000).optional(),
  })
  .strict();

export const simpleRulesSchema = z
  .object({
    markup: z.object({ base: frac(), materials: frac(), hardware: frac(), labour: frac() }).strict().optional(),
    labourRateValue: z.number().finite().min(0).max(100_000).nullable().optional(),
    labourRateCurrency: z.enum(QUOTING_CURRENCIES).optional(),
    roundingStep: z.number().finite().min(0).max(1_000).optional(),
    vatRate: frac(1).optional(),
    installPercentDefault: frac(1).optional(),
    /* OR-4 2c: discountul propus unui proiect nou (pagina „Preturi si procente”). Motorul nu-l citeste: se scrie in
       ajustarile ciornei la crearea proiectului, ca montajul si transportul implicite. procent: 0..100; valoare: lei */
    defaultDiscount: z
      .discriminatedUnion('tip', [
        z.object({ tip: z.literal('procent'), value: z.number().finite().min(0).max(100) }).strict(),
        z.object({ tip: z.literal('valoare'), value: lei }).strict(),
      ])
      .nullable()
      .optional(),
  })
  .strict();

export const advancedRulesSchema = z
  .object({
    sheetThicknessMm: mm.optional(),
    frontGapMm: mm.optional(),
    stackedGapMm: mm.optional(),
    hingesByHeight: z
      .array(z.object({ maxHeightMm: mm.nullable(), hinges: z.number().int().min(0).max(20) }).strict())
      .min(1)
      .max(20)
      .optional(),
    drawerBoxHeightMm: mm.optional(),
    drawerDepthClearanceMm: mm.optional(),
    ballSlideLengths: z.array(mm).max(50).optional(),
    boxSystemLengths: z.array(mm).max(50).optional(),
    corniceBandMm: mm.optional(),
    slidingMedianReductionMm: mm.optional(),
    compartmentMaxMm: mm.optional(),
    worktopRails: z.boolean().optional(),
    worktopWholeSheet: z.boolean().optional(),
    plinthHeightKitchenMm: mm.nullable().optional(),
    plinthHeightMm: mm.optional(),
    plinthOtherRooms: shortText(40).optional(),
    joinery: z.enum(['confirmat', 'demontabil']).optional(),
    // aceleasi limite ca adaptorul setarilor vechi (sub 60 mm sertarul n-are inaltime)
    drawerHeightUnderDoorsMm: mm.min(60).optional(),
    endPanelExtraMm: mm.optional(),
    fillerMaxMm: mm.optional(),
    wasteSheet: frac(5).optional(),
    wasteEdge: frac(5).optional(),
    glassPriceSet: lei.optional(),
    glassPriceFallback: lei.optional(),
    stalePriceDays: z.number().int().min(1).max(3_650).optional(),
    baseHours: recordNum(1_000).optional(),
    baseHoursFallback: z.number().finite().min(0).max(1_000).optional(),
    hourIncrements: recordNum(1_000).optional(),
    sheetPricing: z.enum(['procent', 'placiIntregi']).optional(),
    targetRatioPal: frac().optional(),
    targetRatioMdf: frac().optional(),
    // 0 ore pe zi → zile de lucru infinite (limita adaptorului vechi: minim 1)
    workshopHoursPerDay: z.number().finite().min(1).max(24 * 50).optional(),
    minWorkDays: z.number().int().min(0).max(365).optional(),
    supplyDays: z.number().int().min(0).max(365).optional(),
    holidays: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).max(400).nullable().optional(),
    defaultSheetLengthMm: mm.optional(),
    nestingMarginMm: mm.optional(),
    kerfMm: mm.optional(),
    minOffcutMm: mm.optional(),
  })
  .strict();

export const labourRulesSchema = z
  .object({
    labourMode: z.enum(['corp', 'operatii']).optional(),
    opMinutes: recordNum(10_000).optional(),
    activityRates: recordNum(100_000).nullable().optional(),
    purchasedServices: z.array(z.enum(['CUTTING', 'EDGE_BANDING'])).max(2).optional(),
    labourB: z
      .object({
        percent: z.object(Object.fromEntries(LABOUR_B_CATEGORY_KEYS.map((k) => [k, frac(20)])) as Record<(typeof LABOUR_B_CATEGORY_KEYS)[number], ReturnType<typeof frac>>).strict(),
        excludeWaste: z.boolean(),
        minPerPiece: lei,
        minPerCabinet: lei,
      })
      .strict()
      .optional(),
    labourPricedBy: z.enum(['A', 'B']).optional(),
    team: z
      .object({ people: z.number().int().min(1).max(100), hoursPerDay: z.number().finite().min(0).max(24), efficiency: frac(2) })
      .strict()
      .nullable()
      .optional(),
  })
  .strict();

export const installationTransportRulesSchema = z
  .object({
    install: installConfigSchema.nullable().optional(),
    transport: lei.optional(),
    transportPerKm: lei.optional(),
  })
  .strict();

export const documentRulesSchema = z
  .object({
    numberPrefix: z.string().trim().min(1).max(12).regex(/^[A-Za-z0-9_-]+$/).optional(),
    validityDays: z.number().int().min(1).max(365).nullable().optional(),
    advancePercent: frac(1).nullable().optional(),
    terms: z.string().max(5_000).nullable().optional(),
    header: z
      .object({
        slogan: shortText().nullable().optional(),
        phone: shortText(40).nullable().optional(),
        email: shortText(254).nullable().optional(),
        address: shortText(300).nullable().optional(),
      })
      .strict()
      .nullable()
      .optional(),
  })
  .strict();

/* Productie (docs/23): regulile de gaurire ale firmei si, din §11, felul in care isi face corpurile (`construction`), lista de
   debitare si masina ei. Toate campurile sunt optionale: cheia prezenta = raspunsul firmei, ce lipseste ia valoarea din
   @marketplace/pricing, deci {} = nimic raspuns. Limitele, optiunile si modelele codurilor sunt aceleasi cu cele de acolo
   (testul production-rules.spec.ts din backend le compara). */
const between = (min: number, max: number) => z.number().finite().min(min).max(max);
const topPlace = z.enum(['OVER_SIDES', 'BETWEEN_SIDES']);
const plinthBoard = z.enum(['FRONT', 'BODY', 'PVC']);
const bandPlace = z.enum(['NONE', 'FRONT', 'FRONT_ENDS', 'ALL']);
const constructionRulesSchema = z
  .object({
    carcass: z
      .object({
        bottom: z.enum(['UNDER_SIDES', 'BETWEEN_SIDES']),
        seenSide: z.enum(['COVERS_BOTTOM', 'ON_BOTTOM']),
        liftTop: topPlace,
        lowTop: topPlace,
        railWidthMm: between(60, 200),
        backShortMm: between(0, 20),
        middleFromMm: between(500, 3_000),
        sinkBack: z.boolean(),
        ovenBack: z.boolean(),
      })
      .partial()
      .strict(),
    shelves: z
      .object({
        frontMm: between(0, 100),
        rearMm: between(0, 50),
        sideMm: between(0, 6),
        maxSpanMm: between(300, 1_500),
        maxSpanKitchenMm: between(300, 1_500),
        maxSpanBooksMm: between(300, 1_500),
        fixedColumn: z.number().int().min(2).max(6),
        fixedTall: z.number().int().min(0).max(4),
      })
      .partial()
      .strict(),
    fronts: z.object({ gapMm: between(1, 10), oneDoorUpToMm: between(300, 1_200), maxDoorWidthMm: between(300, 1_300), maxDoorHeightMm: between(1_000, 2_800) }).partial().strict(),
    hinges: z
      .object({ byHeight: z.array(z.object({ maxHeightMm: between(200, 3_000).nullable(), hinges: z.number().int().min(1).max(10) }).strict()).min(1).max(8) })
      .partial()
      .strict(),
    joints: z.object({ screw: z.enum(['EURO', 'CAM']), endMm: between(20, 150), maxStepMm: between(100, 1_200), railEndMm: between(10, 60) }).partial().strict(),
    drawers: z
      .object({
        box: z.enum(['HIDDEN', 'BALL', 'METAL']),
        sideHeightsMm: z.array(between(40, 500)).min(1).max(8),
        lengthsMm: z.array(between(200, 800)).min(1).max(12),
        clearanceMm: between(0, 100),
        playMm: between(5, 60),
        rowMm: between(15, 120),
        belowRowMm: between(0, 60),
        bottomLiftMm: between(0, 30),
        topFreeMm: between(0, 50),
        maxWidthMm: between(400, 1_600),
      })
      .partial()
      .strict(),
    legs: z.object({ kitchenMm: between(30, 250), otherMm: between(30, 250), fourUpToMm: between(400, 2_000) }).partial().strict(),
    plinth: z
      .object({
        kitchen: plinthBoard,
        other: plinthBoard,
        shortMm: between(0, 20),
        setbackKitchenMm: between(0, 150),
        setbackOtherMm: between(0, 150),
        returns: z.boolean(),
        maxWoodMm: between(1_000, 5_600),
        maxPlainMm: between(1_000, 5_600),
      })
      .partial()
      .strict(),
    panels: z.object({ seenSide: z.enum(['PANEL', 'SIDE']), overFrontMm: between(0, 50), toFloor: z.boolean(), fillerExtraMm: between(0, 100) }).partial().strict(),
    bands: z
      .object({
        thinMm: between(0.3, 1.5),
        thickMm: between(0.8, 3),
        premillMm: between(0, 3),
        side: bandPlace,
        bottom: bandPlace,
        topOver: bandPlace,
        top: bandPlace,
        rail: bandPlace,
        shelf: bandPlace,
        divider: bandPlace,
        plinth: bandPlace,
        panel: bandPlace,
        filler: bandPlace,
        drawerBox: bandPlace,
      })
      .partial()
      .strict(),
    sizes: z
      .object({
        baseH: between(500, 1_000),
        baseD: between(300, 900),
        wallH: between(250, 1_400),
        wallD: between(150, 700),
        tallD: between(300, 900),
        wardrobeD: between(300, 900),
        slidingD: between(400, 900),
        dressingD: between(250, 900),
        bathD: between(200, 700),
        shelvesD: between(150, 600),
      })
      .partial()
      .strict(),
  })
  .partial()
  .strict();

/* codurile ajung in fisiere citite de alte programe: litere mari, cifre si cateva semne, fara diacritice; in codul unei piese, si cate
   un spatiu intre cuvinte */
const partCode = z.string().regex(/^(?=.{1,24}$)[A-Z][A-Z0-9_]*(?: [A-Z0-9_]+)*$/);
const bandCode = z.string().regex(/^[A-Z0-9][A-Z0-9_./-]{0,23}$/);
const PART_CODE_KEYS = [
  'SIDE_LEFT', 'SIDE_RIGHT', 'BOTTOM', 'RAIL_FRONT', 'RAIL_BACK', 'TOP_BETWEEN', 'TOP_OVER', 'SHELF_LOOSE', 'SHELF_FIXED', 'DIVIDER',
  'DOOR_LEFT', 'DOOR_RIGHT', 'DOOR_LIFT', 'DOOR_SLIDING', 'FRONT_DRAWER', 'FRONT_APPLIANCE', 'BOX_SIDE_LEFT', 'BOX_SIDE_RIGHT', 'BOX_FRONT', 'BOX_BACK', 'BOX_BOTTOM',
  'PLINTH', 'PANEL_LEFT', 'PANEL_RIGHT', 'FILLER_LEFT', 'FILLER_RIGHT', 'BACK_THIN', 'BACK_BOARD', 'OTHER',
] as const;
const listRulesSchema = z
  .object({
    format: z.enum(['SHEET14', 'STANDARD']),
    codes: z.object(Object.fromEntries(PART_CODE_KEYS.map((k) => [k, partCode])) as Record<(typeof PART_CODE_KEYS)[number], typeof partCode>).partial().strict(),
    bandThin: bandCode,
    bandThick: bandCode,
    bandDouble: bandCode,
    backTexture: bandCode,
    programName: z.enum(['CODE', 'PART']),
    extraSheetsPct: between(0, 100),
    extraBandPct: between(0, 100),
  })
  .partial()
  .strict();
const drillList = z.array(between(1, 60)).min(1).max(24);
const machineRulesSchema = z
  .object({
    dialect: z.enum(['STANDARD', 'WEEKE']),
    onePass: z.boolean(),
    insideDown: z.boolean(),
    throughMm: between(0, 10),
    edgeDepthMm: between(10, 80),
    drills: drillList,
    edgeDrills: drillList,
    minLengthMm: between(0, 500),
    minWidthMm: between(0, 500),
    maxLengthMm: between(500, 6_000),
    maxWidthMm: between(300, 3_000),
    maxThicknessMm: between(10, 100),
    cutLengthMm: between(0, 500),
    cutWidthMm: between(0, 500),
    bandLengthMm: between(0, 500),
    bandWidthMm: between(0, 500),
  })
  .partial()
  .strict();

/* intrebarile sarite cu „Nu stiu acum”: id-uri, nu lista celor de azi — o intrebare scoasa mai tarziu nu are voie sa blocheze salvarea */
export const QUOTING_LATER_QUESTIONS_MAX = 120;
const laterQuestionsSchema = z.array(z.string().regex(/^[a-z][A-Za-z0-9.-]{1,60}$/)).max(QUOTING_LATER_QUESTIONS_MAX);

export const productionRulesSchema = z
  .object({
    joinery: z
      .object({
        system: z.enum(['AUTO', 'ECCENTRIC', 'CONFIRMAT']),
        grid: z.enum(['SNAP32', 'SYMMETRIC', 'EVEN']),
        frontMm: between(15, 200),
        rearMm: between(10, 200),
        dowels: z.enum(['NONE', 'RAILS', 'ALL']),
        dowelDiameterMm: between(5, 12),
        dowelFaceDepthMm: between(5, 15),
        dowelEdgeDepthMm: between(10, 40),
        camDiameterMm: between(10, 26),
        camDistanceMm: between(15, 60),
        camDepthMm: between(9.5, 20).nullable(),
        camFace: z.enum(['HIDDEN', 'INSIDE']),
        boltEdgeDiameterMm: between(5, 10),
        boltFaceDiameterMm: between(3, 10),
        boltFaceDepthMm: between(6, 15),
        confirmatFaceDiameterMm: between(5, 10),
        confirmatEdgeDiameterMm: between(3, 8),
        confirmatEdgeDepthMm: between(33, 70),
        confirmatEndMm: between(20, 150),
        boxJoint: z.enum(['NONE', 'CONFIRMAT', 'DOWEL', 'MINIFIX']),
        seen: z.enum(['SAME', 'CUP25']),
        seenDepthMm: between(8, 16),
        seenOffsetMm: between(7.5, 10),
        seenScrewDepthMm: between(15, 60),
        fixedShelf: z.enum(['SAME', 'RAFIX20']),
        rafixDepthMm: between(10, 15),
        rafixDistanceMm: between(8, 9.6),
        boxCamDistanceMm: between(15, 60),
        boxCamDepthMm: between(9.5, 16),
      })
      .partial()
      .strict(),
    shelves: z
      .object({
        holes: z.enum(['AROUND', 'ROWS', 'EXACT', 'NONE']),
        extraPositions: z.number().int().min(0).max(10),
        diameterMm: between(3, 8),
        depthMm: between(6, 15),
        frontMm: between(20, 150),
        supportOffsetMm: between(0, 10),
        rearMm: between(20, 150),
      })
      .partial()
      .strict(),
    hinges: z
      .object({
        cupDiameterMm: between(26, 40),
        cupDepthMm: between(8, 16).nullable(),
        cupEdgeMm: between(3, 9),
        endMm: between(50, 250),
        screwPattern: z.enum(['NONE', 'P48_6', 'P45_95', 'P52_55']),
        screwDiameterMm: between(1.5, 10),
        screwDepthMm: between(5, 14),
        plate: z.enum(['EURO32', 'NONE']),
        plateSetbackMm: between(20, 70),
        plateDiameterMm: between(2, 10),
        plateDepthMm: between(6, 15),
      })
      .partial()
      .strict(),
    sliding: z.object({ heightDeductionMm: between(10, 200).nullable(), trackDepthMm: between(30, 150) }).partial().strict(),
    runners: z
      .object({
        ball: z.enum(['TEMPLATE', 'BALL_45', 'MATRIX_UM_A30', 'TANDEM_560H']),
        box: z.enum(['TEMPLATE', 'MATRIX_BOX_S35', 'MATRIX_BOX_P35', 'TANDEMBOX_30', 'LEGRABOX_40']),
        diameterMm: between(2, 8),
        depthMm: between(1, 15),
      })
      .partial()
      .strict(),
    handles: z
      .object({
        holes: z.enum(['NONE', 'BAR', 'KNOB']),
        spacingMm: between(16, 1_200),
        diameterMm: between(3, 8),
        doorEdgeMm: between(15, 200),
        doorEndMm: between(15, 600),
        drawer: z.enum(['CENTRE', 'TOP']),
        drawerTopMm: between(15, 200),
        tallCentreMm: between(700, 1_500),
      })
      .partial()
      .strict(),
    rails: z.object({ holes: z.enum(['NONE', 'PINS32']), diameterMm: between(3, 8), depthMm: between(6, 15) }).partial().strict(),
    legs: z
      .object({
        holes: z.enum(['NONE', 'AXILO_PRESS']),
        frontMm: between(41, 300),
        frontOtherMm: between(41, 300),
        rearMm: between(41, 300),
        sideMm: between(40, 300),
        depthMm: between(6, 13),
      })
      .partial()
      .strict(),
    files: z.object({ flipAxis: z.enum(['SHORT', 'LONG']), programSize: z.enum(['FINISHED', 'CUT']) }).partial().strict(),
    // lucrul de mana: doar cuvinte pe fise si la montaj, nimic in programele masinilor; null = „nu facem”, lipsa = fara raspuns
    hand: z
      .object({
        countersinkMm: between(8, 16).nullable(),
        backScrewStepMm: between(40, 300).nullable(),
        wallFixFromMm: between(500, 2_600).nullable(),
        worktopFromBelow: z.literal(true).nullable(),
      })
      .partial()
      .strict(),
    construction: constructionRulesSchema,
    lists: listRulesSchema,
    machine: machineRulesSchema,
    later: laterQuestionsSchema,
  })
  .partial()
  .strict();
export type ProductionRulesSectionInput = z.infer<typeof productionRulesSchema>;

/* Datele noastre au sub 10 niveluri. Mii de obiecte unul in altul, oricat de putini octeti ar avea, umplu stiva: la peste 1.700 pica
   scrierea ca text, iar o ciorna cu 1.400 s-ar salva si n-ar mai putea fi copiata niciodata pentru calculul pretului */
const MAX_JSON_LEVELS = 100;
const deeperThan = (levels: number, v: unknown): boolean => typeof v === 'object' && v !== null && (levels === 0 || Object.values(v).some((x) => deeperThan(levels - 1, x)));
/** are mai multe niveluri decat orice date ale noastre; serverul refuza asa ceva imediat dupa ce citeste cererea */
export const jsonTooDeep = (v: unknown): boolean => deeperThan(MAX_JSON_LEVELS, v);
/** octetii unei valori din cerere, scrisa ca JSON; Infinity = are prea multe niveluri. Se verifica inaintea oricarei parcurgeri */
export const jsonBytes = (v: unknown): number => (jsonTooDeep(v) ? Infinity : new TextEncoder().encode(JSON.stringify(v) ?? '').length);

/* marimea sectiunii se verifica inaintea campurilor: un corp urias nu se mai parcurge. O sectiune cu toate raspunsurile e mult sub limita */
export const QUOTING_PRODUCTION_RULES_MAX_BYTES = 64 * 1024;
const productionSectionSchema = z
  .unknown()
  .superRefine((v, ctx) => {
    if (jsonBytes(v) <= QUOTING_PRODUCTION_RULES_MAX_BYTES) return;
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: `The production rules exceed ${QUOTING_PRODUCTION_RULES_MAX_BYTES} bytes`, fatal: true });
  })
  .pipe(productionRulesSchema);

export const quotingRuleSectionsSchema = z
  .object({
    simple: simpleRulesSchema,
    advanced: advancedRulesSchema,
    labour: labourRulesSchema,
    installationTransport: installationTransportRulesSchema,
    document: documentRulesSchema,
    production: productionSectionSchema,
  })
  .strict();
export type QuotingRuleSectionsInput = z.infer<typeof quotingRuleSectionsSchema>;

/* PUT pe o singura sectiune (pagina „Preturi si procente” trimite doar `simple`) */
export const QUOTING_RULE_SECTION_KEYS = ['simple', 'advanced', 'labour', 'installationTransport', 'document', 'production'] as const;
export type QuotingRuleSectionKey = (typeof QUOTING_RULE_SECTION_KEYS)[number];

/* calea unei reguli din sectiunea `production`, cu grupa ei: „hand.countersinkMm”, „construction.fronts.gapMm” */
function isProductionRulePath(path: string): boolean {
  const keys = path.split('.');
  let at: z.ZodTypeAny = productionRulesSchema;
  for (const key of keys) {
    if (!(at instanceof z.ZodObject) || !Object.prototype.hasOwnProperty.call(at.shape, key)) return false;
    const next = (at.shape as Record<string, z.ZodTypeAny>)[key];
    at = next instanceof z.ZodOptional ? (next.unwrap() as z.ZodTypeAny) : next;
  }
  return keys.length > 1;
}
/* PATCH /quoting/rules/answers, ecranul intrebarilor: `production` se imbina cheie cu cheie peste ce e salvat (listele se
   inlocuiesc intregi), `unset` sterge raspunsuri dupa cale, `later` = lista intreaga a intrebarilor lasate pe mai tarziu */
export const quotingRuleAnswersSchema = z
  .object({
    production: productionSectionSchema,
    unset: z.array(z.string().max(80).refine(isProductionRulePath, 'Unknown rule path')).max(400).optional(),
    later: laterQuestionsSchema.optional(),
  })
  .strict();
export type QuotingRuleAnswersInput = z.infer<typeof quotingRuleAnswersSchema>;

/* ------------------------------ catalogul (§3.2–3.6) ------------------------------ */
/* moneda fiecarui pret se pastreaza langa el (OR-3 runda 2); lipsa = o completeaza serverul cu moneda in care e scris */
const variantSchema = z
  .object({ lengthMm: mm, code: shortText(80).nullable().optional(), price: lei.nullable(), currency: z.enum(QUOTING_CURRENCIES).nullable().optional() })
  .strict();

export const catalogItemAttributesSchema = z
  .object({
    brand: shortText(80).nullable().optional(),
    widthMm: mm.nullable().optional(),
    heightMm: mm.nullable().optional(),
    thicknessMm: mm.nullable().optional(),
    sheetLengthMm: mm.nullable().optional(),
    backsplashPricePerMl: lei.nullable().optional(),
    backsplashCurrency: z.enum(QUOTING_CURRENCIES).nullable().optional(),
    unitLabel: shortText(20).nullable().optional(),
    variants: z.array(variantSchema).max(50).nullable().optional(),
  })
  .strict();

const roleCode = z.string().trim().min(2).max(64).regex(/^[A-Z][A-Z0-9_]*$/);
const httpsUrl = z.string().trim().max(2_000).url().refine((u) => /^https?:\/\//i.test(u), 'http(s) only');

export const catalogItemInputSchema = z
  .object({
    roleCode,
    group: z.enum(CATALOG_ITEM_GROUPS),
    supplierName: shortText(120).min(1),
    supplierCode: shortText(80).min(1).nullable().optional(),
    nameRo: shortText(300).min(1),
    nameEn: shortText(300).nullable().optional(),
    unit: z.enum(CATALOG_ITEM_UNITS),
    listPrice: lei,
    currency: z.enum(QUOTING_CURRENCIES),
    attributes: catalogItemAttributesSchema.default({}),
    colorHex: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().optional(),
    textureAttachmentId: z.string().uuid().nullable().optional(),
    gloss: z.enum(['MATTE', 'SATIN', 'GLOSS']).nullable().optional(),
    grain: z.enum(['NONE', 'LENGTH', 'WIDTH']).nullable().optional(),
    priceStatus: z.enum(CATALOG_PRICE_STATUSES).optional(),
    sourceUrl: httpsUrl.nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .strict();
export type CatalogItemInput = z.infer<typeof catalogItemInputSchema>;

/* articolul propriu al firmei: furnizorul e optional */
export const companyCatalogItemInputSchema = catalogItemInputSchema.extend({
  supplierName: shortText(120).min(1).nullable().optional(),
});
export type CompanyCatalogItemInput = z.infer<typeof companyCatalogItemInputSchema>;

export const catalogSelectionInputSchema = z
  .object({
    isActive: z.boolean().optional(),
    priceOverride: lei.nullable().optional(),
    currencyOverride: z.enum(QUOTING_CURRENCIES).nullable().optional(),
    variantPriceOverrides: z
      .array(z.object({ lengthMm: mm, price: lei, currency: z.enum(QUOTING_CURRENCIES).nullable().optional() }).strict())
      .max(50)
      .nullable()
      .optional(),
    /* firma confirma pretul („de verificat” → confirmat) */
    confirmPrice: z.boolean().optional(),
  })
  .strict();
export type CatalogSelectionInput = z.infer<typeof catalogSelectionInputSchema>;

export const roleDefaultInputSchema = z
  .object({
    supplierItemId: z.string().uuid().nullable().optional(),
    companyItemId: z.string().uuid().nullable().optional(),
  })
  .strict()
  .refine((v) => Boolean(v.supplierItemId) !== Boolean(v.companyItemId), 'exactly one of supplierItemId / companyItemId');

const conditionSchema = z
  .object({
    shape: z.array(shortText(40)).max(20).optional(),
    notShape: z.array(shortText(40)).max(20).optional(),
    opening: z.array(shortText(40)).max(20).optional(),
    notOpening: z.array(shortText(40)).max(20).optional(),
    drawerSystem: z.enum(['BALL_SLIDE', 'BOX_SYSTEM']).optional(),
    socle: z.array(shortText(40)).max(20).optional(),
    joinery: z.enum(['confirmat', 'demontabil']).optional(),
    corner: z.boolean().optional(),
    site: z.array(shortText(40)).max(20).optional(),
    withHandle: z.boolean().optional(),
    frontsEnabled: z.boolean().optional(),
  })
  .strict();

export const recipeLineSchema = z
  .object({
    componentRole: roleCode,
    qty: z.number().finite().min(0).max(10_000),
    driver: z.enum([
      'CABINET', 'DOOR', 'HINGE', 'DRAWER', 'HANDLE', 'SHELF', 'JOINT_POINT', 'LINEAR_M', 'AREA_M2', 'ADJACENT_PAIR', 'TALL_CABINET',
      'LEG', 'COMPARTMENT', 'FILLER', 'END_PANEL', 'APPLIANCE_FRONT', 'WORKTOP_CUTOUT', 'WORKTOP_JOINT', 'LED_RUN', 'SLIDING_DOOR', 'ROOM',
      // OR-P: piesele fara corp (baza patului, mecanismul de ridicare, picioarele de mobilier, oglinda)
      'BED_BASE', 'BED_LIFT', 'FURNITURE_LEG', 'MIRROR',
    ]),
    measure: z
      .enum(['EDGE_THIN', 'EDGE_THICK', 'BACK_PERIMETER', 'PLINTH', 'WORKTOP', 'LED', 'CORNICE', 'FRONT_AREA', 'GLASS_AREA', 'SLIDING_TRACK'])
      .optional(),
    step: z.number().finite().min(0).max(100_000).optional(),
    rounding: z.enum(['NONE', 'CEIL', 'FLOOR', 'ROUND', 'ROUND2']).optional(),
    condition: conditionSchema.optional(),
    variantBy: z.enum(['SLIDE_LENGTH_FROM_DEPTH', 'PLINTH_HEIGHT', 'DOOR_HEIGHT']).optional(),
    missingPolicy: z.enum(['WARN_EXCLUDE', 'SKIP', 'ZERO_PRICE', 'FALLBACK_FIRST_ACTIVE']),
    group: shortText(40).optional(),
    fallbackRecipe: shortText(80).optional(),
  })
  .strict();

export const recipeInputSchema = z
  .object({
    code: z.string().trim().min(2).max(80).regex(/^[A-Z][A-Z0-9_]*\.[a-z0-9_]+$/),
    appliesTo: shortText(64).min(1),
    recipeSet: z.enum(['v1', 'v2']),
    lines: z.array(recipeLineSchema).max(QUOTING_RECIPE_LINES_MAX),
    isActive: z.boolean().default(true),
  })
  .strict();
export type RecipeInput = z.infer<typeof recipeInputSchema>;

/* o data calendaristica reala (2026-13-01 nu trece), nu in viitor (o zi de toleranta pentru fusul orar):
   altfel aplicarea ar pica cu 500 la Invalid Date, iar o data viitoare ar ascunde avertizarea de pret vechi */
export function isPastIsoDate(v: string, now: Date = new Date()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const t = new Date(`${v}T00:00:00Z`);
  if (!Number.isFinite(t.getTime()) || t.toISOString().slice(0, 10) !== v) return false;
  return t.getTime() <= now.getTime() + 86_400_000;
}
const pastIsoDate = z.string().refine((v) => isPastIsoDate(v), 'a real calendar date (YYYY-MM-DD), not in the future');

/* un rand de import (CSV / XLSX) al catalogului comun sau al firmei — D-OR-10 */
export const catalogImportRowSchema = z
  .object({
    supplierName: shortText(120).min(1),
    supplierCode: shortText(80).min(1),
    nameRo: shortText(300).min(1).optional(),
    nameEn: shortText(300).optional(),
    roleCode: roleCode.optional(),
    group: z.enum(CATALOG_ITEM_GROUPS).optional(),
    unit: z.enum(CATALOG_ITEM_UNITS).optional(),
    listPrice: lei,
    currency: z.enum(QUOTING_CURRENCIES),
    sourceUrl: httpsUrl.optional(),
    priceCheckedAt: pastIsoDate.optional(),
    isActive: z.boolean().optional(),
  })
  .strict();
export type CatalogImportRow = z.infer<typeof catalogImportRowSchema>;

/* ------------------------------ proiectele (§3.8) ------------------------------ */
const looseObject = z.record(z.string().max(64), z.unknown());
/* usi / sertare / polite pe un corp: motorul face o bucla pe bucata pentru fiecare (usi-loop-before-piece-cap, OR-3 runda 3);
   aceeasi limita e in @marketplace/pricing (MAX_CABINET_COUNT), care o verifica si pe ciornele stocate */
export const MAX_CABINET_COUNT = 50;
const cabinetCount = z.number().int().min(0).max(MAX_CABINET_COUNT).optional();
/* fronts (o intrare pe front al corpului): aceeasi limita ca MAX_CABINET_FRONTS din @marketplace/pricing (runda 4) */
export const MAX_CABINET_FRONTS = 4 * MAX_CABINET_COUNT;
/* OR-7a (docs/20 §OR-7a): locurile in camera, in datele proiectului (versionate). Camera: X la dreapta, Y in sus, Z spre
   privitor, mm; rotatia in jurul lui Y, multiplu de 90°. Scrise la inghetare (asezarea rezolvata din @marketplace/pricing,
   buildScene), ca 3D-ul trimis clientului sa ramana acelasi; planificatorul (OR-7b) le scrie in ciorna. Motorul nu le citeste. */
export const MAX_ROOM_WALLS = 12;
const roomCoord = z.number().finite().min(-100_000).max(100_000);
export const scenePlacementSchema = z
  .object({ x: roomCoord, y: roomCoord, z: roomCoord, rot: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]), mirror: z.boolean().optional() })
  .strict();
export const roomWallSchema = z
  .object({ id: z.string().min(1).max(20), x0: roomCoord, z0: roomCoord, x1: roomCoord, z1: roomCoord, heightMm: mm.optional() })
  .strict();
/* Camera desenata de client in Studio 3D (studio-to-quoting.ts): golurile din pereti si culorile ei. Optionale; motorul nu le
   citeste. `cotaMm` = de la capatul de pornire al peretelui (x0, z0 = stanga, privind peretele din camera) la marginea golului.
   Culorile sunt hex, nu id-uri de paleta: versiunea inghetata ramane la fel si daca paleta din Studio se schimba. */
export const MAX_ROOM_OPENINGS = STUDIO_MAX_OPENINGS_PER_SCENE;
export const roomOpeningSchema = z
  .object({
    id: z.string().min(1).max(40),
    perete: z.string().min(1).max(20),
    fel: z.enum(STUDIO_OPENING_KINDS),
    cotaMm: z.number().finite().min(0).max(100_000),
    latimeMm: mm,
    inaltimeMm: mm,
    parapetMm: mm,
  })
  .strict();
const roomColor = z.string().regex(/^#[0-9a-f]{6}$/i);
/** modelul podelei din Studio (parchet, spic, gresie); lipsa = culoare plata */
export const ROOM_FLOOR_PATTERNS = ['PARCHET', 'SPIC', 'GRESIE'] as const;
export const roomColorsSchema = z.object({ pereti: roomColor, podea: roomColor, model: z.enum(ROOM_FLOOR_PATTERNS).optional() }).strict();
export type QuotingRoomWall = z.infer<typeof roomWallSchema>;
export type QuotingRoomOpening = z.infer<typeof roomOpeningSchema>;
export type QuotingRoomColors = z.infer<typeof roomColorsSchema>;
export type QuotingScenePlacement = z.infer<typeof scenePlacementSchema>;
const roomSchema = z
  .object({
    id: z.string().min(1).max(64), tip: z.string().min(1).max(40), nume: shortText(120).optional(), optiuni: looseObject.optional(), pereti: z.array(roomWallSchema).max(MAX_ROOM_WALLS).optional(),
    goluri: z.array(roomOpeningSchema).max(MAX_ROOM_OPENINGS).optional(), culori: roomColorsSchema.optional(),
  })
  .passthrough();
/* OR-Z (D-OR-31): zonele corpului (coloane × compartimente). Aceleasi limite ca in @marketplace/pricing (src/v2/zones.ts;
   testul pricing-error-codes.spec le compara); peste ele motorul refuza corpul cu CABINET_COUNT_TOO_LARGE. Cotele sunt libere
   (mm, fara grosimea placilor), ca in configuratorul 3D al clientului; lipsa = impartit egal */
export const QUOTING_ZONE_TYPES = ['OPEN', 'DOOR', 'DRAWERS', 'FLAP'] as const;
export const QUOTING_ZONE_FILLS = ['SHELVES', 'HANGING', 'SHOE_RACK'] as const;
export const MAX_ZONE_COLUMNS = 10;
export const MAX_ZONE_CELLS = 10;
export const MAX_ZONE_COUNTS = { DRAWERS: 10, SHELVES: 20, HANGING: 3, SHOE_RACK: 10 } as const;
export const MAX_ZONE_TOTAL = 50;
const zoneCellSchema = z
  .object({
    type: z.enum(QUOTING_ZONE_TYPES),
    fill: z.enum(QUOTING_ZONE_FILLS).optional(),
    count: z.number().int().min(0).max(MAX_ZONE_COUNTS.SHELVES).optional(),
    heightMm: mm.optional(),
    doorLeaves: z.union([z.literal(1), z.literal(2)]).optional(),
    joinAbove: z.boolean().optional(),
    frontMaterialId: z.string().min(1).max(64).optional(),
  })
  .strict()
  .superRefine((c, ctx) => {
    const max = c.type === 'DRAWERS' ? MAX_ZONE_COUNTS.DRAWERS : c.fill ? MAX_ZONE_COUNTS[c.fill] : undefined;
    if (c.count !== undefined && max !== undefined && c.count > max) ctx.addIssue({ code: 'custom', path: ['count'], message: `max ${max}` });
    // sertarele, bara si raftul de pantofi au cel putin unul (ca zoneCountMin din motor); politele pot fi 0
    const min = c.type === 'DRAWERS' || c.fill === 'HANGING' || c.fill === 'SHOE_RACK' ? 1 : 0;
    if (c.count !== undefined && max !== undefined && c.count < min) ctx.addIssue({ code: 'custom', path: ['count'], message: `min ${min}` });
  });
export const cabinetZonesSchema = z
  .object({
    columns: z
      .array(z.object({ widthMm: mm.optional(), cells: z.array(zoneCellSchema).min(1).max(MAX_ZONE_CELLS) }).strict())
      .min(1)
      .max(MAX_ZONE_COLUMNS),
  })
  .strict()
  .superRefine((zones, ctx) => {
    // usi + sertare + polite (+ bare) pe tot corpul, ca in motor (checkZoneLimits)
    let total = 0;
    for (const col of zones.columns) {
      for (const c of col.cells) {
        const implicit = c.type === 'DRAWERS' || c.fill === 'HANGING' || c.fill === 'SHOE_RACK' ? 1 : 0;
        const counted = c.type === 'DRAWERS' || c.fill ? Math.max(c.type === 'DRAWERS' ? 1 : 0, c.count ?? implicit) : 0;
        total += counted + (c.type === 'DOOR' ? (c.doorLeaves ?? 1) : c.type === 'FLAP' ? 1 : 0);
      }
    }
    if (total > MAX_ZONE_TOTAL) ctx.addIssue({ code: 'custom', path: ['columns'], message: `max ${MAX_ZONE_TOTAL}` });
  });
export type CabinetZonesInput = z.infer<typeof cabinetZonesSchema>;
/* OR-P (D-OR-32): piesele fara corp — aceleasi liste ca in motor (packages/pricing/src/v2/furniture-types.ts) */
export const FURNITURE_BED_STORAGES = ['NONE', 'LIFT_UP', 'DRAWERS'] as const;
export const FURNITURE_BED_BASES = ['LAMELE', 'SOMIERA'] as const;
export const FURNITURE_TABLE_SHAPES = ['RECTANGULAR', 'ROUND', 'EXTENDABLE'] as const;
export const FURNITURE_BENCH_STYLES = ['SIMPLE', 'WITH_STORAGE', 'WITH_SHOE_SPACE'] as const;
export const FURNITURE_LEGS_MIN = 3;
export const FURNITURE_LEGS_MAX = 8;
export const FURNITURE_INSTALL_HOURS_MAX = 24;
export const furniturePieceSchema = z
  .object({
    depozitare: z.enum(FURNITURE_BED_STORAGES).optional(),
    baza: z.enum(FURNITURE_BED_BASES).optional(),
    forma: z.enum(FURNITURE_TABLE_SHAPES).optional(),
    stil: z.enum(FURNITURE_BENCH_STYLES).optional(),
    tablie: z.boolean().optional(),
    tapitat: z.boolean().optional(),
    rama: z.boolean().optional(),
    picioare: z.number().int().min(FURNITURE_LEGS_MIN).max(FURNITURE_LEGS_MAX).optional(),
  })
  .strict();
export type FurniturePieceInput = z.infer<typeof furniturePieceSchema>;
/* Productie: alegerile unui corp care schimba doar gaurirea (partea balamalelor pe fiecare usa, sertarele sus sau jos) */
export const cabinetProductionSchema = z
  .object({
    hinges: z.array(z.enum(['LEFT', 'RIGHT']).nullable()).max(MAX_CABINET_FRONTS).optional(),
    drawersAt: z.enum(['TOP', 'BOTTOM']).optional(),
  })
  .strict();
export type CabinetProductionInput = z.infer<typeof cabinetProductionSchema>;
const cabinetSchema = z
  .object({
    id: z.string().min(1).max(64),
    tip: z.string().min(1).max(64),
    cameraId: z.string().max(64).optional(),
    latime: mm,
    inaltime: mm,
    adancime: mm,
    cantitate: z.number().int().min(1).max(1_000).optional(),
    usi: cabinetCount,
    sertare: cabinetCount,
    polite: cabinetCount,
    fronts: z.array(z.unknown()).max(MAX_CABINET_FRONTS).optional(),
    zones: cabinetZonesSchema.optional(),
    // OR-P: optiunile piesei fara corp, produsul cumparat si montajul lui
    piesa: furniturePieceSchema.optional(),
    produsId: z.string().min(1).max(120).nullable().optional(),
    montaj: z.boolean().optional(),
    oreMontaj: z.number().finite().min(0).max(FURNITURE_INSTALL_HOURS_MAX).optional(),
    // OR-5a: legatura cu piesa din cerere (importul in doi pasi; docs/19 §6.2)
    sursa: importSourceSchema.optional(),
    // OR-7a: locul fiecarei bucati in camera (cel mult cate bucati are corpul; restul se aseaza langa ultima)
    amplasare: z.array(scenePlacementSchema).max(1_000).optional(),
    production: cabinetProductionSchema.optional(),
  })
  .passthrough();
const extraLineSchema = z
  .object({
    nume: shortText(300).optional(),
    cod: shortText(80).optional(),
    furnizor: shortText(120).optional(),
    um: shortText(20).optional(),
    cant: z.number().finite().min(0).max(100_000),
    pret: lei,
  })
  .strict();

/* ciorna editabila: camere, corpuri, extra, ajustari, materialele proiectului, note */
/** Limitele ciornei (schema de mai jos); interfata se opreste inainte de ele (seria, sablonul, estimarea, dublarea). */
export const MAX_DRAFT_CABINETS = 1_000;
export const MAX_DRAFT_ROOMS = 50;

/** Taie un text la cel mult `max` unitati UTF-16 fara sa rupa un caracter din doua unitati (un emoji): o jumatate singura
 *  e refuzata de Postgres (jsonb) la salvare / inghetare. Folosit pentru id-uri si nume taiate (runda 1 2a). */
export function cutAtCharBoundary(text: string, max: number): string {
  let head = text.slice(0, Math.max(0, max));
  if (/[\uD800-\uDBFF]$/.test(head)) head = head.slice(0, -1);
  return head;
}

export const quotingDraftSchema = z
  .object({
    // duplicate-room-id (OR-3 runda 4): id-ul camerei e unic — motorul calculeaza corpurile si aduna costurile o data pe
    // fiecare intrare; aceeasi regula e in @marketplace/pricing (DUPLICATE_ROOM_ID), pentru ciornele stocate si migrare
    camere: z
      .array(roomSchema)
      .max(MAX_DRAFT_ROOMS)
      .superRefine((camere, ctx) => {
        const vazute = new Set<string>();
        camere.forEach((c, i) => {
          if (vazute.has(c.id)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [i, 'id'], message: `room id "${c.id}" is used by another room; room ids must be unique` });
          vazute.add(c.id);
        });
      }),
    corpuri: z.array(cabinetSchema).max(MAX_DRAFT_CABINETS),
    extra: z.array(extraLineSchema).max(200).default([]),
    ajustari: looseObject.default({}),
    materiale: z.object({ palId: z.string().max(64).optional(), palFrontId: z.string().max(64).optional(), blatId: z.string().max(64).optional() }).strict().optional(),
    note: z.string().max(10_000).optional(),
  })
  .strict();
export type QuotingDraft = z.infer<typeof quotingDraftSchema>;

/* OR-4 runda 2 (G5): id-uri de corp duplicate (proiecte vechi, clienti API). Lista, desenul si editarile ar lovi doua corpuri
   deodata. Al doilea (si urmatoarele) primeste „<id>~2”, „<id>~3” … (taiat la 64 de caractere, fara sa loveasca alt id al
   ciornei). Determinist: serverul il aplica la fiecare citire a ciornei salvate (GET, calculul ciornei salvate, versiuni,
   export), deci toti membrii vad aceleasi id-uri, iar pretul ciornei salvate are aceleasi chei ca lista; deschiderea nu
   scrie nimic. Ciorna fara duplicate ramane acelasi obiect.
   Runda 3 (R3-5): pretul nu se schimba la redenumire. Listele de corpuri ale camerei (optiuni.cornisaMembri / ledMembri:
   cornisa si banda LED doar pe o parte din suspendate) care tin id-ul vechi primesc si id-ul nou, deci acopera aceleasi
   corpuri ca inainte. Taierea la 64 nu rupe un caracter din doua unitati UTF-16 (un emoji): o jumatate singura e refuzata
   de Postgres (jsonb) la salvare / inghetare. */
const CABINET_ID_MAX = 64;
const ROOM_MEMBER_LISTS = ['cornisaMembri', 'ledMembri'] as const;

const cutId = (id: string, room: number): string => cutAtCharBoundary(id, room);

function withRenamedMembers(camere: unknown, renamed: Map<string, string[]>): unknown {
  if (!Array.isArray(camere) || !renamed.size) return camere;
  let changed = false;
  const next = camere.map((cam: unknown) => {
    const optiuni = cam && typeof cam === 'object' ? (cam as { optiuni?: unknown }).optiuni : undefined;
    if (!optiuni || typeof optiuni !== 'object') return cam;
    let opt = optiuni as Record<string, unknown>;
    for (const key of ROOM_MEMBER_LISTS) {
      const list = opt[key];
      if (!Array.isArray(list)) continue;
      const add = list.flatMap((m) => (typeof m === 'string' ? (renamed.get(m) ?? []) : [])).filter((id) => !list.includes(id));
      if (!add.length) continue;
      opt = { ...opt, [key]: [...list, ...add] };
    }
    if (opt === optiuni) return cam;
    changed = true;
    return { ...(cam as Record<string, unknown>), optiuni: opt };
  });
  return changed ? next : camere;
}

export function uniqueCabinetIds<D extends { corpuri: { id: string }[] }>(draft: D): D {
  const ids = draft.corpuri.map((c) => c.id);
  if (new Set(ids).size === ids.length) return draft;
  const taken = new Set(ids);
  const seen = new Set<string>();
  const renamed = new Map<string, string[]>();
  const corpuri = draft.corpuri.map((c) => {
    if (!seen.has(c.id)) {
      seen.add(c.id);
      return c;
    }
    let k = 2;
    let id = c.id;
    do {
      const suffix = `~${k++}`;
      id = cutId(c.id, CABINET_ID_MAX - suffix.length) + suffix;
    } while (taken.has(id));
    taken.add(id);
    seen.add(id);
    renamed.set(c.id, [...(renamed.get(c.id) ?? []), id]);
    return { ...c, id };
  });
  const camereBefore = (draft as { camere?: unknown }).camere;
  const camere = withRenamedMembers(camereBefore, renamed);
  return camere === camereBefore ? { ...draft, corpuri } : { ...draft, corpuri, camere };
}

/* D-OR-37 (sprintul 18b): proiectul nu tine date despre clientii din afara platformei. Fara campuri client*: schema e
   .strict(), deci un clientName / clientEmail / clientPhone / clientAddressText trimis = 400 VALIDATION_ERROR. */
export const quotingProjectCreateSchema = z
  .object({
    title: shortText(200).min(1),
    recipeSet: z.enum(['v1', 'v2']).optional(),
    draft: quotingDraftSchema.optional(),
  })
  .strict();
export type QuotingProjectCreateInput = z.infer<typeof quotingProjectCreateSchema>;

export const quotingProjectUpdateSchema = z
  .object({
    title: shortText(200).min(1).optional(),
    status: z.enum(['DRAFT', 'ARCHIVED']).optional(),
    draft: quotingDraftSchema.optional(),
  })
  .strict();
export type QuotingProjectUpdateInput = z.infer<typeof quotingProjectUpdateSchema>;

export const quotingTemplateInputSchema = z
  .object({
    name: shortText(120).min(1),
    roomType: z.string().min(1).max(40),
    roomOptions: looseObject.default({}),
    /* fara materiale (ca azi): serverul curata corpurile la salvare (quoting-templates.clean.ts, OR-4 2c). Cel putin un
       corp: un sablon gol nu se poate aplica (TEMPLATE_EMPTY in interfata) */
    cabinets: z.array(cabinetSchema).min(1).max(200),
  })
  .strict();
export type QuotingTemplateInput = z.infer<typeof quotingTemplateInputSchema>;
/* OR-4 2c — editarea unui sablon (pagina sabloanelor): orice camp, cel putin unul */
export const quotingTemplateUpdateSchema = quotingTemplateInputSchema
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update' });
export type QuotingTemplateUpdateInput = z.infer<typeof quotingTemplateUpdateSchema>;

/* OR-4 2b — documentele generate dintr-o versiune inghetata (QuotingDocumentsService, D-OR-27 / D-OR-28).
   Necesarul pe furnizor are doua feluri: cu preturile de achizitie (doar cine are QUOTING_COSTS_VIEW dupa setarea firmei,
   D-OR-26) si fara (cantitati si coduri, pentru oricine). Lista e aceeasi cu CHECK-ul din migratie. */
export const QUOTING_DOCUMENT_KINDS = [
  'offer_pdf',
  'cut_list_csv',
  'cutting_plan_pdf',
  'labels_pdf',
  'supplier_needs_csv',
  'supplier_needs_priced_csv',
  // Productie (docs/23): fisele pieselor cu gaurire si planul de debitare; etichetele cu codul piesei si cod de bare
  'production_sheets_pdf',
  'production_labels_pdf',
] as const;
export type QuotingDocumentKind = (typeof QUOTING_DOCUMENT_KINDS)[number];
/* felurile care poarta preturi de achizitie: le genereaza, le vede si le descarca doar cine are QUOTING_COSTS_VIEW */
export const QUOTING_PRICED_DOCUMENT_KINDS: readonly QuotingDocumentKind[] = ['supplier_needs_priced_csv'];
/* D-OR-28: cel mult 50 de fisiere pe proiect (schite, poze si documente impreuna) */
export const MAX_QUOTING_PROJECT_FILES = 50;

/* Ce se poate alege la tiparirea documentelor de productie (docs/23). Fara optiuni iese hartia obisnuita, neschimbata.
   Listele sunt aceleasi cu ale motorului (LABEL_ORDERS si PRODUCTION_SECTIONS din pachetul pricing; un test din backend le compara).
    - labels.order: pe corpuri, in ordinea in care cad piesele de la fierastrau sau in ordinea listei trimise la furnizor
    - labels.cutSize: si cota de taiat, unde nu e cea finita; labels.barcodeOnAll: cod de bare si pe piesele fara gauri
    - sheets: doar partile cerute (sumar, debitare, corpuri si montaj, gaurire), fiecare cu foaia ei de deschidere */
export const QUOTING_LABEL_ORDERS = ['CABINETS', 'SAW', 'SUPPLIER'] as const;
export type QuotingLabelOrder = (typeof QUOTING_LABEL_ORDERS)[number];
export const QUOTING_PRODUCTION_SECTIONS = ['SUMMARY', 'SAW', 'CABINETS', 'DRILLING'] as const;
export type QuotingProductionSection = (typeof QUOTING_PRODUCTION_SECTIONS)[number];
export const quotingDocumentOptionsSchema = z
  .object({
    labels: z.object({ order: z.enum(QUOTING_LABEL_ORDERS).optional(), cutSize: z.boolean().optional(), barcodeOnAll: z.boolean().optional() }).strict().optional(),
    sheets: z.array(z.enum(QUOTING_PRODUCTION_SECTIONS)).min(1).max(QUOTING_PRODUCTION_SECTIONS.length).refine((v) => new Set(v).size === v.length, 'each section once').optional(),
  })
  .strict();
export type QuotingDocumentOptions = z.infer<typeof quotingDocumentOptionsSchema>;

export const quotingDocumentCreateSchema = z
  .object({ kind: z.enum(QUOTING_DOCUMENT_KINDS), options: quotingDocumentOptionsSchema.optional() })
  .strict()
  .superRefine(({ kind, options }, ctx) => {
    /* o optiune pe alt fel de document ar fi trecuta cu vederea, iar omul ar crede ca s-a tinut cont de ea */
    if (options?.labels && kind !== 'production_labels_pdf') ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['options', 'labels'], message: 'only for production_labels_pdf' });
    if (options?.sheets && kind !== 'production_sheets_pdf') ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['options', 'sheets'], message: 'only for production_sheets_pdf' });
  });
export type QuotingDocumentCreateInput = z.infer<typeof quotingDocumentCreateSchema>;

export interface QuotingDocumentDto {
  id: string;
  versionId: string;
  versionNo: number;
  kind: QuotingDocumentKind;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
}
export interface QuotingDocumentListDto {
  items: QuotingDocumentDto[];
  /* fisierele proiectului numarate la limita (toate, si cele pe care membrul nu le vede) si limita */
  used: number;
  limit: number;
}
/* antetul firmei pentru documente si pentru modul de prezentare (aceleasi date: regulile documentului + numele firmei) */
export interface QuotingDocumentHeaderDto {
  companyName: string;
  slogan: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  validityDays: number | null;
  /* OR-4 2d: logo-ul firmei (adresa presemnata, 5 minute) sau null */
  logoUrl: string | null;
}

/* ------------------------------ OR-4 2d: asistentul de pornire ------------------------------ */
/* logo-ul firmei (antetul documentelor si modul de prezentare): doar imagini, cel mult 2 MB, curatate la scan */
export const QUOTING_LOGO_MAX_BYTES = 2 * 1024 * 1024;
export const QUOTING_LOGO_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
/* valorile propuse de asistent pentru o firma noua (procentele si manopera); firma le schimba inainte de salvare.
   DECIZIE NECESARA propusa (OR-4 2d): valorile sunt ale coordonatorului, de confirmat sau de mutat in Admin de PO. */
export const QUOTING_ONBOARDING_PROPOSED = {
  vatRate: 0.21,
  markup: 0.3,
  labourRateValue: 50,
  labourRateCurrency: 'RON',
} as const;
export type QuotingLogoStatus = 'NONE' | 'PENDING' | 'SAFE' | 'BLOCKED';
/* starea asistentului: totul dedus din date (fara tabel nou); fara preturi */
export interface QuotingOnboardingStatusDto {
  company: { name: string };
  /* propunerile pasului 1: adresa din profilul firmei, e-mailul de facturare al firmei sau al membrului */
  proposedHeader: { address: string | null; email: string | null };
  headerSaved: boolean;
  logo: { status: QuotingLogoStatus; url: string | null };
  catalog: { commonAvailable: number; selected: number; ownItems: number; roleDefaults: number };
  rulesSaved: boolean;
  markupsSet: boolean;
  labourRateSet: boolean;
  projects: number;
  latestProject: { id: string; title: string } | null;
}
/* „Folosesc catalogul comun”: cate articole s-au bifat acum si cate articole implicite pe rol s-au propus */
export interface QuotingCommonCatalogResultDto {
  selected: number;
  roleDefaults: number;
  commonAvailable: number;
}
