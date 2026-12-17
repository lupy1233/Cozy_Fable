/* OR-P (D-OR-32): piesele fara corp — patul, masa, banca, taburetul si oglinda (din placi, calculate de motor) si produsele
   cumparate (canapea, fotoliu, taburet tapitat, lavoar, orice produs din catalog). Stau langa cele 43 de tipuri generate din
   motorul vechi (cabinet-types.data.ts ramane neatins); cabinet-types.ts le uneste. Dimensiunile de pornire vin din
   configuratorul de pe site (packages/shared/src/questionnaire/piece3d), unde exista, in mm. */
import type { CabinetTypeDef } from './types';

/* formele noi; nu au carcasa (fara soclu, plinta, panouri de capat, LED, blat) */
export const FURNITURE_SHAPES = ['pat', 'masa_libera', 'banca', 'taburet', 'oglinda', 'produs'] as const;
export type FurnitureShape = (typeof FURNITURE_SHAPES)[number];
export const isFurnitureShape = (forma: unknown): forma is FurnitureShape => typeof forma === 'string' && (FURNITURE_SHAPES as readonly string[]).includes(forma);

/* valorile campului `piesa` de pe corp (aceleasi ca in configurator, ca importul din OR-5a sa fie unu la unu) */
export const BED_STORAGES = ['NONE', 'LIFT_UP', 'DRAWERS'] as const;
export const BED_BASES = ['LAMELE', 'SOMIERA'] as const;
export const TABLE_SHAPES = ['RECTANGULAR', 'ROUND', 'EXTENDABLE'] as const;
export const BENCH_STYLES = ['SIMPLE', 'WITH_STORAGE', 'WITH_SHOE_SPACE'] as const;
export const FURNITURE_LEGS_MIN = 3;
export const FURNITURE_LEGS_MAX = 8;
export const INSTALL_HOURS_MAX = 24;

const tip = (d: Omit<CabinetTypeDef, 'campuri' | 'optiuni'> & Partial<Pick<CabinetTypeDef, 'campuri' | 'optiuni'>>): CabinetTypeDef =>
  ({ campuri: [], optiuni: [], ...d });

export const FURNITURE_TYPE_DEFS: Record<string, CabinetTypeDef> = {
  mob_pat: tip({
    nume: 'Pat', camera: 'dormitor', emoji: '🛏️', forma: 'pat',
    descriere: 'Pat din plăci: cadru, tăblie, lamele sau somieră, opțional ladă sau sertare',
    dims: { latime: 1730, inaltime: 1000, adancime: 2200 },
    implicite: { piesa: { depozitare: 'NONE', tablie: true, baza: 'LAMELE', tapitat: false } },
    oreBaza: 2.5
  }),
  mob_masa: tip({
    nume: 'Masă', camera: 'living', emoji: '🍽️', forma: 'masa_libera',
    descriere: 'Masă: blat, ramă și picioare din catalog',
    dims: { latime: 1400, inaltime: 750, adancime: 800 },
    implicite: { piesa: { forma: 'RECTANGULAR', rama: true, picioare: 4 } },
    oreBaza: 1.5
  }),
  mob_banca: tip({
    nume: 'Bancă', camera: 'hol', emoji: '🪑', forma: 'banca',
    descriere: 'Bancă din plăci, opțional cu ladă sau loc de pantofi',
    dims: { latime: 1200, inaltime: 450, adancime: 400 },
    implicite: { piesa: { stil: 'SIMPLE', tapitat: false } },
    oreBaza: 1
  }),
  mob_taburet: tip({
    nume: 'Taburet din lemn', camera: 'living', emoji: '🪑', forma: 'taburet',
    descriere: 'Taburet: șezut din placă, ramă și picioare din catalog',
    dims: { latime: 400, inaltime: 450, adancime: 400 },
    implicite: { piesa: { rama: true, picioare: 4 } },
    oreBaza: 0.5
  }),
  mob_oglinda: tip({
    nume: 'Oglindă', camera: 'hol', emoji: '🪞', forma: 'oglinda',
    descriere: 'Oglindă la m², cu ramă opțională și prindere pe perete',
    dims: { latime: 600, inaltime: 900, adancime: 25 },
    implicite: { piesa: { rama: true } },
    oreBaza: 0.5
  }),
  prod_canapea: tip({
    nume: 'Canapea', camera: 'living', emoji: '🛋️', forma: 'produs',
    descriere: 'Produs cumpărat, din catalogul firmei',
    dims: { latime: 2200, inaltime: 850, adancime: 950 },
    implicite: {}, oreBaza: 0, rolProdus: 'PRODUCT_SOFA', oreMontaj: 0.5
  }),
  prod_fotoliu: tip({
    nume: 'Fotoliu', camera: 'living', emoji: '🛋️', forma: 'produs',
    descriere: 'Produs cumpărat, din catalogul firmei',
    dims: { latime: 900, inaltime: 850, adancime: 900 },
    implicite: {}, oreBaza: 0, rolProdus: 'PRODUCT_ARMCHAIR', oreMontaj: 0.25
  }),
  prod_taburet_tapitat: tip({
    nume: 'Taburet tapițat', camera: 'living', emoji: '🛋️', forma: 'produs',
    descriere: 'Produs cumpărat, din catalogul firmei',
    dims: { latime: 800, inaltime: 430, adancime: 600 },
    implicite: {}, oreBaza: 0, rolProdus: 'PRODUCT_OTTOMAN', oreMontaj: 0.25
  }),
  prod_lavoar: tip({
    nume: 'Lavoar', camera: 'baie', emoji: '🚰', forma: 'produs',
    descriere: 'Produs cumpărat, din catalogul firmei',
    dims: { latime: 600, inaltime: 150, adancime: 450 },
    implicite: {}, oreBaza: 0, rolProdus: 'PRODUCT_WASHBASIN', oreMontaj: 1
  }),
  prod_catalog: tip({
    nume: 'Produs din catalog', camera: null, emoji: '📦', forma: 'produs',
    descriere: 'Orice produs revândut, ales din catalogul firmei',
    dims: { latime: 1000, inaltime: 1000, adancime: 1000 },
    implicite: {}, oreBaza: 0, oreMontaj: 0.5
  })
};
