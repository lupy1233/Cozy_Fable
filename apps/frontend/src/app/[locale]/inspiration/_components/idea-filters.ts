import type { InspirationColor, ItemSystem, Material, RoomType } from '@marketplace/shared';
import { INSPIRATION_ROOM_TYPES } from '@/components/configurator/inspiration-room-types';

// Filtrele Caietului de idei si adresa lor (?type=KITCHEN&colors=WHITE,BLACK): raman dupa Inapoi, dupa reincarcare
// si dupa schimbarea limbii. Firma NU intra niciodata in adresa: uneltele de statistica primesc adresa intreaga,
// iar lib/tracking-config.ts promite ca un identificator de firma nu ajunge la ele.
//
// Din pachetul comun vin doar tipuri: o singura valoare importata ar aduce ~138 kB in pagina publica.

export interface IdeaFilters {
  type: RoomType | null;
  colors: InspirationColor[];
  materials: Material[];
  systems: ItemSystem[];
}

export const NO_FILTERS: IdeaFilters = { type: null, colors: [], materials: [], systems: [] };

export const ROOM_FILTERS = INSPIRATION_ROOM_TYPES;
export const MATERIAL_FILTERS: Material[] = ['PAL', 'MDF_INFOLIAT', 'MDF_VOPSIT', 'MDF_FURNIR', 'LEMN_MASIV'];
export const SYSTEM_FILTERS: ItemSystem[] = ['MANER', 'PUSH', 'GOLA', 'AVENTOS', 'GLISANTE'];

// esantionul fiecarei culori; Record = o culoare noua in pachetul comun nu poate lipsi de aici
export const COLOR_SWATCH: Record<InspirationColor, string> = {
  WHITE: '#f6f3ec',
  BLACK: '#26221d',
  GRAY: '#9a968e',
  BEIGE: '#dbc9ab',
  BROWN: '#7a5638',
  NATURAL_WOOD: '#c49a66',
  GREEN: '#7d9276',
  BLUE: '#66809c',
  RED: '#a84e3f',
  YELLOW: '#d9a53b',
  MULTICOLOR: 'conic-gradient(#a84e3f 0 25%, #d9a53b 25% 50%, #7d9276 50% 75%, #66809c 75% 100%)',
};
export const COLOR_FILTERS = Object.keys(COLOR_SWATCH) as InspirationColor[];

// linkurile vechi (?type=kitchen, litere mici) raman bune
const LEGACY_TYPE: Record<string, RoomType> = {
  kitchen: 'KITCHEN',
  living: 'LIVING',
  bedroom: 'BEDROOM',
  dressing: 'DRESSING',
  office: 'OFFICE',
};

const listOf = <T extends string>(raw: string | null, known: readonly T[]): T[] => {
  const asked = (raw ?? '').split(',');
  return known.filter((v) => asked.includes(v));
};

export function readFilters(params: { get(name: string): string | null }): IdeaFilters {
  const type = params.get('type') ?? '';
  return {
    type: LEGACY_TYPE[type] ?? ROOM_FILTERS.find((r) => r === type) ?? null,
    colors: listOf(params.get('colors'), COLOR_FILTERS),
    materials: listOf(params.get('materials'), MATERIAL_FILTERS),
    systems: listOf(params.get('systems'), SYSTEM_FILTERS),
  };
}

/** partea de dupa cale: '' sau '?type=…&colors=…' */
export function writeFilters(f: IdeaFilters): string {
  const parts = [
    f.type && `type=${f.type}`,
    f.colors.length > 0 && `colors=${f.colors.join(',')}`,
    f.materials.length > 0 && `materials=${f.materials.join(',')}`,
    f.systems.length > 0 && `systems=${f.systems.join(',')}`,
  ].filter(Boolean);
  return parts.length > 0 ? `?${parts.join('&')}` : '';
}

/** cate sunt alese in afara camerei (camera se vede mereu in randul de poze) */
export const chosenCount = (f: IdeaFilters) => f.colors.length + f.materials.length + f.systems.length;

/** „Bucatarie”, „BUCĂTĂRIE” si „bucătărie” sunt acelasi cuvant */
export const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** numele scurt al unei camere: „Hol / Intrare” → „Hol” */
export const shortRoom = (label: string) => label.split(' / ')[0];
