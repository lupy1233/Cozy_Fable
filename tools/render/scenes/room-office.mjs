/* Birou acasa, langa fereastra: masa de lucru cu sertare, raft pe perete, raft inalt; privit din dreapta. La fereastra, stor de in. */
import { cabinet } from '../lib/engine.mjs';
import { HANDLES_SHORT, draft, set } from './_house.mjs';

const C = 2080, c = C / 1000;                // mijlocul mobilei; fereastra e la x = 0, chiar langa masa
const walnut = { palId: 'nuc', palFrontId: 'nuc' };
export default {
  name: 'room-office', rules: HANDLES_SHORT, appliances: [],
  shots: { camera: { size: [2400, 1600], eye: [c + 1.95, 1.45, 5.0], yaw: -24, lens: 34, shift: [0, -0.036], focus: { distance: 4.6, fstop: 3.2 } } },
  draft: draft('birou', 'Birou', [
    cabinet('birou', 'bir_birou', { latime: 1700, inaltime: 750, adancime: 620, ...walnut, at: [C - 480, 0, 313] }),
    cabinet('sertare', 'bir_corp_sertare', { latime: 420, inaltime: 600, adancime: 520, optiuni: { tipSertar: 'bile', soclu: 'plinta' }, at: [C + 135, 0, 293] }),
    cabinet('raft', 'raft', { latime: 760, inaltime: 2100, adancime: 320, polite: 5, ...walnut, optiuni: { spateVazut: true, soclu: 'plinta', led: true }, at: [C + 940, 0, 178] }),
    cabinet('raft-perete', 'bir_etajera', { latime: 1700, inaltime: 340, adancime: 250, polite: 0, ...walnut, optiuni: { spateVazut: true, soclu: 'fara' }, at: [C - 480, 1500, 143] }),
  ], { cotaMm: 620, latimeMm: 1700, inaltimeMm: 1650, parapetMm: 800 }),
  led: [{ cabinet: 'raft', from: 0.2 }],
  set: set({
    curtain: null, window: { blind: { drop: 0.52, color: '#cdbd9f' } },
    light: { sun: { direction: [1, -0.40, -0.30], strength: 14 } },
    props: [
      { do: 'laptop', shelf: ['birou', -1], at: [-0.16, 0, -0.33], yaw: 5 },
      { do: 'desk_lamp', shelf: ['birou', -1], at: [-0.68, 0, -0.40], yaw: -8 },
      { do: 'books', shelf: ['birou', -1], at: [0.38, 0, -0.30], specs: [[0.25, 0.18, 0.028, '#7a4f33', 0], [0.23, 0.17, 0.022, '#dccfb8', 6]], yaw: -10 },
      { do: 'cup', shelf: ['birou', -1], at: [0.12, 0, -0.20], yaw: 20 },
      { do: 'vase', shelf: ['birou', -1], at: [0.68, 0, -0.44], height: 0.17, girth: 0.080, color: '#cdbda3', seed: 'birou' },
      { do: 'canvas', x: c - 0.77, y: 0.965, width: 0.36, height: 0.46, seed: 'birou-tablou', mat: 0.045, kind: 'pietre' },
      { do: 'chair', at: [c - 0.36, 0.0, 1.14], yaw: 148 },
      { do: 'basket', at: [c - 1.08, 0.0, 0.34], radius: 0.145, height: 0.27, handles: false },
      { do: 'pouf', at: [c + 1.74, 0, 0.66], radius: 0.25, height: 0.38, color: '#a88f6d' },
      { do: 'picture', x: c + 1.58, y: 1.10, width: 0.46, height: 0.62, seed: 'birou-ramura' },
      /* raftul de pe perete */
      { do: 'standing_books', shelf: ['raft-perete', 0], at: [-0.79, 0, -0.05], specs: [[0.034, 0.235, 0.160, '#4a3a2e'], [0.026, 0.215, 0.155, '#d9cbb2'], [0.032, 0.245, 0.165, '#8b6a4c'], [0.024, 0.205, 0.150, '#e5dac6'], [0.030, 0.225, 0.160, '#b89a74'], [0.036, 0.240, 0.165, '#7a4f33'], [0.026, 0.210, 0.150, '#d6c7ac']] },
      { do: 'bowl', shelf: ['raft-perete', 0], at: [-0.26, 0, -0.12], radius: 0.095, height: 0.06 },
      { do: 'storage_box', shelf: ['raft-perete', 0], at: [0.22, 0, -0.125], size: [0.30, 0.17, 0.20] },
      { do: 'small_frame', shelf: ['raft-perete', 0], at: [0.55, 0, -0.16], width: 0.17, height: 0.22, seed: 'rama-birou', yaw: -5, kind: 'forme' },
      { do: 'cup', shelf: ['raft-perete', 0], at: [0.74, 0, -0.10], handle: false, color: '#b79c78' },
      { do: 'vase', shelf: ['raft-perete', -1], at: [-0.62, 0, -0.12], height: 0.17, girth: 0.075, color: '#7d5f46', seed: 'sus' },
      /* raftul inalt, de jos in sus */
      { do: 'basket', shelf: ['raft', 0], at: [0, 0, -0.165], radius: 0.13, height: 0.21, oval: 1.7 },
      { do: 'storage_box', shelf: ['raft', 1], at: [-0.17, 0, -0.16], size: [0.32, 0.22, 0.26] },
      { do: 'storage_box', shelf: ['raft', 1], at: [0.17, 0, -0.16], size: [0.32, 0.22, 0.26], color: '#b9a37f' },
      { do: 'standing_books', shelf: ['raft', 2], at: [-0.33, 0, -0.08], specs: [[0.036, 0.245, 0.170, '#e2d6c1'], [0.028, 0.220, 0.160, '#a3825c'], [0.034, 0.250, 0.170, '#5e4632'], [0.026, 0.210, 0.155, '#cbb796'], [0.030, 0.235, 0.160, '#3f332a'], [0.028, 0.225, 0.160, '#d6c7ac'], [0.034, 0.240, 0.165, '#8b6a4c']] },
      { do: 'cup', shelf: ['raft', 2], at: [0.10, 0, -0.12], handle: false, color: '#d8cab2' },
      { do: 'vase', shelf: ['raft', 2], at: [0.24, 0, -0.15], height: 0.22, girth: 0.085, color: '#8a6a4d', seed: 'raft-c' },
      { do: 'small_frame', shelf: ['raft', 3], at: [-0.15, 0, -0.19], width: 0.21, height: 0.27, seed: 'rama-d', yaw: 5, kind: 'arce' },
      { do: 'books', shelf: ['raft', 3], at: [0.17, 0, -0.16], specs: [[0.25, 0.18, 0.030, '#6a4a33', 0], [0.23, 0.17, 0.026, '#dccfb8', 5], [0.21, 0.155, 0.020, '#b4946c', -4]], yaw: -4 },
      { do: 'standing_books', shelf: ['raft', 4], at: [-0.02, 0, -0.08], specs: [[0.030, 0.225, 0.160, '#c7b18f'], [0.036, 0.240, 0.165, '#4a3a2e'], [0.026, 0.215, 0.155, '#e3d8c4'], [0.032, 0.235, 0.160, '#94795a'], [0.028, 0.220, 0.155, '#7a4f33'], [0.034, 0.245, 0.165, '#d8cab1'], [0.026, 0.210, 0.150, '#a3825c']] },
      { do: 'bowls', shelf: ['raft', 4], at: [-0.21, 0, -0.15], count: 3 },
      { do: 'bowl', shelf: ['raft', 5], at: [-0.10, 0, -0.16], radius: 0.125, height: 0.08 },
      { do: 'candle', shelf: ['raft', 5], at: [0.18, 0, -0.14] },
      { do: 'candle', shelf: ['raft', 5], at: [0.25, 0, -0.17], height: 0.13 },
    ],
  }),
};
