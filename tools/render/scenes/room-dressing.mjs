/* Dressing deschis, in L: un modul cu bara pe peretele din stanga, sertare si inca un modul pe cel din spate, oglinda langa ele.
   Corpurile de pe peretele din stanga sunt rotite cu 90 de grade in motor; hainele lor se rotesc odata cu ele. */
import { cabinet } from '../lib/engine.mjs';
import { HANDLES_SHORT, draft, set } from './_house.mjs';

const open = { inaltime: 2300, adancime: 500, palId: 'nuc', palFrontId: 'nuc' };
const back = { spateVazut: true, soclu: 'plinta', led: true };
const D = 518;                                     // cat iese un modul de la perete (carcasa + spatele aplicat + 15 mm)
export default {
  name: 'room-dressing', rules: HANDLES_SHORT, appliances: [],
  shots: { camera: { size: [2400, 1600], eye: [4.68, 1.42, 5.03], yaw: -36, lens: 36.5, shift: [0, -0.052], focus: { distance: 5.4, fstop: 3.2 } } },
  draft: draft('dressing', 'Dressing', [
    cabinet('bara-stanga', 'dre_modul_bara', { ...open, latime: 1000, optiuni: { ...back, lateralaVazutaSt: true }, at: [268, 0, D + 502, 90] }),
    cabinet('sertare', 'dre_modul_sertare', { ...open, latime: 800, palFrontId: 'lac-ivoriu', sertare: 4, polite: 3, optiuni: { ...back, tipSertar: 'bile' }, at: [D + 402, 0, 268] }),
    cabinet('bara-dreapta', 'dre_modul_bara', { ...open, latime: 1000, polite: 2, optiuni: { ...back, lateralaVazutaDr: true }, at: [D + 1304, 0, 268] }),
    cabinet('oglinda', 'mob_oglinda', { latime: 520, inaltime: 1700, palId: 'nuc', palFrontId: 'nuc', at: [2790, 260, 13] }),
  ], { cotaMm: 2000, latimeMm: 1500, parapetMm: 500, inaltimeMm: 1900 }, { width: 5200 }),
  led: ['bara-stanga', 'sertare', 'bara-dreapta'].map((cabinet) => ({ cabinet, from: 0.5 })),
  set: set({
    depth: 6.8, curtain: null, skirting: [[2.36, 0, 5.2, 0], [0, 1.04, 0, 6.8]],
    light: {
      sun: { direction: [1, -0.32, -0.80], strength: 18 }, fill: { at: [2.3, 1.55, 6.6], size: [2.6, 2.1], power: 22 },
      extra: [
        { at: [2.2, 1.0, 6.4], to: [0, 1, -0.6], size: [3.0, 0.8], power: 20, color: '#fffaf3' },
        { at: [1.25, 2.36, 0.62], to: [0, 1, 0], size: [2.0, 0.5], power: 3, color: '#fff3e2' },      // tavanul de deasupra corpurilor inalte ar ramane murdar
      ],
    },
    props: [
      { do: 'clothes', rail: ['bara-stanga', 0], lengths: [0.98, 1.30], seed: 'lungi', palette: ['#e9e0d0', '#b89d7a', '#5a4636', '#d9cbb4', '#8b6a4c', '#7c7a64', '#efe8dc'], span: [0, 0.86] },
      { do: 'clothes', rail: ['bara-stanga', 1], lengths: [0.68, 0.92], seed: 'camasi', palette: ['#efe8dc', '#e4d9c6', '#d3c2a6', '#a7a08d', '#efe8dc', '#c9b79a'], span: [0.10, 1] },
      { do: 'clothes', rail: ['bara-dreapta', 0], lengths: [0.66, 0.86], seed: 'tricouri', span: [0, 0.74] },
      { do: 'clothes', rail: ['bara-dreapta', 1], lengths: [0.80, 1.12], seed: 'sacouri', palette: ['#3d332b', '#5a4636', '#8b6a4c', '#2f2a27', '#b89d7a', '#cfbfa5'], span: [0.12, 1] },
      /* politele de sus */
      { do: 'storage_box', shelf: ['bara-stanga', 1], at: [-0.25, 0, -0.22], size: [0.38, 0.22, 0.34] },
      { do: 'basket', shelf: ['bara-stanga', 1], at: [0.25, 0, -0.22], radius: 0.150, height: 0.19, oval: 1.15 },
      { do: 'rolled', shelf: ['bara-dreapta', 2], at: [-0.24, 0, -0.17], colors: ['#8a6a4a', '#d8c8ad', '#5d4635', '#b8956a', '#e6dccb'], radius: 0.056, length: 0.30, seed: 'pleduri' },
      { do: 'storage_box', shelf: ['bara-dreapta', 2], at: [0.25, 0, -0.22], size: [0.38, 0.20, 0.34], color: '#b9a37f' },
      /* jos */
      { do: 'storage_box', shelf: ['bara-stanga', 0], at: [0.25, 0, -0.22], size: [0.36, 0.20, 0.32], color: '#a98f6d' },
      { do: 'storage_box', shelf: ['bara-stanga', 0], at: [0.235, 0.205, -0.23], size: [0.32, 0.15, 0.30] },
      { do: 'basket', shelf: ['bara-dreapta', 0], at: [-0.25, 0, -0.22], radius: 0.165, height: 0.20, oval: 1.1, handles: false },
      { do: 'storage_box', shelf: ['bara-dreapta', 0], at: [0.25, 0, -0.22], size: [0.38, 0.21, 0.34] },
      { do: 'folded', shelf: ['bara-dreapta', 1], at: [-0.26, 0, -0.20], size: [0.31, 0.078, 0.27], colors: ['#5a4434', '#dccdb3'], seed: 'pulovere-c', loose: 0.9 },
      { do: 'folded', shelf: ['bara-dreapta', 1], at: [0.24, 0, -0.19], size: [0.28, 0.072, 0.27], colors: ['#cbb793'], seed: 'pulovere-d', loose: 0.7 },
      /* corpul din mijloc: polite cu stive diferite, sertare dedesubt */
      { do: 'folded', shelf: ['sertare', 1], at: [-0.20, 0, -0.20], size: [0.30, 0.080, 0.27], colors: ['#e2d5bf', '#8f6b47', '#6d7058'], seed: 'pulovere-a', loose: 0.8 },
      { do: 'handbag', shelf: ['sertare', 1], at: [0.19, 0, -0.17], yaw: -14 },
      { do: 'folded', shelf: ['sertare', 2], at: [-0.21, 0, -0.20], size: [0.27, 0.058, 0.26], colors: ['#efe8dc', '#c2ad8a', '#e4d9c6'], seed: 'camasi-stiva', loose: 0.5 },
      { do: 'hat', shelf: ['sertare', 2], at: [0.17, 0.058, -0.20], tilt: 0 },
      { do: 'vase', shelf: ['sertare', 3], at: [-0.24, 0, -0.20], height: 0.24, girth: 0.090, color: '#7d5f46', seed: 'dressing' },
      { do: 'storage_box', shelf: ['sertare', 3], at: [0.17, 0, -0.20], size: [0.32, 0.18, 0.30], color: '#d9ccb3' },
      { do: 'pouf', at: [1.62, 0, 1.95], radius: 0.29, height: 0.40 },
    ],
  }),
};
