/* Tipurile de corp pentru motorul v2: datele generate (cabinet-types.data.ts) si ajutoarele de cautare,
   portate din src/legacy/tipuri-corpuri.js (aceeasi logica; v2 nu importa motorul vechi). */
import {
  CABINET_TYPE_DEFS as GENERATED_TYPE_DEFS, DEFAULT_OPTIONS, DRAWER_OPTIONS, JOINERY_OPTIONS, OPENING_OPTIONS, POSITION_OPTIONS, ROOM_TYPE_DEFS, SOCLE_OPTIONS,
} from './cabinet-types.data';
import { FURNITURE_TYPE_DEFS, isFurnitureShape } from './furniture-types';
import type { CabinetTypeDef } from './types';

/* OR-P: cele 43 de tipuri generate + piesele fara corp (furniture-types.ts); datele generate raman neatinse */
export const CABINET_TYPE_DEFS: Record<string, CabinetTypeDef> = { ...GENERATED_TYPE_DEFS, ...FURNITURE_TYPE_DEFS };
export { DEFAULT_OPTIONS, POSITION_OPTIONS, ROOM_TYPE_DEFS };

/* cautare sigura: cheile mostenite din Object.prototype nu sunt tipuri */
export const isCabinetType = (id: unknown): id is string => typeof id === 'string' && Object.hasOwn(CABINET_TYPE_DEFS, id);
export const cabinetTypeDef = (id: unknown): CabinetTypeDef | null => (isCabinetType(id) ? CABINET_TYPE_DEFS[id] : null);

/* optiunile pe care le poate primi un tip: ale lui plus pozitia in camera (doar corpurile cu carcasa) */
export function allowedOptions(id: unknown): string[] {
  const def = cabinetTypeDef(id);
  if (!def) return [];
  const proprii = def.optiuni || [];
  const cuPozitie = !['panou', 'masa', 'front'].includes(def.forma) && !isFurnitureShape(def.forma);
  return cuPozitie ? [...proprii, ...POSITION_OPTIONS] : [...proprii];
}

const ENUMS: Record<string, Record<string, unknown>> = {
  deschidere: OPENING_OPTIONS, tipSertar: DRAWER_OPTIONS, soclu: SOCLE_OPTIONS, imbinare: JOINERY_OPTIONS,
};

/* curata optiunile unui corp pentru tipul dat (aceeasi regula ca in motorul vechi) */
export function cleanOptions(tip: unknown, optiuni: Record<string, unknown> = {}): Record<string, unknown> {
  const def = cabinetTypeDef(tip);
  if (!def) return { ...optiuni };
  const permise = new Set(allowedOptions(tip));
  const imp = def.implicite || {};
  const rez: Record<string, unknown> = {};
  for (const k of Object.keys(DEFAULT_OPTIONS)) {
    const implicit = k in imp ? imp[k] : DEFAULT_OPTIONS[k];
    if (!permise.has(k)) { rez[k] = implicit; continue; }
    const v = optiuni[k];
    if (v === undefined || v === null || v === '') { rez[k] = implicit; continue; }
    const e = ENUMS[k];
    if (e && !Object.hasOwn(e, v as string)) { rez[k] = implicit; continue; }
    rez[k] = v;
  }
  return rez;
}
