/* Baie: masca suspendata cu sertare, dulap cu oglinda, coloana inalta, iar langa ele dusul cu perete de sticla. Podeaua e de piatra, in
   tabla de sah; o singura fereastra mica, sus. Peretii au placi mici smaltuite pana la 1,2 m (la dus, pana sus); corpurile stau in fata lor. */
import { cabinet } from '../lib/engine.mjs';
import { HANDLES_SHORT, draft, set } from './_house.mjs';

const TILE = '#cfc1a8', V = 1220, v = V / 1000, W = 3620, w = W / 1000, S = 2.60;     // mijlocul mastii, latimea camerei, peretele de sticla
export default {
  name: 'room-bathroom', rules: HANDLES_SHORT, appliances: [],
  shots: { camera: { size: [2400, 1600], eye: [1.78, 1.38, 5.05], yaw: 0, lens: 37, shift: [0, -0.036], focus: { distance: 4.7, fstop: 4 } } },
  draft: draft('baie', 'Baie', [
    cabinet('masca', 'bai_masca_suspendata', { latime: 1300, inaltime: 480, adancime: 460, sertare: 2, palId: 'nuc', palFrontId: 'nuc', optiuni: { tipSertar: 'bile' }, at: [V, 340, 243] }),
    cabinet('oglinda', 'bai_oglinda', { latime: 1300, inaltime: 800, adancime: 150, usi: 2, palId: 'nuc', at: [V, 1280, 78] }),
    cabinet('coloana', 'custom', {
      latime: 440, inaltime: 2040, adancime: 340, usi: 0, polite: 0, sertare: 0, palId: 'nuc', optiuni: { soclu: 'plinta', spateVazut: true, led: true }, at: [V + 990, 0, 198],
      zones: { columns: [{ cells: [{ type: 'DOOR', fill: 'SHELVES', count: 1, heightMm: 560, doorLeaves: 1 }, { type: 'OPEN', fill: 'SHELVES', count: 1, heightMm: 620 }, { type: 'DOOR', fill: 'SHELVES', count: 1, doorLeaves: 1 }] }] },
    }),
    cabinet('taburet', 'mob_taburet', { latime: 380, inaltime: 460, adancime: 320, palId: 'stejar', at: [3250, 0, 400] }),
  ], { cotaMm: 620, latimeMm: 760, inaltimeMm: 560, parapetMm: 1700 }, { width: W }),
  led: [{ cabinet: 'coloana', from: 0.9 }],
  set: set({
    depth: 6.4, curtain: null, window: { leaves: 1 }, skirting: [],
    floor: { kind: 'piatra', size: 0.30, colors: ['#e6ddcf', '#b3a48c'] },
    backsplash: [
      { from: [0, 0, 0], to: [S, 1.2, 0.009], kind: 'faianta', color: TILE }, { from: [S, 0, 0], to: [w, 2.6, 0.009], kind: 'faianta', color: TILE },
      { from: [0, 0, 0.009], to: [0.009, 1.2, 3.4], kind: 'faianta', color: TILE }, { from: [w - 0.009, 0, 0.009], to: [w, 2.6, 1.60], kind: 'faianta', color: TILE }, { from: [w - 0.009, 0, 1.60], to: [w, 1.2, 3.4], kind: 'faianta', color: TILE },
    ],
    light: {
      sun: { direction: [1, -0.52, -0.16], strength: 11 }, window: { power: 60 }, fill: { at: [1.9, 1.6, 6.2], size: [2.6, 2.0], power: 46 },
      extra: [{ at: [1.8, 1.0, 6.1], to: [0, 1, -0.6], size: [2.8, 0.8], power: 26, color: '#fffaf3' }, { at: [1.6, 2.5, 2.6], to: [0.05, -1, -0.45], size: [2.0, 1.2], power: 34, color: '#fff6e8' }],
    },
    props: [
      { do: 'slab', low: [v - 0.655, 0.8205, 0.0105], high: [v + 0.655, 0.8425, 0.500] },
      { do: 'basin', at: [v, 0.8425, 0.265] },
      { do: 'wall_tap', x: v, y: 1.065, z: 0.0085 },
      { do: 'soap', at: [v + 0.33, 0.8425, 0.20] },
      { do: 'tray', at: [v + 0.49, 0.8425, 0.33], width: 0.22, depth: 0.14, yaw: 4 },
      { do: 'candle', at: [v + 0.44, 0.8565, 0.27] },
      { do: 'cup', at: [v + 0.53, 0.8565, 0.27], handle: false, color: '#c9b597' },
      { do: 'vase', at: [v - 0.47, 0.8425, 0.22], height: 0.17, girth: 0.070, color: '#8a6a4d', seed: 'baie' },
      { do: 'basket', at: [v - 0.36, 0, 0.27], radius: 0.155, height: 0.24 },
      { do: 'shower', x: S, z1: 1.05, head: 0.52 },
      { do: 'soap', shelf: ['taburet', -1], at: [-0.07, 0, -0.17], height: 0.19, color: '#7a5a3e', seed: 'sampon' },
      { do: 'soap', shelf: ['taburet', -1], at: [0.06, 0, -0.13], height: 0.16, color: '#d6c7ae', seed: 'gel' },
      { do: 'rolled', shelf: ['coloana', 2], at: [0, 0, -0.16], colors: ['#e6dccb', '#c9b38f', '#efe8db', '#b59a76', '#e6dccb'], radius: 0.052, length: 0.25, seed: 'prosoape-b' },
      { do: 'basket', shelf: ['coloana', 3], at: [-0.06, 0, -0.17], radius: 0.10, height: 0.15, oval: 1.15, handles: false },
      { do: 'soap', shelf: ['coloana', 3], at: [0.13, 0, -0.12], height: 0.15, color: '#d6c7ae', seed: 'sapun-b' },
      { do: 'towel_bar', x0: 0, x1: 0.5, y: 1.10, z: 1.3085, turn: [[0, 0, 1.30], 90] },
      { do: 'towel', x: 0.25, y: 1.10, z: 1.3735, width: 0.36, front: 0.56, back: 0.44, turn: [[0, 0, 1.30], 90] },
      { do: 'wall_lamp', x: v - 0.80, y: 1.70 },
      /* peretele din spatele privitorului, vazut doar in oglinda */
      { do: 'door', x: 1.35, z: 6.398, facing: -1 },
      { do: 'back_picture', x: 2.35, y: 1.42, z: 6.4, width: 0.52, height: 0.70 },
    ],
  }),
};
