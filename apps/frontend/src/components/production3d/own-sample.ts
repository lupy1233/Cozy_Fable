import type { production } from '@marketplace/pricing';
import { ownProduction } from '@/lib/quoting/own-production-fixture';

/* Productie — corpuri de proba facute dupa regulile de constructie ale firmei (docs/23 §11), pentru testele vizualizatorului. Firma a
   raspuns si la intrebarile despre feronerie: prinderea care se desface, Rafix, excentric la cutie, gaurile glisierei si ale piciorului. */
type Unit = Record<string, unknown>;
const ANSWERS: Unit = {
  joinery: { seen: 'CUP25', fixedShelf: 'RAFIX20', boxJoint: 'MINIFIX' }, hinges: { screwPattern: 'P45_95', screwDiameterMm: 8, screwDepthMm: 13 },
  runners: { ball: 'MATRIX_UM_A30' }, legs: { holes: 'AXILO_PRESS' }, construction: { panels: { seenSide: 'SIDE' } },
};
const BASE: Unit = { tip: 'buc_baza', latime: 600, inaltime: 750, adancime: 530, usi: 1, polite: 1, sertare: 0 }, LOW: Unit = { soclu: 'plinta', subBlat: true };
const UNITS = {
  base: { ...BASE, optiuni: LOW },
  /* latura din stanga se vede: carcase Ø25 pe dinauntru si plinta intoarsa */
  seen: { ...BASE, optiuni: { ...LOW, lateralaVazutaSt: true } },
  chest: { ...BASE, tip: 'dor_comoda', latime: 800, usi: 0, polite: 0, sertare: 3, optiuni: { tipSertar: 'bile' } },
  /* polita fixa prinsa cu Rafix si bara de haine */
  wardrobe: { ...BASE, tip: 'dor_dulap', inaltime: 2320, adancime: 580, polite: 4, bara: true, optiuni: { soclu: 'plinta' } },
  /* spatele din doua bucati, cu dreptul aparatului liber */
  column: { ...BASE, tip: 'buc_coloana', inaltime: 2158, adancime: 560, usi: 2, polite: 2, optiuni: { soclu: 'plinta', usiStivuite: true, nisa: 600 } },
} satisfies Record<string, Unit>;
export type OwnUnit = keyof typeof UNITS;
export const ownSample = (kind: OwnUnit): production.ProductionDto => ownProduction(ANSWERS, {}, [{ ...UNITS[kind], palId: 'alb', palFrontId: 'alb' }]);
