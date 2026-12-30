import { buildEngineCatalog, catalogRowsFromLegacy, doorsForWidth, newFirmSections, production, type ConstructionRules } from '@marketplace/pricing';
import type { QuestionSample } from './registry';

// Corpurile de proba ale intrebarilor: mici, inventate, trecute prin acelasi drum ca proiectele vii (regulile firmei → pretul →
// productia), deci arata ce iese cu adevarat, nu o formula rescrisa in ecran. Un corp costa cateva milisecunde.
type AnyRec = Record<string, unknown>;
const board = (id: string, nume: string, grosime: number): AnyRec => ({ id, nume, grosime, latime: 2800, inaltime: 2070, pretPlaca: 1, activ: true, fibra: false });
const article = (id: string): AnyRec => ({ id, nume: id, pret: 1, um: 'buc', activ: true });
const CATALOG = {
  pal: [board('pal', 'PAL', 18)], pfl: [board('pfl', 'PFL', 3)], cant: [], mdf: [], blaturi: [], consumabile: [], produse: [], feronerie: [article('maner'), article('picior_reglabil')], setari: {},
};

const underWorktop = { soclu: 'plinta', subBlat: true };
const CABINETS: Record<QuestionSample, { room: string; cabinet: AnyRec }> = {
  base: { room: 'bucatarie', cabinet: { tip: 'buc_baza', latime: 600, inaltime: 750, adancime: 530, usi: 1, polite: 1, sertare: 0, optiuni: underWorktop } },
  wide: { room: 'bucatarie', cabinet: { tip: 'buc_baza', latime: 1000, inaltime: 750, adancime: 530, usi: 2, polite: 1, sertare: 0, optiuni: underWorktop } },
  drawers: { room: 'bucatarie', cabinet: { tip: 'buc_sertare', latime: 600, inaltime: 750, adancime: 530, usi: 0, polite: 0, sertare: 3, optiuni: { ...underWorktop, tipSertar: 'bile' } } },
  lift: { room: 'bucatarie', cabinet: { tip: 'buc_suspendat_clapeta', latime: 600, inaltime: 360, adancime: 320, usi: 1, polite: 0, sertare: 0, optiuni: {} } },
  chest: { room: 'dormitor', cabinet: { tip: 'dor_comoda', latime: 1000, inaltime: 800, adancime: 450, usi: 0, polite: 0, sertare: 3, optiuni: { soclu: 'plinta', tipSertar: 'bile' } } },
  sink: { room: 'bucatarie', cabinet: { tip: 'buc_chiuveta', latime: 800, inaltime: 750, adancime: 530, usi: 2, polite: 0, sertare: 0, optiuni: underWorktop } },
  oven: { room: 'bucatarie', cabinet: { tip: 'buc_coloana', latime: 600, inaltime: 2140, adancime: 560, usi: 2, polite: 2, sertare: 0, optiuni: { soclu: 'plinta', usiStivuite: true, nisa: 600 } } },
  tall: { room: 'dormitor', cabinet: { tip: 'dor_dulap', latime: 800, inaltime: 2320, adancime: 580, usi: 2, polite: 4, sertare: 0, optiuni: { soclu: 'plinta' } } },
  /* latura din stanga se vede, in dreapta e perete: masca laterala, plinta intoarsa si masca de langa perete */
  seen: { room: 'bucatarie', cabinet: { tip: 'buc_baza', latime: 600, inaltime: 750, adancime: 530, usi: 1, polite: 1, sertare: 0, optiuni: { ...underWorktop, lateralaVazutaSt: true, umplereDr: 50 } } },
};
/** cotele corpului, ca in textul paginii: latime × adancime × inaltime */
export const sampleSize = (kind: QuestionSample): { w: number; d: number; h: number } => { const c = CABINETS[kind].cabinet; return { w: Number(c.latime), d: Number(c.adancime), h: Number(c.inaltime) }; };

/** altceva in corpul de proba, peste ce iese din reguli: fila cu toate cotele are nevoie si de bara de haine, si de laterale de metal */
export interface SampleExtra { cabinet?: AnyRec; options?: AnyRec }
/* ca un corp nou al firmei, in afara de cote: cate usi incap in latimea lui si ce cutie are sertarul */
function asNew(cabinet: AnyRec, k: ConstructionRules, extra?: SampleExtra): AnyRec {
  const doors = Number(cabinet.usi) > 0 ? doorsForWidth(String(cabinet.tip), Number(cabinet.latime), k) : null;
  const metal = k.drawers.box === 'METAL' && Number(cabinet.sertare) > 0 ? { tipSertar: 'tandembox' } : {};
  return { ...cabinet, ...(doors === null ? {} : { usi: doors }), ...extra?.cabinet, optiuni: { ...(cabinet.optiuni as AnyRec), ...metal, ...extra?.options } };
}

let rows: ReturnType<typeof catalogRowsFromLegacy> | undefined;
const DAY = '2027-01-01';
function build(kind: QuestionSample, rules: AnyRec, advanced: AnyRec, extra?: SampleExtra): production.ProductionModel {
  rows ??= catalogRowsFromLegacy(CATALOG as never, { newId: (id) => id });
  const firm = newFirmSections();
  const { catalog, resolved } = buildEngineCatalog({
    supplierItems: [], selections: rows.selections, companyItems: rows.companyItems, roleDefaults: rows.roleDefaults, sections: { ...firm, advanced: { ...firm.advanced, ...advanced }, production: rules as never },
    rates: { eurRate: 5, eurRateUpdatedAt: null }, recipeSet: 'v2', withConstruction: true,
  });
  const { room, cabinet } = CABINETS[kind], palId = catalog.pal[0]!.id;
  const offer = { camere: [{ id: 'camera', tip: room, nume: '' }], corpuri: [{ id: 'proba', cameraId: 'camera', nume: '', cantitate: 1, palId, palFrontId: palId, ...asNew(cabinet, resolved.rules.construction!, extra) }] };
  return production.buildProduction(offer, catalog as never, { resolved, azi: DAY, today: DAY }, rules as never);
}

// aceleasi reguli se cer de mai multe ori la rand (inainte, dupa, la fiecare litera): se tin ultimele corpuri
const KEEP = 24;
const done = new Map<string, production.ProductionModel | null>();
/** null = motorul nu a putut face corpul; pagina merge mai departe fara proba */
export function sampleModel(kind: QuestionSample, rules: AnyRec, advanced: AnyRec = {}, extra?: SampleExtra): production.ProductionModel | null {
  const key = JSON.stringify([kind, rules, advanced, extra]), known = done.get(key);
  if (known !== undefined) return known;
  let model: production.ProductionModel | null = null;
  try { model = build(kind, rules, advanced, extra); } catch { model = null; }
  if (done.size >= KEEP) done.delete(done.keys().next().value as string);
  done.set(key, model);
  return model;
}
