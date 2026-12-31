import { buildScene, newCabinetFromType, priceOfferV2, production, resolveCatalog, resolveConstruction, sampleKitchenL, sceneInputFromPriced, sceneView, type SceneRoom, type SceneView, type SceneVisuals } from '@marketplace/pricing';

/* Productie — proiectul de proba al vizualizatorului (pagina de dezvoltare si testele): bucataria in L din pachetul de pret,
   plus cateva corpuri de dormitor. Catalogul de mai jos e inventat si mic: fara preturi, fara furnizori. */

const sheet = (id: string, nume: string, extra: Record<string, unknown> = {}) => ({
  id, nume, brand: '', pretPlaca: 0, latime: 2800, inaltime: 2070, grosime: 18, furnizor: '', cod: id.toUpperCase(), moneda: 'EUR', actualizat: '2026-12-01', activ: true, fibra: false, ...extra,
});
const piece = (id: string, nume: string) => ({ id, nume, brand: '', pret: 0, um: 'buc', cod: '', furnizor: '', moneda: 'RON', actualizat: '2026-12-01', activ: true });
const CATALOG = {
  pal: [sheet('proba-alb', 'PAL alb de probă'), sheet('proba-stejar', 'PAL stejar de probă', { fibra: true }), sheet('proba-grafit', 'PAL grafit de probă')],
  pfl: [sheet('proba-pfl', 'PFL alb de probă', { grosime: 3 })],
  feronerie: [piece('maner', 'Mâner de probă'), piece('picior_reglabil', 'Picior reglabil de probă'), piece('bara_haine', 'Bară de haine de probă')],
  cant: [], consumabile: [], mdf: [], blaturi: [], sterse: [], setari: { imbinare: 'demontabil' },
};

export const SAMPLE_VISUALS: SceneVisuals = {
  'proba-alb': { color: '#f1efea', gloss: 'MATTE', grain: false, kind: 'PAL' },
  'proba-stejar': { color: '#c19a6b', gloss: 'MATTE', grain: true, kind: 'PAL' },
  'proba-grafit': { color: '#4b4d50', gloss: 'SATIN', grain: false, kind: 'PAL' },
};

type Unit = Record<string, unknown>;
const ROOM = 'proba-dormitor';
const BEDROOM: Unit[] = [
  { id: 'd1', tip: 'dor_dulap', nume: 'Dulap cu uși', latime: 1500, inaltime: 2300, adancime: 600, usi: 3, polite: 4, sertare: 2, bara: true },
  { id: 'd2', tip: 'dor_dulap_glisant', nume: 'Dulap cu uși glisante', latime: 1800, inaltime: 2300, adancime: 650, usi: 2, polite: 3, bara: true },
  { id: 'd3', tip: 'dor_comoda', nume: 'Comodă', latime: 1000, inaltime: 800, adancime: 450, sertare: 6, optiuni: { imbinare: 'confirmat' } },
  { id: 'd4', tip: 'dor_noptiera', nume: 'Noptieră', latime: 450, inaltime: 500, adancime: 400, sertare: 1, usi: 1, cantitate: 2 },
  { id: 'd5', tip: 'bir_birou', nume: 'Birou', latime: 1400, inaltime: 750, adancime: 600 },
  { id: 'd6', tip: 'corp_baza', nume: 'Corp cu zone', latime: 1200, inaltime: 2000, adancime: 400, zones: { columns: [
    { width: null, cells: [{ type: 'OPEN', fill: 'SHELVES', count: 3 }, { type: 'DRAWERS', count: 2, height: 400 }] },
    { width: null, cells: [{ type: 'DOOR', fill: 'SHELVES', count: 2 }, { type: 'DOOR', fill: 'SHELVES', count: 1 }] },
  ] } },
];

/* regulile cu toate gaurile pornite: dibluri peste tot, randuri de polita, suruburi la balamale, glisiere, manere, bare, picioare */
export const ALL_HOLES: production.ProductionRulesInput = {
  joinery: { dowels: 'ALL', boxJoint: 'DOWEL' }, shelves: { holes: 'ROWS' }, hinges: { screwPattern: 'P48_6' },
  runners: { ball: 'BALL_45', box: 'MATRIX_BOX_S35' }, handles: { holes: 'BAR' }, rails: { holes: 'PINS32' }, legs: { holes: 'AXILO_PRESS' },
};

function sampleOffer() {
  const kitchen = sampleKitchenL();
  const front = (u: Unit) => (u.cameraId === ROOM ? 'proba-stejar' : ['k-b1', 'k-b2', 'k-b3'].includes(String(u.id)) ? 'proba-grafit' : 'proba-stejar');
  const units = [...kitchen.corpuri, ...BEDROOM.map((u): Unit => ({ cameraId: ROOM, cantitate: 1, usi: 0, sertare: 0, polite: 0, optiuni: {}, ...u }))]
    .map((u) => ({ ...u, palId: 'proba-alb', palFrontId: front(u) }));
  return { camere: [...kitchen.camere, { id: ROOM, nume: 'Dormitor', tip: 'dormitor' }], corpuri: units };
}

const cache = new Map<boolean, production.ProductionModel>();
export function sampleModel(allHoles = false): production.ProductionModel {
  const ready = cache.get(allHoles);
  if (ready) return ready;
  const { model } = production.productionResult(sampleOffer(), CATALOG, { azi: '2026-12-25' }, allHoles ? ALL_HOLES : null);
  cache.set(allHoles, model);
  return model;
}

type Offer = { camere: Unit[]; corpuri: Unit[] };
function sceneOf(offer: Offer, catalog: object = CATALOG, more: object = {}): { rooms: SceneRoom[]; view: SceneView } {
  const priced = priceOfferV2(offer as never, catalog as never, { today: '2026-12-25', ...more } as never) as { rezultate?: unknown };
  const input = sceneInputFromPriced(offer, priced, (c) => String(c.nume ?? 'Corp')), rooms = buildScene(input.rooms, input.cabinets);
  return { rooms, view: sceneView(rooms, SAMPLE_VISUALS) };
}
/* versiunea trimisa inainte de docs/23: serverul pune semnul la citire, iar desenul ramane cel de atunci */
const asSentBefore = (offer: Offer): Offer => ({ ...offer, corpuri: offer.corpuri.map((c) => ({ ...c, asezareVeche: true })) });

/** aceleasi corpuri, asezate in camerele lor ca in oferta, si vederea compacta pe care o primeste clientul; `old` = o versiune
 *  trimisa inainte de docs/23 */
export const sampleScene = (old = false): { rooms: SceneRoom[]; view: SceneView } => sceneOf(old ? asSentBefore(sampleOffer()) : sampleOffer());

/** alte corpuri (tipul cu valorile lui, plus ce se da), intr-o camera a lor, pe amandoua drumurile: pentru teste. `hardware` = articole
 *  puse in plus in catalog; `own` = facute dupa regulile de pornire ale firmei. Productia se calculeaza doar cand e ceruta */
export function sampleUnits(units: readonly Unit[], { camera = 'altul', old = false, own: rules = false, hardware = [] as readonly string[] } = {}): { model: production.ProductionModel; rooms: SceneRoom[]; view: SceneView } {
  const corpuri = units.map((u): Unit => {
    const own: Unit = { ...newCabinetFromType(String(u.tip), String(u.id), 'proba') };
    return { ...own, nume: u.id, palId: 'proba-alb', palFrontId: 'proba-stejar', ...u, optiuni: { ...(own.optiuni as Unit), ...(u.optiuni as Unit | undefined) } };
  });
  const offer: Offer = { camere: [{ id: 'proba', nume: 'Camera de probă', tip: camera }], corpuri }, sent = old ? asSentBefore(offer) : offer;
  const catalog = { ...CATALOG, feronerie: [...CATALOG.feronerie, ...hardware.map((id) => piece(id, id))] };
  const more = rules ? { resolved: resolveCatalog(catalog as never, { recipeSet: 'v2', rules: { construction: resolveConstruction() } }) } : {};
  return { get model() { return production.productionResult(sent as never, catalog as never, { azi: '2026-12-25', ...more }, null).model; }, ...sceneOf(sent, catalog, more) };
}
