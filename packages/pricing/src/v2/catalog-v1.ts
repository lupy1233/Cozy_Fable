/* Rolurile platformei, setul de retete v1 (lista de materiale a motorului vechi, ca date) si adaptorul
   catalog vechi → v2 (docs/19 §9.2–9.4, §9.7, §9.11). Cantitatile sunt cele din src/legacy/motor.js;
   testul de paritate (test/v2-parity.test.ts) le dovedeste pe tot setul de aur extins. */
import { CABINET_TYPE_DEFS } from './cabinet-types';
import type { LabourBCategory } from './labour';
import type { LegacyCatalog, PricingRules, Recipe, RecipeLine, ResolvedCatalog, RoleDef } from './types';

/* ------------------------------ rolurile (§9.2) ------------------------------ */
const fer = (role: string, legacyId: string): RoleDef => ({ role, list: 'feronerie', legacyId });
const cons = (role: string, legacyId: string): RoleDef => ({ role, list: 'consumabile', legacyId });
const edge = (role: string, legacyId: string): RoleDef => ({ role, list: 'cant', legacyId });

export const PLATFORM_ROLES: Record<string, RoleDef> = Object.fromEntries([
  fer('HINGE', 'balama_amortizare'),
  fer('HINGE_PUSH', 'balama_standard'),
  fer('PUSH_OPENER', 'push_opener'),
  fer('HINGE_CORNER', 'balama_unghi'),
  fer('HINGE_PLATE', 'placuta_balama'),
  fer('DRAWER_BALL_SLIDE', 'glisiera_bile'),
  fer('DRAWER_BOX_SYSTEM', 'tandembox'),
  fer('HANDLE', 'maner'),
  fer('LEG', 'picior_reglabil'),
  fer('LEG_SUPPORT', 'suport_picior'),
  fer('PLINTH_CLIP', 'clips_plinta'),
  fer('SHELF_SUPPORT', 'suport_polita'),
  fer('HANGING_RAIL', 'bara_haine'),
  fer('WALL_HANGER', 'agatator_suspendat'),
  fer('COAT_HOOK', 'agatatoare_cuier'),
  fer('SLIDING_DOOR_SET', 'glisante_set'),
  fer('SLIDING_ROLLER', 'adoor_role'),
  fer('SLIDING_TRACK_TOP', 'adoor_sina_sus'),
  fer('SLIDING_TRACK_BOTTOM', 'adoor_sina_jos'),
  fer('SLIDING_DAMPER', 'adoor_amortizor'),
  fer('SLIDING_HANDLE_PROFILE', 'adoor_profil_maner'),
  fer('LIFT_PISTON', 'pistoane_clapeta'),
  fer('BOTTLE_PULLOUT', 'flacon_jolly'),
  fer('CAROUSEL', 'polita_rotativa'),
  fer('LED_KIT', 'kit_led'),
  fer('LED_STRIP', 'led_banda'),
  fer('LED_DRIVER', 'led_driver'),
  fer('LED_SWITCH', 'led_intrerupator'),
  cons('CONNECTOR_CONFIRMAT', 'surub_confirmat'),
  cons('CONNECTOR_CAP', 'capac_surub'),
  cons('CONNECTOR_MINIFIX_CAM', 'minifix_excentric'),
  cons('CONNECTOR_MINIFIX_BOLT', 'minifix_bolt'),
  cons('CONNECTOR_MINIFIX_CAP', 'capac_minifix'),
  cons('WOOD_SCREW_4X16', 'holzsurub_4x16'),
  cons('WOOD_SCREW_3X16', 'holzsurub_3x16'),
  cons('WOOD_DOWEL', 'diblu_lemn'),
  { ...cons('PLINTH_PVC', 'plinta_pvc'), variantIdPattern: 'plinta_pvc_{h}' },
  cons('WORKTOP_CUTOUT', 'decupaj_blat'),
  cons('WORKTOP_JOINT', 'imbinare_blat'),
  edge('EDGE_BAND_THIN', 'cant_04'),
  edge('EDGE_BAND_THICK', 'cant_2'),
  /* rolurile noi din v2 (§9.2): articole cu pret estimat, „de verificat” */
  ...([
    ['EURO_SCREW', 'surub_euro_6_3x13'], ['M4_SCREW', 'surub_m4x25'], ['LEG_SUPPORT_SCREW', 'surub_suport_picior'],
    ['WALL_HANGING_RAIL', 'sina_perete'], ['WALL_PLUG', 'diblu_perete'], ['WALL_SCREW', 'surub_perete'],
    ['ANTI_TIP_BRACKET', 'coltar_anti_rasturnare'], ['CABINET_CONNECTOR', 'conector_corpuri'],
    ['PLINTH_END_CAP', 'capac_plinta'], ['PLINTH_CORNER', 'colt_plinta'], ['PLINTH_SEAL', 'garnitura_plinta'],
    ['WORKTOP_END_CAP', 'capac_blat'], ['WORKTOP_JOINT_PROFILE', 'profil_imbinare_blat'], ['SILICONE', 'silicon'],
    ['DOOR_BUMPER', 'tampon_usa'], ['GLUE', 'adeziv'], ['PACKAGING', 'ambalaj']
  ] as const).map(([role, id]) => ({ ...cons(role, id), newInV2: true })),
  /* OR-P (D-OR-32): rolurile pieselor fara corp. Nu au articol in catalogul vechi: fara articol implicit ales, iau primul
     articol activ al rolului din catalogul firmei (autoDefault). Produsele stau in lista lor (grupa PRODUCT). */
  ...(['FURNITURE_LEG', 'BED_SLATS', 'BED_SPRING_BASE', 'BED_LIFT', 'MIRROR_GLASS', 'MIRROR_MOUNT'] as const)
    .map((role): RoleDef => ({ role, list: 'feronerie', legacyId: '', autoDefault: true })),
  ...(['PRODUCT_SOFA', 'PRODUCT_ARMCHAIR', 'PRODUCT_OTTOMAN', 'PRODUCT_WASHBASIN'] as const)
    .map((role): RoleDef => ({ role, list: 'produse', legacyId: '', autoDefault: true }))
].map(r => [r.role, r]));

/* ------------------------------ setul de retete v1 ------------------------------ */
const L = (componentRole: string, qty: number, driver: RecipeLine['driver'], extra: Partial<RecipeLine> = {}): RecipeLine =>
  ({ componentRole, qty, driver, missingPolicy: 'WARN_EXCLUDE', ...extra });
const SKIP = { missingPolicy: 'SKIP' as const };

export const RECIPES_V1: Recipe[] = [
  /* plăcuța de montaj intră înaintea balamalei (ordinea din lista veche de materiale) */
  { code: 'HINGE.standard', appliesTo: 'HINGE', recipeSet: 'v1', lines: [
    L('HINGE_PLATE', 1, 'HINGE', SKIP),
    L('HINGE', 1, 'HINGE', { condition: { notOpening: ['push'], corner: false } }),
    L('HINGE_PUSH', 1, 'HINGE', { condition: { opening: ['push'], corner: false } }),
    L('HINGE_CORNER', 1, 'HINGE', { condition: { corner: true } }),
    L('WOOD_SCREW_4X16', 4, 'HINGE')
  ] },
  { code: 'HANDLE.default', appliesTo: 'HANDLE', recipeSet: 'v1', lines: [
    L('PUSH_OPENER', 1, 'HANDLE', { condition: { opening: ['push'] } }),
    L('HANDLE', 1, 'HANDLE', { condition: { notOpening: ['push'] } })
  ] },
  { code: 'APPLIANCE_FRONT.default', appliesTo: 'APPLIANCE_FRONT', recipeSet: 'v1', lines: [
    L('HANDLE', 1, 'APPLIANCE_FRONT', { condition: { notOpening: ['push'], withHandle: true, frontsEnabled: true } }),
    L('WOOD_SCREW_4X16', 4, 'APPLIANCE_FRONT')
  ] },
  { code: 'DRAWER.box', appliesTo: 'DRAWER', recipeSet: 'v1', lines: [
    L('DRAWER_BOX_SYSTEM', 1, 'DRAWER', { condition: { drawerSystem: 'BOX_SYSTEM' }, variantBy: 'SLIDE_LENGTH_FROM_DEPTH' }),
    L('WOOD_SCREW_4X16', 6, 'DRAWER', { condition: { drawerSystem: 'BOX_SYSTEM' } }),
    L('DRAWER_BALL_SLIDE', 1, 'DRAWER', { condition: { drawerSystem: 'BALL_SLIDE' }, variantBy: 'SLIDE_LENGTH_FROM_DEPTH' }),
    L('WOOD_SCREW_4X16', 8, 'DRAWER', { condition: { drawerSystem: 'BALL_SLIDE' } })
  ] },
  { code: 'JOINT.default', appliesTo: 'JOINT_POINT', recipeSet: 'v1', lines: [
    L('CONNECTOR_CONFIRMAT', 1, 'JOINT_POINT', { condition: { joinery: 'confirmat' } }),
    L('CONNECTOR_CAP', 1, 'JOINT_POINT', { condition: { joinery: 'confirmat' } }),
    L('CONNECTOR_MINIFIX_CAM', 1, 'JOINT_POINT', { condition: { joinery: 'demontabil' } }),
    L('CONNECTOR_MINIFIX_BOLT', 1, 'JOINT_POINT', { condition: { joinery: 'demontabil' } }),
    L('CONNECTOR_MINIFIX_CAP', 1, 'JOINT_POINT', { condition: { joinery: 'demontabil' } })
  ] },
  { code: 'SHELF.default', appliesTo: 'SHELF', recipeSet: 'v1', lines: [
    L('SHELF_SUPPORT', 4, 'SHELF', { condition: { site: ['SHELF'], notShape: ['colt'] } }),
    L('SHELF_SUPPORT', 8, 'SHELF', { condition: { site: ['SHELF'], shape: ['colt'] } }),
    L('COAT_HOOK', 1, 'SHELF', { condition: { site: ['HOOK'] } }),
    L('WOOD_SCREW_4X16', 2, 'SHELF', { condition: { site: ['HOOK'] } })
  ] },
  { code: 'CABINET.body', appliesTo: 'CABINET', recipeSet: 'v1', lines: [
    L('WOOD_DOWEL', 4, 'CABINET', { condition: { site: ['BODY'], shape: ['panou', 'masa', 'clapeta', 'standard', 'jolly'] } }),
    L('WOOD_DOWEL', 6, 'CABINET', { condition: { site: ['BODY'], shape: ['colt'] } }),
    L('WOOD_SCREW_4X16', 4, 'CABINET', { condition: { site: ['BODY'], shape: ['panou'] } }),
    L('WALL_HANGER', 1, 'CABINET', { condition: { site: ['WALL_HUNG'] } }),
    L('LED_KIT', 1, 'CABINET', { condition: { site: ['LED'] } }),
    L('CAROUSEL', 1, 'CABINET', { condition: { site: ['CAROUSEL'] } }),
    L('BOTTLE_PULLOUT', 1, 'CABINET', { condition: { site: ['BOTTLE'] } }),
    L('WOOD_SCREW_4X16', 8, 'CABINET', { condition: { site: ['BOTTLE'] } }),
    L('LIFT_PISTON', 1, 'CABINET', { condition: { site: ['LIFT'] } }),
    L('WOOD_SCREW_4X16', 4, 'CABINET', { condition: { site: ['LIFT'] } })
  ] },
  { code: 'COMPARTMENT.rail', appliesTo: 'COMPARTMENT', recipeSet: 'v1', lines: [
    L('HANGING_RAIL', 1, 'COMPARTMENT', { condition: { site: ['RAIL'] } })
  ] },
  { code: 'BACK.screws', appliesTo: 'LINEAR_M', recipeSet: 'v1', lines: [
    L('WOOD_SCREW_3X16', 1, 'LINEAR_M', { measure: 'BACK_PERIMETER', step: 150, rounding: 'CEIL' })
  ] },
  { code: 'END_PANEL.default', appliesTo: 'END_PANEL', recipeSet: 'v1', lines: [L('WOOD_SCREW_4X16', 6, 'END_PANEL')] },
  { code: 'FILLER.default', appliesTo: 'FILLER', recipeSet: 'v1', lines: [L('WOOD_SCREW_4X16', 4, 'FILLER'), L('WOOD_DOWEL', 2, 'FILLER')] },
  { code: 'LEG.default', appliesTo: 'LEG', recipeSet: 'v1', lines: [
    L('LEG', 1, 'LEG', { variantBy: 'PLINTH_HEIGHT' }),
    L('LEG_SUPPORT', 1, 'LEG', SKIP),
    L('PLINTH_CLIP', 0.5, 'LEG', { condition: { socle: ['plinta'] }, rounding: 'CEIL', ...SKIP })
  ] },
  { code: 'PLINTH.pvc', appliesTo: 'LINEAR_M', recipeSet: 'v1', lines: [
    L('PLINTH_PVC', 1, 'LINEAR_M', { measure: 'PLINTH', rounding: 'ROUND2', variantBy: 'PLINTH_HEIGHT' })
  ] },
  { code: 'WORKTOP.cutout', appliesTo: 'WORKTOP_CUTOUT', recipeSet: 'v1', lines: [L('WORKTOP_CUTOUT', 1, 'WORKTOP_CUTOUT')] },
  /* ÄDOOR: grupul role + doua sine (pe latimea corpului, in metri); fara el, setul glisant generic (fallbackRecipe) */
  { code: 'SLIDING.adoor', appliesTo: 'SLIDING_DOOR', recipeSet: 'v1', lines: [
    L('SLIDING_ROLLER', 1, 'SLIDING_DOOR', { condition: { site: ['ADOOR'] }, group: 'ADOOR', fallbackRecipe: 'SLIDING.set' }),
    L('SLIDING_DAMPER', 1, 'SLIDING_DOOR', { condition: { site: ['ADOOR'] }, ...SKIP }),
    L('SLIDING_TRACK_TOP', 1, 'SLIDING_DOOR', { condition: { site: ['ADOOR'] }, measure: 'SLIDING_TRACK', rounding: 'ROUND2', group: 'ADOOR' }),
    L('SLIDING_TRACK_BOTTOM', 1, 'SLIDING_DOOR', { condition: { site: ['ADOOR'] }, measure: 'SLIDING_TRACK', rounding: 'ROUND2', group: 'ADOOR' }),
    L('SLIDING_HANDLE_PROFILE', 2, 'SLIDING_DOOR', { condition: { site: ['ADOOR'] }, ...SKIP })
  ] },
  { code: 'SLIDING.set', appliesTo: 'SLIDING_DOOR', recipeSet: 'v1', lines: [
    L('SLIDING_DOOR_SET', 0.5, 'SLIDING_DOOR', { condition: { site: ['SET'] }, rounding: 'CEIL' })
  ] }
  /* elementele camerei (imbinarea blatului, cornisa, banda LED) au liniile lor in calculeazaCamera; articolele vin tot din roluri */
];

/* diblul prinderilor, doar la firma care construieste dupa regulile ei: se cumpara cate se gauresc (ownRecipes, in catalog-rows.ts) */
export const RECIPE_JOINT_DOWEL: Recipe = { code: 'JOINT.dowel', appliesTo: 'JOINT_DOWEL', recipeSet: 'v2', lines: [L('WOOD_DOWEL', 1, 'JOINT_DOWEL')] };

/* ------------------------------ OR-P: retetele pieselor fara corp (in ambele seturi) ------------------------------
   Driverele noi le emit doar piesele noi, deci corpurile de azi nu le ating. Sticla oglinzii e pe m² (masura GLASS_AREA, m²). */
export const RECIPES_FURNITURE: Recipe[] = [
  { code: 'FURNITURE_LEG.default', appliesTo: 'FURNITURE_LEG', recipeSet: 'v1', lines: [
    L('FURNITURE_LEG', 1, 'FURNITURE_LEG'), L('WOOD_SCREW_4X16', 4, 'FURNITURE_LEG')
  ] },
  { code: 'BED_BASE.default', appliesTo: 'BED_BASE', recipeSet: 'v1', lines: [
    L('BED_SLATS', 1, 'BED_BASE', { condition: { site: ['LAMELE'] } }),
    L('BED_SPRING_BASE', 1, 'BED_BASE', { condition: { site: ['SOMIERA'] } })
  ] },
  { code: 'BED_LIFT.default', appliesTo: 'BED_LIFT', recipeSet: 'v1', lines: [
    L('BED_LIFT', 1, 'BED_LIFT'), L('WOOD_SCREW_4X16', 8, 'BED_LIFT')
  ] },
  { code: 'MIRROR.default', appliesTo: 'MIRROR', recipeSet: 'v1', lines: [
    L('MIRROR_GLASS', 1, 'MIRROR', { measure: 'GLASS_AREA', rounding: 'ROUND2' }),
    L('MIRROR_MOUNT', 1, 'MIRROR')
  ] }
];

/* ------------------------------ setul v2: liniile noi „de verificat” (§9.10) ------------------------------ */
const V2 = (componentRole: string, qty: number, driver: RecipeLine['driver'], extra: Partial<RecipeLine> = {}): RecipeLine =>
  ({ componentRole, qty, driver, missingPolicy: 'SKIP', ...extra });
export const RECIPES_V2_ADDITIONS: Recipe[] = [
  { code: 'HINGE.euro', appliesTo: 'HINGE', recipeSet: 'v2', lines: [V2('EURO_SCREW', 2, 'HINGE')] },
  { code: 'HANDLE.m4', appliesTo: 'HANDLE', recipeSet: 'v2', lines: [V2('M4_SCREW', 2, 'HANDLE', { condition: { notOpening: ['push', 'glisante'] } })] },
  { code: 'LEG.screws', appliesTo: 'LEG', recipeSet: 'v2', lines: [V2('LEG_SUPPORT_SCREW', 4, 'LEG')] },
  { code: 'WALL.hanging', appliesTo: 'CABINET', recipeSet: 'v2', lines: [
    V2('WALL_HANGING_RAIL', 1, 'CABINET', { condition: { site: ['WALL_HUNG'] } }),
    V2('WALL_PLUG', 2, 'CABINET', { condition: { site: ['WALL_HUNG'] } }),
    V2('WALL_SCREW', 2, 'CABINET', { condition: { site: ['WALL_HUNG'] } })
  ] },
  { code: 'TALL.anti_tip', appliesTo: 'TALL_CABINET', recipeSet: 'v2', lines: [
    V2('ANTI_TIP_BRACKET', 1, 'TALL_CABINET'), V2('WALL_PLUG', 2, 'TALL_CABINET'), V2('WALL_SCREW', 2, 'TALL_CABINET')
  ] },
  { code: 'PAIR.connector', appliesTo: 'ADJACENT_PAIR', recipeSet: 'v2', lines: [V2('CABINET_CONNECTOR', 4, 'ADJACENT_PAIR')] },
  { code: 'PLINTH.accessories', appliesTo: 'LINEAR_M', recipeSet: 'v2', lines: [
    V2('PLINTH_END_CAP', 2, 'CABINET', { condition: { site: ['PLINTH_PVC'] } }),
    V2('PLINTH_SEAL', 1, 'LINEAR_M', { measure: 'PLINTH', rounding: 'ROUND2' })
  ] },
  { code: 'WORKTOP.accessories', appliesTo: 'WORKTOP_JOINT', recipeSet: 'v2', lines: [
    V2('WORKTOP_JOINT_PROFILE', 1, 'WORKTOP_JOINT'), V2('SILICONE', 1, 'WORKTOP_CUTOUT')
  ] },
  { code: 'DOOR.bumpers', appliesTo: 'DOOR', recipeSet: 'v2', lines: [V2('DOOR_BUMPER', 2, 'DOOR')] },
  { code: 'CABINET.glue_pack', appliesTo: 'CABINET', recipeSet: 'v2', lines: [
    V2('GLUE', 1, 'CABINET', { condition: { site: ['BODY'] } }), V2('PACKAGING', 1, 'CABINET', { condition: { site: ['BODY'] } })
  ] }
];

/* ------------------------------ orele „pe tip de corp” (§9.7): cresterile ca date ------------------------------ */
export const HOUR_INCREMENTS_V1: Record<string, number> = {
  PUSH_DOOR: 0.1,            // pe usa cu push (balamale) si pe frontul de colt / clapeta cu push
  APPLIANCE_FRONT: 0.15,     // pe front de electrocasnic
  CAROUSEL: 0.3,
  NICHE_FIXED_SHELF: 0.2,    // pe polita fixa de nisa
  BOTTLE_PULLOUT: 0.3,
  MEDIAN: 0.4,               // pe despartitor
  SLIDING_ADOOR_DOOR: 0.35,  // pe usa ÄDOOR
  SLIDING_SYSTEM: 1.0,       // pe corp cu usi glisante
  GLASS_DOOR: 0.2,           // pe usa de sticla
  HANGING_RAIL: 0.2,         // pe compartiment cu bara
  END_PANEL: 0.3,
  FILLER: 0.2,
  LED: 0.3,
  WORKTOP: 0.3,
  SHELF: 0.15,               // pe polita × compartiment
  DOOR_HINGED: 0.35,         // pe usa batanta (standard / jolly)
  DRAWER_BOX: 0.45,          // pe sertar tandembox
  DRAWER_BALL: 0.6,          // pe sertar cu glisiere
  TALL_OVER_1800: 0.3        // corp peste 1800 mm
};

/* minutele pe operatii: valorile implicite ale motorului vechi (calibrarea pastrata de PO); ultimele cinci sunt ale camerei */
export const OP_MINUTES_DEFAULTS: Record<string, number> = {
  opDemontabilMin: 0.5, opDebitareMin: 2.5, opCant04MinMl: 1, opCant2MinMl: 1.5, opGaurireMin: 2,
  opAsamblareMin: 45, opPanouMin: 15, opAgatatorMin: 4, opPolitaMin: 5, opUsaMin: 20,
  opSertarTandemboxMin: 18, opSertarBileMin: 24, opMedianMin: 20, opBlatMinMl: 18, opCapatMin: 15,
  opLedMin: 20, opBaraMin: 8, opGlisanteMin: 60, opNisaMin: 12, opFlaconMin: 18, opCaruselMin: 18, opSticlaMin: 12,
  opImbinareMin: 30, opCornisaMinMl: 9, opCornisaFixMin: 18, opLedMinMl: 12, opLedFixMin: 30
};

/* procentele implicite ale manoperei B (D-OR-6): alese de PO pe 2026-12-10, varianta „cant cel mult 200 %”.
   Fitul liber pe orele A (scripts/calibreaza-b.mjs, catalog ANONIMIZAT) dadea cantul 1000 % si frontul PAL 0 %;
   setul ales e mai apropiat de cum se gandeste o firma, cu o eroare mai mare fata de ore. Scriptul raporteaza erorile
   ambelor seturi pe aceleasi cazuri (docs/19 §9.8); testul v2-calibration le reface. Punct de plecare aproximativ:
   firma isi pune procentele ei. */
export const DEFAULT_LABOUR_B_PERCENT: Record<LabourBCategory, number> = {
  CARCASS_PAL: 2.0, FRONT_PAL: 1.75, FRONT_MDF: 0.1, GLASS: 0.6, WORKTOP: 0.3, EDGE_BAND: 2.0, HARDWARE: 0.35
};

/* ------------------------------ regulile din setarile vechi ------------------------------
   Singurul loc care citeste `setari`: motorul v2 vede doar regulile. Implicitele sunt cele din motorul vechi,
   loc cu loc (unele difera intre corp si camera; de aceea minutele camerei au chei proprii). */
const num = (v: unknown, implicit = 0): number => {
  const n = v === null || v === undefined || v === '' ? NaN : Number(v);
  return Number.isFinite(n) ? n : implicit;
};

export function rulesFromLegacySettings(setari: Record<string, unknown> = {}): PricingRules {
  const s = setari;
  const eur = num(s.cursEur, 0);
  const moneda = ((s.manoperaMoneda as string) || 'RON') === 'EUR' ? 'EUR' : 'RON';
  const t = num(s.manoperaOra, NaN);
  let rate = NaN;
  if (t >= 0) rate = moneda === 'EUR' ? (eur > 0 ? t * eur : NaN) : t;
  const baza = num(s.adaos, 0);
  const opMinutes: Record<string, number> = {};
  for (const [k, d] of Object.entries(OP_MINUTES_DEFAULTS)) opMinutes[k] = Math.max(0, num(s[k], d));
  return {
    markup: { base: baza, materials: num(s.adaosMateriale, baza), hardware: num(s.adaosFeronerie, baza), labour: num(s.adaosManopera, baza) },
    labourRate: rate,
    labourRateGiven: t >= 0,
    labourRateCurrency: moneda,
    roundingStep: Math.max(0, num(s.rotunjire, 1)),
    vatRate: num(s.tva, 0),
    eurRate: eur,
    eurRateUpdatedAt: typeof s.cursActualizat === 'string' ? s.cursActualizat : null,
    installPercentDefault: num(s.montajProcent, 0.0683),
    sheetThicknessMm: 18,
    frontGapMm: 4,
    stackedGapMm: 3,
    hingesByHeight: [{ maxHeightMm: 900, hinges: 2 }, { maxHeightMm: 1500, hinges: 3 }, { maxHeightMm: 2000, hinges: 4 }, { maxHeightMm: null, hinges: 5 }],
    drawerBoxHeightMm: 150,
    drawerDepthClearanceMm: 30,
    ballSlideLengths: [550, 500, 450, 400, 350, 300, 250],
    boxSystemLengths: [550, 500, 450, 400, 350, 300, 270],
    corniceBandMm: 100,
    slidingMedianReductionMm: 50,
    compartmentMaxMm: num(s.compartimentMax, 900),
    worktopRails: s.traverseSubBlat !== false,
    worktopWholeSheet: s.blatPePlacaIntreaga !== false,
    plinthHeightKitchenMm: num(s.inaltimePlintaBucatarie, NaN) >= 0 ? num(s.inaltimePlintaBucatarie, 120) : null,
    plinthHeightMm: num(s.inaltimePlinta, 100),
    plinthOtherRooms: typeof s.plintaAlteCamere === 'string' ? s.plintaAlteCamere : 'pvc',
    joinery: s.imbinare === 'demontabil' ? 'demontabil' : 'confirmat',
    drawerHeightUnderDoorsMm: Math.max(60, num(s.inaltimeSertarCuUsi, 180)),
    endPanelExtraMm: num(s.adaosPanouCapat, 20),
    fillerMaxMm: num(s.latimeMaxUmplere, 150),
    wasteSheet: num(s.pierderiPal, 0.1397),
    wasteEdge: num(s.pierderiCant, 0.132),
    glassPriceSet: num(s.pretFrontSticla, 482.92),
    glassPriceFallback: 482.92,
    stalePriceDays: num(s.zileVechime, 60),
    labourMode: ((s.manoperaMod as string) || 'corp') === 'operatii' ? 'operatii' : 'corp',
    baseHours: Object.fromEntries(Object.entries(CABINET_TYPE_DEFS).map(([id, d]) => [id, d.oreBaza])),
    baseHoursFallback: 1.2,
    hourIncrements: { ...HOUR_INCREMENTS_V1 },
    opMinutes,
    activityRates: null,
    purchasedServices: [],
    labourB: { percent: { ...DEFAULT_LABOUR_B_PERCENT }, excludeWaste: false, minPerPiece: 0, minPerCabinet: 0 },
    labourPricedBy: 'A',
    team: null,
    sheetPricing: ((s.taxarePlaci as string) || 'procent') === 'placiIntregi' ? 'placiIntregi' : 'procent',
    targetRatioPal: num(s.raportTintaPal, 1.92),
    targetRatioMdf: num(s.raportTintaMdf, 1.58),
    workshopHoursPerDay: Math.max(1, num(s.oreAtelierPeZi, 16)),
    minWorkDays: num(s.zileLucruMin, 3),
    supplyDays: Math.max(0, Math.ceil(num(s.zileAprovizionare, 7))),
    holidays: Array.isArray(s.zileLibere) && s.zileLibere.length ? (s.zileLibere as string[]) : null,
    defaultSheetLengthMm: num(s.lungimePlacaImplicita, 2800),
    nestingMarginMm: num(s.margineNesting, 10),
    kerfMm: num(s.kerf, 4),
    minOffcutMm: num(s.restMinim, 250)
  };
}

/* ------------------------------ adaptorul: catalogul de azi → catalog rezolvat ------------------------------ */
export interface ResolveOptions {
  recipeSet?: 'v1' | 'v2';
  /* false pastreaza comportamentul vechi (articolul inactiv se taxeaza); implicit true (reparatia OR-2) */
  inactiveNotCharged?: boolean;
  roleDefaults?: Record<string, string>;
}

export function resolveLegacyCatalog(cat: LegacyCatalog, opts: ResolveOptions = {}): ResolvedCatalog {
  const recipeSet = opts.recipeSet ?? 'v1';
  const roleDefaults: Record<string, string> = {};
  for (const r of Object.values(PLATFORM_ROLES)) if (!r.autoDefault) roleDefaults[r.role] = r.legacyId;
  Object.assign(roleDefaults, opts.roleDefaults ?? {});
  return {
    catalog: cat,
    roles: PLATFORM_ROLES,
    roleDefaults,
    recipes: recipeSet === 'v2' ? [...RECIPES_V1, ...RECIPES_V2_ADDITIONS, ...RECIPES_FURNITURE] : [...RECIPES_V1, ...RECIPES_FURNITURE],
    rules: rulesFromLegacySettings(cat.setari ?? {}),
    recipeSet,
    inactiveNotCharged: opts.inactiveNotCharged ?? true
  };
}

/* ------------------------------ implicitele pentru firmele noi (D-OR-6, PO 2026-12-10) ------------------------------ */
export const NEW_FIRM_DEFAULTS = {
  hoursSource: 'corp' as const,                 // „Pe tip de corp” (PO)
  team: { people: 2, hoursPerDay: 8, efficiency: 1 },   // = cele 16 ore pe zi de azi (coordonator)
  labourPricedBy: 'A' as const,                 // A si B se calculeaza amandoua; pretul pleaca din A
  labourBPercent: DEFAULT_LABOUR_B_PERCENT,     // alese de PO (D-OR-6, „cant cel mult 200 %”); punct de plecare, nu fitul pe ore
  markupAppliesToLabourB: true,                 // adaosul pe manopera se aplica si lui B (PO)
  stalePriceDays: 90,                           // avertizarea de pret vechi (D-OR-10, PO 2026-12-10)
  recipeSet: 'v2' as const                      // proiectele noi (§9.10)
};

/* regulile unei firme noi: regulile implicite plus valorile D-OR-6 */
export function newFirmRules(): PricingRules {
  const r = rulesFromLegacySettings({});
  return { ...r, team: { ...NEW_FIRM_DEFAULTS.team }, labourPricedBy: NEW_FIRM_DEFAULTS.labourPricedBy, stalePriceDays: NEW_FIRM_DEFAULTS.stalePriceDays };
}
