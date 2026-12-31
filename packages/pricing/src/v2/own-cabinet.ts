/* Corpul NOU dupa regulile firmei (docs/23 §11): cotele, numarul de usi, cutia sertarului si plinta. Se aplica doar cand corpul se
   adauga in proiect; corpurile puse deja raman cum sunt. Aceeasi functie pentru editor, asistentul AI si importul din cerere. */
import { CABINET_TYPE_DEFS } from './cabinet-types.data';
import { BOOK_TYPES, columnHeight, compartmentsFor, type ConstructionRules } from './construction';

type SizeKey = keyof ConstructionRules['sizes'];
const DEPTHS: Readonly<Record<string, SizeKey>> = {
  buc_baza: 'baseD', buc_sertare: 'baseD', buc_chiuveta: 'baseD', buc_colt: 'baseD', buc_jolly: 'baseD', buc_corp_cuptor: 'baseD',
  buc_suspendat: 'wallD', buc_suspendat_clapeta: 'wallD', buc_hota: 'wallD', corp_suspendat: 'wallD',
  buc_coloana: 'tallD', buc_coloana_sertar: 'tallD', buc_coloana_frigider: 'tallD',
  dor_dulap: 'wardrobeD', dor_supra: 'wardrobeD', hol_dulap: 'wardrobeD', dulap: 'wardrobeD', dor_dulap_glisant: 'slidingD',
  dre_modul_polite: 'dressingD', dre_modul_bara: 'dressingD', dre_modul_sertare: 'dressingD',
  bai_masca: 'bathD', bai_masca_suspendata: 'bathD', liv_biblioteca: 'shelvesD', raft: 'shelvesD',
};
const HEIGHTS: Readonly<Record<string, SizeKey>> = {
  buc_baza: 'baseH', buc_sertare: 'baseH', buc_chiuveta: 'baseH', buc_colt: 'baseH', buc_jolly: 'baseH', buc_corp_cuptor: 'baseH',
  buc_suspendat: 'wallH', corp_suspendat: 'wallH',
};
const COLUMN_TYPES: ReadonlySet<string> = new Set(['buc_coloana', 'buc_coloana_sertar', 'buc_coloana_frigider']);
const OVEN_COLUMNS: ReadonlySet<string> = new Set(['buc_coloana', 'buc_coloana_sertar']);
/* nisa cuptorului la un corp nou; tipurile pornesc de la 600 */
const TYPE_OVEN_NICHE_MM = 600, OVEN_NICHE_MM = 590, FRIDGE_NICHE_MM = 1780;
/* corpurile la care usile acopera toata latimea: numarul lor vine din latime */
const DOOR_TYPES: ReadonlySet<string> = new Set([
  'buc_baza', 'buc_chiuveta', 'buc_suspendat', 'corp_baza', 'corp_suspendat', 'custom', 'dor_dulap', 'dor_supra', 'dor_noptiera', 'dulap', 'hol_dulap',
  'hol_pantofar', 'bai_masca', 'bai_coloana', 'bai_oglinda', 'liv_biblioteca', 'liv_vitrina',
]);
/* dulapurile stau pe picioare ascunse de plinta */
const PLINTH_TYPES: ReadonlySet<string> = new Set(['dor_dulap', 'dor_dulap_glisant', 'hol_dulap', 'dulap', 'dre_modul_polite', 'dre_modul_bara', 'dre_modul_sertare']);

/** cate usi primeste un corp nou: una pana la latimea din regula, apoi cate una la fiecare latime ca aceea, aceleasi in fiecare compartiment,
    ca nicio usa sa nu treaca peste peretele despartitor. Sub chiuveta, plita sau nisa peretele nu se pune, deci cel mult doua: a treia nu ar
    avea de ce se prinde. null = tipul nu are usi pe toata latimea */
export function doorsForWidth(type: string, widthMm: number, k: ConstructionRules): number | null {
  if (!DOOR_TYPES.has(type) || !(widthMm > 0)) return null;
  const start = CABINET_TYPE_DEFS[type]?.implicite as { decupaje?: number; nisa?: number } | undefined;
  const undivided = Number(start?.decupaje) > 0 || Number(start?.nisa) > 0, parts = undivided ? 1 : compartmentsFor(k, widthMm);
  const doors = parts * Math.max(1, Math.ceil(widthMm / parts / k.fronts.oneDoorUpToMm - 1e-9));
  return undivided ? Math.min(2, doors) : doors;
}

export interface NewCabinetFields { latime: number; inaltime: number; adancime: number; usi?: number; polite?: number; optiuni?: Record<string, unknown> }
export function ownCabinet<T extends NewCabinetFields>(cabinet: T, type: string, k: ConstructionRules): T {
  const out: T = { ...cabinet }, options = cabinet.optiuni ? { ...cabinet.optiuni } : undefined;
  if (DEPTHS[type]) out.adancime = k.sizes[DEPTHS[type]];
  if (HEIGHTS[type]) out.inaltime = k.sizes[HEIGHTS[type]];
  if (COLUMN_TYPES.has(type)) out.inaltime = columnHeight(k);
  /* cate polite fixe cere firma la coloana: doua sunt ale cuptorului, celelalte se fac din politele corpului */
  if (OVEN_COLUMNS.has(type) && (cabinet.polite ?? 0) > 0) out.polite = Math.max(cabinet.polite!, k.shelves.fixedColumn - 2);
  /* fronturile de electrocasnice sunt cat ale corpurilor de langa ele. Cele doua ale frigiderului acopera nisa lui: cu rostul de deasupra,
     usa coloanei le ramane exact peste ele */
  if (type === 'buc_front_masina_vase') { out.latime = 600 - k.fronts.gapMm; out.inaltime = k.sizes.baseH - k.fronts.gapMm; }
  if (type === 'buc_front_frigider') { out.latime = 600 - k.fronts.gapMm; out.inaltime = FRIDGE_NICHE_MM - k.fronts.gapMm; }
  const doors = doorsForWidth(type, out.latime, k);
  if (doors !== null && (cabinet.usi ?? 0) > 0 && options?.deschidere !== 'glisante') out.usi = doors;
  if (options) {
    /* laterale de metal doar la firma care le face de obicei si la tipurile care au alegerea */
    if (CABINET_TYPE_DEFS[type]?.optiuni?.includes('tipSertar')) options.tipSertar = k.drawers.box === 'METAL' ? 'tandembox' : 'bile';
    if (PLINTH_TYPES.has(type) && options.soclu === 'picioare') options.soclu = 'plinta';
    if (options.nisa === TYPE_OVEN_NICHE_MM) options.nisa = OVEN_NICHE_MM;
    /* raftul fara usi isi arata spatele pe toata fata: se face din placa, nu din PFL */
    if (BOOK_TYPES.has(type) && !((out.usi ?? 0) > 0)) options.spateVazut = true;
    out.optiuni = options;
  }
  return out;
}
