// Registrul de imagini pentru cardurile configuratorului: fiecare raspuns are imaginea lui, redari 3D din aceeasi familie.
// Rezolvare: harta camerei (roomType.stepId.optionValue) → harta comuna per valoare (materiale, sisteme de deschidere,
// valabile in orice camera) → null (iconul lucide de rezerva).
// Desenele din linii au ramas doar in formularele vechi (inghetate), la raspunsuri care nu se mai pun azi: ./old-drawings.
import type { RoomType } from '@marketplace/shared';
import { IlluNo, IlluYes, type IllustrationProps } from './common';
import {
  IlluBookcaseBase,
  IlluBookcaseGlass,
  IlluBookcaseOpen,
  IlluLayoutParallel,
  IlluNightstandDrawers,
  IlluNightstandOpenShelf,
  IlluNightstandSuspended,
  IlluShelfAbove,
  IlluShoeSlim,
  IlluShoeStandard,
  IlluShoeWithSeat,
  IlluTableRect,
  IlluToCeiling,
  IlluTvLowUnit,
  IlluTvMediaWall,
  IlluUpholsteredSeat,
} from './old-drawings';
import { optionPhoto } from './option-photo';
import {
  PhotoAltMaterial,
  PhotoAventos,
  PhotoGola,
  PhotoLemnMasiv,
  PhotoManer,
  PhotoMdfFurnir,
  PhotoMdfInfoliat,
  PhotoMdfVopsit,
  PhotoPal,
  PhotoPush,
} from './photo';
import { SHOWROOM_ATLASES, showroomPhoto, type ShowroomConcept } from './showroom-atlas';

export type Illustration = React.ComponentType<IllustrationProps>;

type StepMap = Record<string, Record<string, Illustration>>;

/** celulele din atlase; aceeasi piesa e peste tot aceeasi componenta */
export const SHOWROOM = Object.fromEntries(
  Object.values(SHOWROOM_ATLASES).flatMap((concepts) => concepts.map((concept) => [concept, showroomPhoto(concept)])),
) as Record<ShowroomConcept, Illustration>;

const showroom = (concepts: Record<string, ShowroomConcept>): Record<string, Illustration> =>
  Object.fromEntries(Object.entries(concepts).map(([value, concept]) => [value, SHOWROOM[concept]]));

const optionPhotos = (concepts: Record<string, string>): Record<string, Illustration> =>
  Object.fromEntries(Object.entries(concepts).map(([value, concept]) => [value, optionPhoto(concept)]));

const WARDROBE_DOORS = optionPhotos({ SLIDING: 'sliding-doors', HINGED: 'wardrobe-hinged' });
const MATTRESSES = optionPhotos({ S_90: 'mattress-90', D_120: 'mattress-120', M_140: 'mattress-140', Q_160: 'mattress-160', K_180: 'mattress-180', CUSTOM: 'mattress-custom' });
const DESK_SHAPES = optionPhotos({ STRAIGHT: 'desk-straight', L_SHAPE: 'desk-l', U_SHAPE: 'desk-u' });
const VENTILATION = optionPhotos({ WINDOW: 'ventilation-window', FAN: 'ventilation-fan', NONE: 'ventilation-none' });
const LED = optionPhoto('wardrobe-led');
// etapa 10 (dormitor v4): interiorul dulapului = aceleasi module ca dressingul
const WARDROBE_INTERIOR: Record<string, Illustration> = {
  ...showroom({ HANGING_RODS: 'hanging-rod', SHELVES: 'open-shelves', DRAWERS: 'dresser', SHOE_RACK: 'shoe-rack', ACCESSORIES: 'wardrobe-accessories' }),
  LED_LIGHTING: LED,
};
const BED_STORAGE = { ...showroom({ NONE: 'bed', LIFT_UP: 'bed-lift-up' }), ...optionPhotos({ DRAWERS: 'bed-side-drawers' }) };
const NIGHTSTANDS_COUNT = { ...showroom({ ONE: 'nightstand' }), ...optionPhotos({ TWO: 'nightstands-pair' }) };

// Imaginile de forma depind de camera: aceeasi litera L nu inseamna acelasi mobilier. Valorile generice (INSET, FRONT, …)
// stau doar aici, nu in COMMON_BY_VALUE (coliziuni intre camere).
export const ROOM_PICTURES: Partial<Record<RoomType, StepMap>> = {
  KITCHEN: {
    // PARALLEL: doar in cererile v1 deja publicate
    layout: { ...optionPhotos({ STRAIGHT: 'kitchen-layout-straight', L_SHAPE: 'kitchen-layout-l', U_SHAPE: 'kitchen-layout-u' }), PARALLEL: IlluLayoutParallel },
    // boolean insula: vizualul pentru cardul-comutator (valoarea 'YES')
    hasIsland: showroom({ YES: 'island' }),
    // la corpurile suspendate usa pe pistoane doar se ridica (PO 2026-12-30)
    openingSystemsWall: optionPhotos({ PISTONS: 'front-pistons-up' }),
    cabinetZones: showroom({ BASE_UNITS: 'base-cabinet', WALL_UNITS: 'wall-cabinet', TALL_PANTRY: 'tall-pantry', ISLAND_UNITS: 'island' }),
    // v1 (FROZEN): LAMINATE / WOOD; v2: PAL / HPL / QUARTZ / GRANITE
    countertop: optionPhotos({
      LAMINATE: 'countertop-pal',
      PAL: 'countertop-pal',
      HPL: 'countertop-hpl',
      QUARTZ: 'countertop-quartz',
      GRANITE: 'countertop-granite',
      WOOD: 'countertop-wood',
    }),
    appliances: showroom({ OVEN: 'oven', HOB: 'hob', HOOD: 'hood', DISHWASHER: 'dishwasher', FRIDGE: 'fridge', MICROWAVE: 'microwave' }),
    // etapa 10 (v5): corpuri suspendate da / nu, chiuveta, frigiderul
    wallCabinets: optionPhotos({ WALL_CABINETS: 'kitchen-layout-straight', NO_WALL_CABINETS: 'kitchen-no-wall-cabinets' }),
    sinkMounting: optionPhotos({ INSET: 'sink-inset', UNDERMOUNT: 'sink-undermount' }),
    sinkMaterial: optionPhotos({ STAINLESS: 'sink-stainless', COMPOSITE: 'sink-composite', CERAMIC: 'sink-ceramic' }),
    fridgeType: optionPhotos({ BUILT_IN: 'fridge-built-in', FREESTANDING: 'fridge-freestanding' }),
  },
  BATHROOM: {
    piecesNeeded: showroom({ VANITY_UNIT: 'vanity-sink', MIRROR_CABINET: 'mirror-cabinet', TALL_STORAGE: 'tall-bath-storage' }),
    ventilation: VENTILATION,
    // etapa 10 (v4): lavoarul (ecranul piece:VANITY_UNIT:details)
    basinType: optionPhotos({ COUNTERTOP_BASIN: 'basin-on-top', INSET_BASIN: 'basin-inset', INTEGRATED_BASIN: 'basin-integrated' }),
    basinSupply: optionPhotos({ CLIENT: 'supply-client', FIRM: 'supply-firm' }),
  },
  DRESSING: {
    layout: optionPhotos({ LINEAR: 'dressing-layout-linear', L_SHAPE: 'dressing-layout-l', U_SHAPE: 'dressing-layout-u', WALK_IN: 'dressing-layout-walk-in' }),
    doorType: { ...WARDROBE_DOORS, ...optionPhotos({ OPEN: 'wardrobe-open' }) },
    // v3: LED-ul e modul interior, nu intrebare separata
    interiorModules: WARDROBE_INTERIOR,
    // v1 / v2 (FROZEN): intrebarea separata de iluminare
    lighting: { YES: LED },
  },
  LIVING: {
    piecesNeeded: {
      ...showroom({ TV_UNIT: 'tv-unit', BOOKSHELF: 'bookcase', DISPLAY_CABINET: 'glass-display', COFFEE_TABLE: 'coffee-table' }),
      ...optionPhotos({ WALL_SHELVES: 'wall-shelves' }),
      OTHER: PhotoAltMaterial,
    },
    tvStyle: optionPhotos({ FLOATING: 'tv-floating', ON_FLOOR: 'tv-on-floor', COMPLEX_UNIT: 'tv-complex' }),
    // v1 / v2 (FROZEN): intrebarea comuna pe camera
    ledLighting: showroom({ YES: 'led-shelf' }),
    // v3: LED per corp — vizualul piesei pe fiecare optiune
    ledPieces: { ...showroom({ TV_UNIT: 'tv-unit', BOOKSHELF: 'bookcase', DISPLAY_CABINET: 'glass-display' }), ...optionPhotos({ WALL_SHELVES: 'wall-shelves' }) },
  },
  BEDROOM: {
    piecesNeeded: showroom({ WARDROBE: 'wardrobe', BED_FRAME: 'bed', NIGHTSTANDS: 'nightstand', DRESSER: 'dresser', TV_UNIT: 'tv-unit', VANITY: 'vanity-table' }),
    wardrobeDoorType: WARDROBE_DOORS,
    bedSize: MATTRESSES,
    // etapa 10 (v4): lungimea saltelei, stofa patului tapitat, interiorul dulapului
    bedLength: optionPhotos({ L_200: 'mattress-length-200', L_190: 'mattress-length-190' }),
    bedFabric: optionPhotos({ WOVEN: 'fabric-woven', BOUCLE: 'fabric-boucle', VELVET: 'fabric-velvet' }),
    wardrobeInterior: WARDROBE_INTERIOR,
    bedStorage: BED_STORAGE,
    bedUpholstered: showroom({ YES: 'upholstered-bed' }),
    nightstandsCount: NIGHTSTANDS_COUNT,
  },
  OFFICE: {
    piecesNeeded: { ...showroom({ DESK: 'desk', BOOKSHELF: 'bookcase', STORAGE: 'closed-cabinet' }), ...optionPhotos({ WALL_SHELVES: 'wall-shelves' }) },
    deskShape: DESK_SHAPES,
  },
  HALLWAY: {
    piecesNeeded: showroom({ SHOE_CABINET: 'shoe-cabinet', COAT_UNIT: 'coat-unit', WARDROBE: 'wardrobe', BENCH: 'bench', MIRROR: 'mirror-shelf' }),
    // etapa 6: holul v2 intreaba tipul usilor dulapului, ca dormitorul
    wardrobeDoorType: WARDROBE_DOORS,
    // etapa 10 (v3): latimea holului
    hallWidth: optionPhotos({ NARROW: 'hall-narrow', WIDE: 'hall-wide' }),
  },
  LAUNDRY: {
    applianceSetup: showroom({ WASHER_ONLY: 'washer', STACKED: 'stacked-washer-dryer', SIDE_BY_SIDE: 'side-by-side-washer-dryer' }),
    // etapa 10 (v4): incarcarea masinii de spalat
    washerLoading: optionPhotos({ FRONT: 'washer-front', TOP: 'washer-top' }),
    piecesNeeded: {
      ...optionPhotos({ APPLIANCE_HOUSING: 'laundry-appliance-housing', COUNTERTOP: 'laundry-worktop', SINK_UNIT: 'laundry-sink-unit' }),
      ...showroom({ STORAGE: 'closed-cabinet' }),
    },
    ventilation: VENTILATION,
  },
  PANTRY: {
    wallsUsed: optionPhotos({ ONE_WALL: 'pantry-layout-one-wall', L_SHAPE: 'pantry-layout-l', U_SHAPE: 'pantry-layout-u' }),
    storageStyle: showroom({ OPEN_SHELVES: 'open-shelves', CLOSED_CABINETS: 'closed-cabinet', MIXED: 'mixed-storage' }),
  },
  BALCONY: {
    enclosed: optionPhotos({ ENCLOSED: 'balcony-enclosed', OPEN: 'balcony-open' }),
    piecesNeeded: { ...showroom({ STORAGE_BENCH: 'storage-bench', TALL_CABINET: 'wardrobe', SHELVES: 'open-shelves' }), ...optionPhotos({ WORKTOP: 'balcony-worktop' }) },
  },

  // --- piesele ghidate ---
  PIECE_WARDROBE: {
    doorType: WARDROBE_DOORS,
    toCeiling: { YES: IlluToCeiling },
    interiorModules: showroom({ HANGING_RODS: 'hanging-rod', SHELVES: 'open-shelves', DRAWERS: 'dresser', SHOE_RACK: 'shoe-rack' }),
  },
  PIECE_TV_UNIT: {
    style: { LOW_UNIT: IlluTvLowUnit, MEDIA_WALL: IlluTvMediaWall },
    tvSetup: optionPhotos({ TV_ON_WALL: 'tv-floating', TV_ON_UNIT: 'tv-on-floor', UNDECIDED: 'firm-decides' }),
  },
  PIECE_BOOKCASE: {
    style: { OPEN: IlluBookcaseOpen, BASE_CABINETS: IlluBookcaseBase, GLASS_DOORS: IlluBookcaseGlass },
    toCeiling: { YES: IlluToCeiling },
  },
  PIECE_DESK: {
    shape: DESK_SHAPES,
    cableManagement: showroom({ YES: 'desk-cable-port' }),
    storage: { ...showroom({ DRAWER_UNIT: 'drawer-pedestal' }), SHELF_ABOVE: IlluShelfAbove },
  },
  PIECE_BED: {
    bedSize: MATTRESSES,
    upholstered: showroom({ YES: 'upholstered-bed' }),
    storage: BED_STORAGE,
  },
  PIECE_DRESSER: { configuration: showroom({ DRAWERS_ONLY: 'dresser', MIXED: 'mixed-storage', DOORS_ONLY: 'closed-cabinet' }) },
  PIECE_TABLE: {
    tableType: showroom({ DINING: 'dining-table', COFFEE: 'coffee-table', CONSOLE: 'console-table' }),
    shape: { RECTANGULAR: IlluTableRect, ...showroom({ ROUND: 'round-table', EXTENDABLE: 'extendable-table' }) },
  },
  PIECE_SHOE_CABINET: { style: { SLIM_TILT: IlluShoeSlim, STANDARD: IlluShoeStandard, WITH_SEAT: IlluShoeWithSeat } },
  PIECE_NIGHTSTAND: {
    style: { DRAWERS: IlluNightstandDrawers, OPEN_SHELF: IlluNightstandOpenShelf, SUSPENDED: IlluNightstandSuspended },
    count: NIGHTSTANDS_COUNT,
  },
  PIECE_BENCH: {
    style: showroom({ WITH_STORAGE: 'storage-bench', WITH_SHOE_SPACE: 'shoe-bench', SIMPLE: 'bench' }),
    upholsteredSeat: { YES: IlluUpholsteredSeat },
  },
};

// Valori comune in orice camera / step (materiale si sisteme de deschidere).
// Redari foto 3D (PO 2026-07-31); MDF generic si BUTON_PRESIUNE apar doar in
// flow-urile legacy v1 si refolosesc redarea cea mai apropiata.
const COMMON_BY_VALUE: Record<string, Illustration> = {
  PAL: PhotoPal,
  MDF: PhotoMdfVopsit,
  MDF_INFOLIAT: PhotoMdfInfoliat,
  MDF_VOPSIT: PhotoMdfVopsit,
  MDF_FURNIR: PhotoMdfFurnir,
  LEMN_MASIV: PhotoLemnMasiv,
  ALTUL: PhotoAltMaterial,
  PUSH: PhotoPush,
  BUTON_PRESIUNE: PhotoPush,
  MANER: PhotoManer,
  GOLA: PhotoGola,
  AVENTOS: PhotoAventos,
  // etapa 6 — valorile speciale din seturile noi (finish-sets.ts); prefixele
  // MIRROR_ / WORKTOP_ nu se ciocnesc cu valorile blatului de bucatarie
  MIRROR_FRAME_WOOD: PhotoLemnMasiv,
  MIRROR_FRAME_MDF: PhotoMdfVopsit,
  ...optionPhotos({
    PISTONS: 'front-pistons',
    MDF_INTEGRAL: 'material-mdf-integral',
    GLISANTE: 'sliding-doors',
    FIRM_DECIDES: 'firm-decides',
    NO_FRONTS: 'cabinet-no-fronts',
    MIRROR_FRAMELESS: 'mirror-frameless',
    MIRROR_FRAME_METAL: 'mirror-frame-metal',
    WORKTOP_PAL_POSTFORMED: 'countertop-pal',
    WORKTOP_HPL: 'countertop-hpl',
    WORKTOP_HPL_COMPACT: 'countertop-hpl-compact',
    WORKTOP_QUARTZ: 'countertop-quartz',
    WORKTOP_SOLID_WOOD: 'countertop-wood',
  }),
};

export function getIllustration(roomType: RoomType, stepId: string, optionValue: string): Illustration | null {
  return ROOM_PICTURES[roomType]?.[stepId]?.[optionValue] ?? COMMON_BY_VALUE[optionValue] ?? null;
}

// Vizualuri pentru cardurile boolean (da / nu).
export const BOOLEAN_ILLUSTRATIONS = { yes: IlluYes, no: IlluNo };
