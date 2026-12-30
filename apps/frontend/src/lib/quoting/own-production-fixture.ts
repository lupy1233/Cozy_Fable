import { buildEngineCatalog, catalogRowsFromLegacy, newFirmSections, production } from '@marketplace/pricing';
import { sampleProduction } from './production-fixture';
import { productionIndex, type ProductionIndex } from './production-model';

// Date inventate pentru testele fisierelor la firma cu regulile ei de constructie (docs/23 §11). Corpurile trec prin acelasi drum ca
// proiectele vii (regulile firmei → pretul → productia), deci programele si lista de debitare sunt cele adevarate, nu scrise de mana.
type AnyRec = Record<string, unknown>;
const board = (id: string, nume: string, grosime: number, fibra = false): AnyRec => ({ id, nume, grosime, latime: 2800, inaltime: 2070, pretPlaca: 1, activ: true, fibra });
const article = (id: string): AnyRec => ({ id, nume: id, pret: 1, um: 'buc', activ: true });
const CATALOG = {
  // primul nume spune decorul (H1180_ST37), al doilea nu
  pal: [board('stejar', 'PAL stejar H1180 ST37 18 mm', 18, true), board('alb', 'PAL alb de probă 18 mm', 18)],
  pfl: [board('spate', 'HDF alb 3 mm', 3)], cant: [], mdf: [], blaturi: [], consumabile: [], produse: [], feronerie: [article('maner'), article('picior_reglabil')], setari: {},
};
const BASE = { tip: 'buc_baza', latime: 600, inaltime: 750, adancime: 530, usi: 1, polite: 1, sertare: 0, optiuni: { soclu: 'plinta', subBlat: true } };
/** C1 = corpul de 600 din regulile scrise (stejar); C2 = un corp ingust, cu traversele sub 150 mm: masina de gaurit nu le ia; C3 = sertare */
export const OWN_CABINETS: AnyRec[] = [
  { ...BASE, palId: 'stejar', palFrontId: 'stejar' },
  { ...BASE, latime: 180, palId: 'alb', palFrontId: 'alb' },
  { ...BASE, tip: 'buc_sertare', usi: 0, polite: 0, sertare: 3, optiuni: { ...BASE.optiuni, tipSertar: 'bile' }, palId: 'alb', palFrontId: 'alb' },
];

const DAY = '2027-01-01';
const made = new Map<string, string>();
/** firma a spus de la ce marime ia masina ei de gaurit: abia atunci traversele de 144 raman fara fisier */
export const SAID_SMALL = { minLengthMm: 150, minWidthMm: 60 };
/** `answers` = raspunsurile firmei, ca in sectiunea `production` din baza; ce lipseste ramane pe valoarea de pornire */
export function ownProduction(answers: AnyRec = {}, over: Partial<production.ProductionDto> = {}, cabinets: AnyRec[] = OWN_CABINETS): production.ProductionDto {
  const key = JSON.stringify([answers, cabinets]);
  let text = made.get(key);
  if (text === undefined) {
    const rows = catalogRowsFromLegacy(CATALOG as never, { newId: (id) => id });
    const { catalog, resolved } = buildEngineCatalog({
      supplierItems: [], selections: rows.selections, companyItems: rows.companyItems, roleDefaults: rows.roleDefaults, sections: { ...newFirmSections(), production: answers as never },
      rates: { eurRate: 5, eurRateUpdatedAt: null }, recipeSet: 'v2', withConstruction: true,
    });
    const offer = { camere: [{ id: 'camera', tip: 'bucatarie', nume: 'Bucătărie' }], corpuri: cabinets.map((c, i) => ({ id: `corp-${i + 1}`, cameraId: 'camera', nume: '', cantitate: 1, ...c })) };
    text = JSON.stringify(production.productionResult(offer, catalog as never, { resolved, azi: DAY, today: DAY }, answers as never));
    made.set(key, text);
  }
  // fiecare test isi primeste copia lui: unele o schimba
  return { ...sampleProduction(), ...(JSON.parse(text) as production.ProductionResult), fingerprint: 'AB12CD34', ...over };
}
export const ownIndex = (answers: AnyRec = {}, over: Partial<production.ProductionDto> = {}, cabinets?: AnyRec[]): ProductionIndex => productionIndex(ownProduction(answers, over, cabinets));
