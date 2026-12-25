import type { QuotingTemplateInput } from '@marketplace/shared';

// OR-4 2c — sablonul de camera se curata la salvare (creare si editare, din pagina sabloanelor sau din „Salveaza camera
// ca sablon”), pe aceleasi campuri pe care le pastreaza aplicarea (applyTemplate / cabinetFromTemplate in
// apps/frontend/src/lib/quoting/series-templates.ts): un sablon nu poarta materiale (se iau din proiect), nici camera
// corpului, nici semnul de origine sau setarile proprii ale camerei. Valorile (tipul cunoscut, optiunile permise tipului,
// limitele cotelor) le verifica tot aplicarea, care stie registrul tipurilor; aici se taie doar ce nu are ce cauta in sablon.
type AnyRec = Record<string, unknown>;

// campurile corpului pe care le citeste aplicarea; orice altceva (palId, palFrontId, blatId, frontMaterials, cameraId,
// zoneMaterials, roleOverrides, produsId — produsul ales e articolul catalogului de azi —, campuri scrise prin API) ramane pe dinafara
const CABINET_KEYS = ['id', 'tip', 'nume', 'latime', 'inaltime', 'adancime', 'latime2', 'cantitate', 'usi', 'sertare', 'polite', 'bara', 'inaltimeUsi', 'optiuni', 'fronts', 'zones', 'piesa', 'montaj', 'oreMontaj', 'production'] as const;
// optiunile camerei pe care le citeste aplicarea (ROOM_BOOL_OPTIONS + ROOM_MEMBER_LISTS din series-templates.ts)
export const TEMPLATE_ROOM_BOOL_OPTIONS = ['cornisa', 'bandouLed', 'blatPlacaIntreaga'] as const;
export const TEMPLATE_ROOM_MEMBER_LISTS = ['cornisaMembri', 'ledMembri'] as const;

const isObj = (v: unknown): v is AnyRec => !!v && typeof v === 'object' && !Array.isArray(v);

export function cleanTemplateCabinet(raw: AnyRec): AnyRec {
  const out: AnyRec = {};
  for (const k of CABINET_KEYS) if (k in raw && raw[k] !== undefined) out[k] = raw[k];
  if ('optiuni' in out && !isObj(out.optiuni)) delete out.optiuni;
  // OR-P: optiunile piesei fara corp si montajul produsului raman (aplicarea le verifica pe forma tipului)
  if ('piesa' in out && !isObj(out.piesa)) delete out.piesa;
  // docs/23: partea balamalelor si sertarele sus / jos tin de forma corpului
  if ('production' in out && !isObj(out.production)) delete out.production;
  if (Array.isArray(out.fronts)) {
    // fronturile pe bucati (inaltimile sertarelor) raman; materialul lor nu (e al proiectului)
    out.fronts = out.fronts.filter(isObj).map(({ materialId: _m, ...rest }) => rest);
  } else delete out.fronts;
  // OR-Z: zonele raman (forma corpului); materialul fronturilor pe compartiment nu (e al proiectului)
  if (isObj(out.zones) && Array.isArray(out.zones.columns)) {
    out.zones = {
      ...out.zones,
      columns: out.zones.columns.map((c) =>
        isObj(c) && Array.isArray(c.cells) ? { ...c, cells: c.cells.map((z) => (isObj(z) ? (({ frontMaterialId: _f, ...rest }) => rest)(z) : z)) } : c,
      ),
    };
  } else delete out.zones;
  return out;
}

export function cleanTemplateRoomOptions(raw: unknown, cabinetIds: ReadonlySet<string>): AnyRec {
  const out: AnyRec = {};
  if (!isObj(raw)) return out;
  for (const k of TEMPLATE_ROOM_BOOL_OPTIONS) if (typeof raw[k] === 'boolean') out[k] = raw[k];
  for (const k of TEMPLATE_ROOM_MEMBER_LISTS) {
    const list = raw[k];
    // doar corpurile sablonului: un id din alta camera s-ar pierde oricum la aplicare
    if (Array.isArray(list)) out[k] = [...new Set(list.filter((id): id is string => typeof id === 'string' && cabinetIds.has(id)))];
  }
  return out;
}

export function cleanTemplateInput<T extends Partial<Pick<QuotingTemplateInput, 'cabinets' | 'roomOptions'>>>(input: T, currentCabinets?: unknown): { cabinets?: AnyRec[]; roomOptions?: AnyRec } {
  const out: { cabinets?: AnyRec[]; roomOptions?: AnyRec } = {};
  if (input.cabinets !== undefined) out.cabinets = (input.cabinets as AnyRec[]).map(cleanTemplateCabinet);
  if (input.roomOptions !== undefined) {
    const source = out.cabinets ?? (Array.isArray(currentCabinets) ? (currentCabinets as unknown[]).filter(isObj) : []);
    const ids = new Set(source.map((c) => c.id).filter((id): id is string => typeof id === 'string'));
    out.roomOptions = cleanTemplateRoomOptions(input.roomOptions, ids);
  }
  return out;
}
