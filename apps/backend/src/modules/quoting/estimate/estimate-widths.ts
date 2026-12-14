import type { RoomType } from '@marketplace/shared';

/* OR-8a (docs/20 §OR-8, livrabilul 1, „Celelalte camere”) — latimile cerute in formular → tipul corpului din motor.
   Cheia = id-ul slotului `countsTowardLinear` din pasul de dimensiuni; id-urile sunt stabile intre versiunile unui flux
   (o versiune noua cu un slot nou trebuie adaugata aici: testul estimate-widths.spec.ts trece prin toate versiunile din
   FLOW_REGISTRY si pica pe un slot nemapat si netrecut in UNMAPPED_SLOTS). */

export interface WidthTarget {
  /** tipul corpului (CABINET_TYPES) */
  tip: string;
  /** piesa dintr-o bucata (birou, masa, banca, oglinda): nu se imparte in module de 900 mm */
  single?: boolean;
  /** tipul ales e doar cel mai apropiat de piesa ceruta (semnul NEAR_TYPE) */
  near?: boolean;
  /** inaltimea piesei (mm), cand tipul are alta inaltime decat piesa ceruta */
  heightMm?: number;
}

export interface RoomWidthTable {
  /** tipul camerei de ofertare (tipurile motorului) */
  roomKind: string;
  /** camara / spalatoria / balconul: camera cea mai apropiata (semnul NEAR_TYPE pe camera) */
  nearRoom?: boolean;
  /** laturile se impart pe modulele compozitiei de dressing, nu pe un singur tip */
  dressingRuns?: readonly string[];
  slots: Readonly<Record<string, WidthTarget>>;
}

/** latimea maxima a unui modul (docs/20: „in module de cel mult 900 mm”) */
export const WIDTH_MODULE_MAX_MM = 900;

export const ROOM_WIDTHS: Partial<Record<RoomType, RoomWidthTable>> = {
  BEDROOM: {
    roomKind: 'dormitor',
    slots: {
      spaceWidth: { tip: 'dor_dulap', near: true }, // v1: peretele de mobilat, fara piese
      wardrobeWidth: { tip: 'dor_dulap' },
      dresserWidth: { tip: 'dor_comoda' },
      tvUnitWidth: { tip: 'liv_comoda_tv' },
      vanityWidth: { tip: 'dor_comoda', near: true }, // masa de machiaj
      nightstandWidth: { tip: 'dor_noptiera' },
    },
  },
  LIVING: {
    roomKind: 'living',
    slots: {
      wallWidth: { tip: 'liv_biblioteca', near: true }, // v1: peretele de mobilat
      tvUnitWidth: { tip: 'liv_comoda_tv' },
      bookshelfWidth: { tip: 'liv_biblioteca' },
      displayWidth: { tip: 'liv_vitrina' },
      coffeeTableLength: { tip: 'mob_masa', single: true, near: true, heightMm: 450 },
      shelvesTotal: { tip: 'raft', near: true },
      otherWidth: { tip: 'corp_baza', near: true },
    },
  },
  OFFICE: {
    roomKind: 'birou',
    slots: {
      spaceWidth: { tip: 'bir_etajera', near: true }, // v1: peretele de mobilat
      deskWidthA: { tip: 'bir_birou', single: true },
      deskWidthB: { tip: 'bir_birou', single: true },
      deskWidthC: { tip: 'bir_birou', single: true },
      bookshelfWidth: { tip: 'liv_biblioteca' },
      storageWidth: { tip: 'corp_baza', near: true },
      shelvesTotal: { tip: 'bir_etajera' },
    },
  },
  BATHROOM: {
    roomKind: 'baie',
    slots: {
      vanityWidth: { tip: 'bai_masca' },
      mirrorWidth: { tip: 'bai_oglinda' },
      tallStorageWidth: { tip: 'bai_coloana' },
    },
  },
  HALLWAY: {
    roomKind: 'hol',
    slots: {
      shoeCabinetWidth: { tip: 'hol_pantofar' },
      coatUnitWidth: { tip: 'hol_cuier' },
      wardrobeWidth: { tip: 'hol_dulap' },
      benchWidth: { tip: 'mob_banca', single: true },
      mirrorWidth: { tip: 'mob_oglinda', single: true },
    },
  },
  DRESSING: {
    roomKind: 'dressing',
    dressingRuns: ['runA', 'runB', 'runC'],
    slots: {},
  },
  PANTRY: {
    roomKind: 'bucatarie',
    nearRoom: true,
    slots: {
      runA: { tip: 'raft', near: true }, // v1–v3: peretii camarei, cu rafturi
      runB: { tip: 'raft', near: true },
      runC: { tip: 'raft', near: true },
      shelvesWidth: { tip: 'raft' },
      cabinetsWidth: { tip: 'dulap' },
    },
  },
  LAUNDRY: {
    roomKind: 'baie',
    nearRoom: true,
    slots: {
      runA: { tip: 'corp_baza', near: true }, // v1–v3: latura spalatoriei
      runB: { tip: 'corp_baza', near: true },
      runC: { tip: 'corp_baza', near: true },
      storageWidth: { tip: 'dulap' },
      countertopWidth: { tip: 'corp_baza' },
      sinkUnitWidth: { tip: 'bai_masca' },
      applianceHousingWidth: { tip: 'dulap', near: true }, // coloana pentru masina de spalat / uscator
    },
  },
  BALCONY: {
    roomKind: 'living',
    nearRoom: true,
    slots: {
      balconyLength: { tip: 'corp_baza', near: true }, // v1–v3: lungimea balconului (data marimea)
      storageBenchWidth: { tip: 'mob_banca', single: true, near: true },
      tallCabinetWidth: { tip: 'dulap' },
      worktopWidth: { tip: 'corp_baza' },
      shelvesWidth: { tip: 'raft' },
    },
  },
  // piesele ghidate vechi (fara configurator 3D): latimea ceruta → tipul piesei
  PIECE_WARDROBE: { roomKind: 'dormitor', slots: { width: { tip: 'dor_dulap' } } },
  PIECE_TV_UNIT: { roomKind: 'living', slots: { width: { tip: 'liv_comoda_tv' } } },
  PIECE_BOOKCASE: { roomKind: 'living', slots: { width: { tip: 'liv_biblioteca' } } },
  PIECE_DESK: { roomKind: 'birou', slots: { widthA: { tip: 'bir_birou', single: true }, widthB: { tip: 'bir_birou', single: true } } },
  PIECE_DRESSER: { roomKind: 'dormitor', slots: { width: { tip: 'dor_comoda' } } },
  PIECE_NIGHTSTAND: { roomKind: 'dormitor', slots: { width: { tip: 'dor_noptiera' } } },
  PIECE_SHOE_CABINET: { roomKind: 'hol', slots: { width: { tip: 'hol_pantofar' } } },
  PIECE_TABLE: { roomKind: 'living', slots: { diameter: { tip: 'mob_masa', single: true }, length: { tip: 'mob_masa', single: true } } },
  PIECE_BENCH: { roomKind: 'hol', slots: { width: { tip: 'mob_banca', single: true } } },
};

/** Sloturile liniare care nu dau corpuri prin tabel (bucataria are compozitia ei). Testul le cere explicit. */
export const UNMAPPED_SLOTS: Partial<Record<RoomType, readonly string[]>> = {
  KITCHEN: ['runA', 'runB', 'runC', 'islandLength'],
};
