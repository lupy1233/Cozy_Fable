/* Hol ingust, privit in lungul lui: capatul e plin de mobila (dulap, cuier cu banca), pe dreapta pantofarul cu oglinda, pe stanga o usa
   deschisa prin care vine lumina. Corpurile de pe peretele din dreapta sunt rotite cu 270 de grade in motor. */
import { cabinet } from '../lib/engine.mjs';
import { HANDLES, draft, set } from './_house.mjs';

const W = 2260, w = W / 1000, BENCH = 1440, m = BENCH / 1000;      // latimea holului, mijlocul bancii
const x0 = m - 0.55, x1 = m + 0.55, y = 1.86, z = 0.0185;          // panoul cuierului: agatatorile la distante egale, cate are corpul din motor (5)
const peg = (i) => [x0 + ((x1 - x0) * (i + 0.5)) / 5, y + 0.012, z + 0.050];
export default {
  name: 'room-hallway', rules: HANDLES, appliances: [],
  shots: { camera: { size: [2400, 1600], eye: [0.92, 1.42, 6.1], yaw: 4, lens: 37, shift: [0, -0.042], focus: { distance: 5.4, fstop: 4 } } },
  draft: draft('hol', 'Hol', [
    cabinet('dulap', 'hol_dulap', { latime: 800, inaltime: 2200, adancime: 560, usi: 2, optiuni: { soclu: 'plinta' }, at: [480, 0, 283] }),
    cabinet('cuier', 'hol_cuier', { latime: 1100, inaltime: 1700, palId: 'nuc', palFrontId: 'nuc', at: [BENCH, 580, 9.5] }),
    cabinet('banca', 'mob_banca', { latime: 1100, inaltime: 450, adancime: 380, palId: 'nuc', palFrontId: 'nuc', piesa: { stil: 'WITH_SHOE_SPACE', tapitat: false }, at: [BENCH, 0, 193] }),
    cabinet('pantofar', 'hol_pantofar', { latime: 800, inaltime: 900, adancime: 340, usi: 2, optiuni: { soclu: 'plinta' }, at: [W - 173, 0, 1560, 270] }),
    cabinet('oglinda', 'mob_oglinda', { latime: 620, inaltime: 1000, palId: 'nuc', palFrontId: 'nuc', at: [W - 13, 1160, 1560, 270] }),
  ], { cotaMm: 1250, latimeMm: 900, inaltimeMm: 2060, parapetMm: 0 }, { width: W, fel: 'DOOR' }),
  set: set({
    style: { door: '#c8b9a1' }, depth: 7.4, curtain: null, skirting: [[2.0, 0, w, 0], [0, 0.60, 0, 1.17], [0, 3.10, 0, 7.4], [w - 0.015, 0, w - 0.015, 1.15], [w - 0.015, 1.97, w - 0.015, 7.4]],
    light: {
      sun: { direction: [1, -0.44, -0.40], strength: 15 }, window: { power: 46 }, beyond: 40, fill: { at: [1.13, 1.55, 7.2], size: [1.9, 2.0], power: 13 },
      extra: [{ at: [1.13, 1.0, 7.1], to: [0, 1, -0.6], size: [1.9, 0.8], power: 8, color: '#fffaf3' }, { at: [1.13, 2.55, 3.0], to: [0, -1, -0.25], size: [1.4, 2.2], power: 8, color: '#fff3e2' }],
    },
    props: [
      { do: 'pegs', x0, x1, y, z, count: 5 },
      { do: 'hung_cloth', at: [peg(1)[0], y + 0.012, z + 0.040], wall: z, color: '#a08463' },
      { do: 'tote', at: [peg(3)[0], y - 0.002, z + 0.042] },
      { do: 'hat', at: [peg(4)[0], y - 0.080, z + 0.092], radius: 0.15, tilt: 84 },
      { do: 'cushion', name: 'Perna banca', size: [1.04, 0.055, 0.35], cloth: '#d9cbb2', at: [m, 0.478, 0.195], round_v: 0.5, round_h: 0.08, soft: 0.002 },
      { do: 'basket', at: [m - 0.30, 0.130, 0.19], radius: 0.125, height: 0.17, oval: 1.35, handles: false },
      { do: 'storage_box', at: [m + 0.28, 0.130, 0.19], size: [0.36, 0.17, 0.28] },
      { do: 'table_lamp', shelf: ['pantofar', -1], at: [0.24, 0, -0.18], height: 0.42 },
      { do: 'bowl', shelf: ['pantofar', -1], at: [-0.22, 0, -0.14], radius: 0.080, height: 0.045 },
      { do: 'rug', x0: -4.70, z0: 0.68, x1: -1.05, z1: 1.44, color: '#c3b196', stripe: '#6b4f38', seed: 'traversa-hol', turn: [[0, 0, 0], 90] },
      { do: 'door', x: 1.13, z: 7.398, facing: -1 },
    ],
  }),
};
