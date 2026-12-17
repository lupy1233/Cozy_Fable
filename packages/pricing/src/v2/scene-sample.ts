/* OR-7a: bucataria in L de proba (date inventate, ca formatul kitchen3d din cererea clientului, D-OR-33): peretele A cu
   coltul la capatul stang (brate inegale: 1000 pe A, 900 pe B), chiuveta, masina de vase, cuptorul, coloana frigiderului cu
   frontul ei si suspendatele; peretele B cu sertare, usi si suspendate. Folosita de teste, de pagina de dezvoltare a 3D-ului
   si de masurarea fps pe placa video (acceptarea OR-7a). Nu contine preturi: pretul vine din catalogul cu care se calculeaza. */

type Unit = { id: string; wall: 'A' | 'B'; offsetMm: number; mountMm?: number; tip: string; nume: string; latime: number; inaltime: number; adancime: number; usi?: number; sertare?: number; polite?: number; latime2?: number; optiuni?: Record<string, unknown> };

const BASE = { inaltime: 742, adancime: 560 };
const WALL = { inaltime: 720, adancime: 320 };
const UNITS: Unit[] = [
  { id: 'a1', wall: 'A', offsetMm: 0, tip: 'buc_colt', nume: 'Corp de colț', latime: 1000, latime2: 900, ...BASE, usi: 2, polite: 1, optiuni: { soclu: 'plinta' } },
  { id: 'a2', wall: 'A', offsetMm: 1000, tip: 'buc_chiuveta', nume: 'Corp chiuvetă', latime: 800, ...BASE, usi: 2, optiuni: { soclu: 'plinta' } },
  { id: 'a3', wall: 'A', offsetMm: 1800, tip: 'buc_front_masina_vase', nume: 'Front mașină de vase', latime: 596, inaltime: 738, adancime: 18, usi: 1 },
  { id: 'a4', wall: 'A', offsetMm: 2400, tip: 'buc_corp_cuptor', nume: 'Corp cuptor', latime: 600, ...BASE, sertare: 1, optiuni: { soclu: 'plinta' } },
  { id: 'a5', wall: 'A', offsetMm: 3000, tip: 'buc_coloana_frigider', nume: 'Coloană frigider', latime: 600, inaltime: 2140, adancime: 560, usi: 1, optiuni: { soclu: 'plinta', nisa: 1780 } },
  { id: 'a6', wall: 'A', offsetMm: 3000, tip: 'buc_front_frigider', nume: 'Front frigider', latime: 596, inaltime: 1780, adancime: 18, usi: 2 },
  { id: 'a7', wall: 'A', offsetMm: 1000, mountMm: 1450, tip: 'buc_suspendat', nume: 'Corp suspendat cu uși', latime: 800, ...WALL, usi: 2, polite: 2, optiuni: { soclu: 'fara' } },
  { id: 'a8', wall: 'A', offsetMm: 1800, mountMm: 1450, tip: 'buc_suspendat', nume: 'Corp suspendat cu uși', latime: 600, ...WALL, usi: 1, polite: 2, optiuni: { soclu: 'fara' } },
  { id: 'a9', wall: 'A', offsetMm: 2400, mountMm: 1810, tip: 'buc_hota', nume: 'Corp hotă', latime: 600, inaltime: 360, adancime: 320, usi: 1, optiuni: { soclu: 'fara' } },
  { id: 'b1', wall: 'B', offsetMm: 900, tip: 'buc_sertare', nume: 'Corp bază cu sertare', latime: 600, ...BASE, sertare: 4, optiuni: { soclu: 'plinta' } },
  { id: 'b2', wall: 'B', offsetMm: 1500, tip: 'buc_baza', nume: 'Corp bază cu uși', latime: 900, ...BASE, usi: 2, polite: 1, optiuni: { soclu: 'plinta' } },
  { id: 'b3', wall: 'B', offsetMm: 2400, tip: 'buc_baza', nume: 'Corp bază cu uși', latime: 500, ...BASE, usi: 1, polite: 1, optiuni: { soclu: 'plinta' } },
  { id: 'b4', wall: 'B', offsetMm: 900, mountMm: 1450, tip: 'buc_suspendat', nume: 'Corp suspendat cu uși', latime: 600, ...WALL, usi: 1, polite: 2, optiuni: { soclu: 'fara' } },
  { id: 'b5', wall: 'B', offsetMm: 1500, mountMm: 1450, tip: 'buc_suspendat', nume: 'Corp suspendat cu uși', latime: 900, ...WALL, usi: 2, polite: 2, optiuni: { soclu: 'fara' } },
];

export const SAMPLE_KITCHEN_ROOM_ID = 'bucatarie-l';

/** Ciorna bucatariei in L (aceeasi forma ca ciorna proiectului); `withPositions: false` = fara pereti (asezarea automata). */
export function sampleKitchenL(opts: { withPositions?: boolean } = {}): { camere: Record<string, unknown>[]; corpuri: Record<string, unknown>[] } {
  const withPositions = opts.withPositions !== false;
  const order = new Map<string, number>();
  const corpuri = UNITS.map((u) => {
    const level = u.mountMm !== undefined ? 'WALL' : 'BASE';
    const n = order.get(`${u.wall}:${level}`) ?? 0;
    order.set(`${u.wall}:${level}`, n + 1);
    const { id, wall, offsetMm, mountMm, ...fields } = u;
    return {
      id: `k-${id}`, cameraId: SAMPLE_KITCHEN_ROOM_ID, cantitate: 1, usi: 0, sertare: 0, polite: 0, ...fields,
      ...(withPositions
        ? { sursa: { cheie: 'room:bucatarie-demo', lot: 'demo', parte: `u:${id}`, pozitie: { perete: wall, ordine: n, cotaMm: offsetMm, ...(mountMm !== undefined ? { inaltimeMontajMm: mountMm } : {}) } } }
        : {}),
    };
  });
  return { camere: [{ id: SAMPLE_KITCHEN_ROOM_ID, tip: 'bucatarie', nume: 'Bucătărie în L' }], corpuri };
}
