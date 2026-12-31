/* Corpurile de proba pentru fisele, pasii si listele facute dupa regulile firmei (docs/23 §11): raspunsurile la intrebarile despre
   feronerie si cate un corp din fiecare fel. Motorul e lent, deci fiecare proiect se calculeaza o singura data pe fisier de teste. */
import type { ProductionPart, ProductionResult } from '../src/production/types';
import { ownProject } from './own-construction';
import { corp } from './production-fixtures';

type AnyRec = Record<string, any>;

/* firma a raspuns: prindere care se desface, Rafix la polita fixa, excentric la cutie, dibluri la cupa, glisiera si picior cu gauri */
export const ANSWERS: AnyRec = {
  joinery: { seen: 'CUP25', fixedShelf: 'RAFIX20', boxJoint: 'MINIFIX' }, hinges: { screwPattern: 'P45_95', screwDiameterMm: 8, screwDepthMm: 13 },
  runners: { ball: 'MATRIX_UM_A30' }, legs: { holes: 'AXILO_PRESS' },
};
/* latura vizibila e chiar laterala corpului, nu un panou pus peste ea */
export const SEEN: AnyRec = { ...ANSWERS, construction: { panels: { seenSide: 'SIDE' } } };
/* masina care da ambele fete dintr-o trecere, spusa de firma (la pornire e la fel); si cea la care placa se intoarce */
export const ONE_PASS: AnyRec = { ...SEEN, machine: { dialect: 'WEEKE', onePass: true } };
export const TURNED: AnyRec = { ...SEEN, machine: { dialect: 'WEEKE', onePass: false } };

export const base = (over: AnyRec = {}): AnyRec => corp('buc_baza', { latime: 600, inaltime: 750, adancime: 530, usi: 1, polite: 1, ...over });
export const seenBase = (): AnyRec => base({ optiuni: { lateralaVazutaSt: true } });
export const wall = (): AnyRec => corp('buc_suspendat', { latime: 800, inaltime: 720, adancime: 320, usi: 2, polite: 2, optiuni: { lateralaVazutaSt: true } });
export const chest = (latime = 800): AnyRec => corp('dor_comoda', { latime, inaltime: 750, adancime: 530, sertare: 3 });
/* cutia din placa: glisiera obisnuita ajunge pana la 799 mm latime de corp */
const BOARD_BOX = { tipSertar: 'bile', nisa: 590, soclu: 'plinta' };
export const ovenBase = (): AnyRec => corp('buc_corp_cuptor', { latime: 600, inaltime: 750, adancime: 530, optiuni: BOARD_BOX });
export const ovenDrawer = (): AnyRec => corp('buc_coloana_sertar', { latime: 600, inaltime: 2158, adancime: 560, optiuni: { ...BOARD_BOX, usiStivuite: true } });
/* cutia taiata pentru glisiere cu bile, puse pe laterala */
export const SIDE_BOX: AnyRec = { ...ANSWERS, construction: { drawers: { box: 'BALL' } } };
/* despartitor, polite fixe, sertare si usi in acelasi corp */
export const zones = (): AnyRec => corp('corp_baza', { latime: 1200, inaltime: 2000, adancime: 400, usi: 0, sertare: 0, polite: 0, zones: { columns: [
  { width: null, cells: [{ type: 'OPEN', fill: 'SHELVES', count: 3 }, { type: 'DRAWERS', count: 2, height: 400 }] },
  { width: null, cells: [{ type: 'DOOR', fill: 'SHELVES', count: 2 }, { type: 'DOOR', fill: 'SHELVES', count: 1 }] },
] } });
export const ovenColumn = (): AnyRec => corp('buc_coloana', { latime: 600, inaltime: 2158, adancime: 560, usi: 2, polite: 2, optiuni: { usiStivuite: true, nisa: 600, soclu: 'plinta' } });
/* doua goluri, fiecare cu bara lui */
export const wardrobeRail = (): AnyRec => corp('dor_dulap', { latime: 1000, inaltime: 2320, adancime: 580, usi: 2, polite: 1, bara: true });
export const wardrobe = (): AnyRec => corp('dor_dulap', { latime: 600, inaltime: 2320, adancime: 580, usi: 1, polite: 4 });

const BODIES = {
  /* fara niciun raspuns: valorile de pornire */
  start: () => ownProject([base()]), startChest: () => ownProject([chest()], {}, 'dormitor'), startColumn: () => ownProject([ovenColumn()]),
  base: () => ownProject([base()], ANSWERS), seen: () => ownProject([seenBase()], SEEN), panel: () => ownProject([seenBase()], ANSWERS), wall: () => ownProject([wall()], SEEN),
  chest: () => ownProject([chest()], ANSWERS, 'dormitor'), narrow: () => ownProject([chest(700)], ANSWERS, 'dormitor'), ball: () => ownProject([chest(700)], SIDE_BOX, 'dormitor'),
  ovenBase: () => ownProject([ovenBase()], ANSWERS), ovenDrawer: () => ownProject([ovenDrawer()], ANSWERS), flap: () => ownProject([corp('buc_suspendat_clapeta', { latime: 800, inaltime: 360, adancime: 320 })], ANSWERS),
  rail: () => ownProject([wardrobeRail()], ANSWERS, 'dormitor'), zones: () => ownProject([zones()], ANSWERS, 'dormitor'), column: () => ownProject([ovenColumn()], ANSWERS),
  fridge: () => ownProject([corp('buc_coloana_frigider', { latime: 600, inaltime: 2158, adancime: 560 })], ANSWERS), wardrobe: () => ownProject([wardrobe()], ANSWERS, 'dormitor'),
  onePass: () => ownProject([seenBase()], ONE_PASS), turned: () => ownProject([seenBase()], TURNED), all: () => ownProject([seenBase(), chest(), zones()], ONE_PASS),
};
export type OwnBody = keyof typeof BODIES;
const done = new Map<OwnBody, ProductionResult>();
export function ownBody(name: OwnBody): ProductionResult {
  let r = done.get(name);
  if (!r) { r = BODIES[name](); done.set(name, r); }
  return r;
}
export const partOf = (r: ProductionResult, id: string): ProductionPart => { const p = r.model.parts.find((x) => x.id === id); if (!p) throw new Error(`lipseste piesa ${id}`); return p; };
