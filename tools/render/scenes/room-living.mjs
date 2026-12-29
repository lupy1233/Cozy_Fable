/* Living: perete media cu corpuri joase, rafturi de nuc si cateva usi inchise; usile de jos si comoda TV se opresc la aceeasi linie.
   Fereastra e in dreapta, iar privirea vine putin din stanga. */
import { cabinet } from '../lib/engine.mjs';
import { HANDLES_SHORT, draft, set } from './_house.mjs';

const C = 3620, c = C / 1000;          // mijlocul peretelui media; fereastra e la x = 6,1 m
const shelf = {
  latime: 800, inaltime: 2100, adancime: 350, usi: 0, polite: 0, palId: 'nuc', palFrontId: 'lac-ivoriu', optiuni: { spateVazut: true, soclu: 'plinta', led: true },
  zones: { columns: [{ cells: [{ type: 'OPEN', fill: 'SHELVES', count: 3 }, { type: 'DOOR', fill: 'SHELVES', count: 0, heightMm: 442 }] }] },
};
export default {
  name: 'room-living', rules: HANDLES_SHORT, appliances: [],
  shots: { camera: { size: [2400, 1600], eye: [c - 1.55, 1.38, 5.9], yaw: 14.5, lens: 34, shift: [0, -0.040], focus: { distance: 5.6, fstop: 3.2 } } },
  draft: draft('living', 'Living', [
    cabinet('raft-stanga', 'liv_biblioteca', { ...shelf, at: [C - 1350, 0, 193] }),
    cabinet('tv', 'liv_comoda_tv', { latime: 1900, inaltime: 460, adancime: 400, usi: 0, sertare: 0, polite: 0, palId: 'nuc', palFrontId: 'lac-ivoriu', optiuni: { soclu: 'plinta', tipSertar: 'bile' }, at: [C, 0, 203], zones: { columns: [1, 2, 3].map(() => ({ cells: [{ type: 'DRAWERS', count: 1 }] })) } }),
    cabinet('raft-dreapta', 'liv_biblioteca', { ...shelf, at: [C + 1350, 0, 193] }),
  ], { cotaMm: 1320 }, { right: true }),
  led: [{ cabinet: 'raft-stanga', from: 0.6 }, { cabinet: 'raft-dreapta', from: 0.6 }],
  set: set({
    light: { sun: { direction: [-1, -0.25, -0.42] }, extra: [{ at: [c - 0.4, 1.0, 7.3], to: [0, 1, -0.6], size: [4.2, 0.8], power: 36, color: '#fffaf3' }] },
    props: [
      { do: 'screen', x: c - 0.62, y: 0.88, width: 1.24, height: 0.71, kind: 'vaze', seed: 'ecran-vaze' },
      { do: 'rug', x0: c - 1.45, z0: 1.02, x1: c + 1.45, z1: 3.1, color: '#cfc1a9', stripe: '#cfc1a9', seed: 'covor-living' },
      { do: 'armchair', at: [c + 1.50, 0, 1.84], yaw: -58 },
      { do: 'throw_pillow', at: [c + 1.48, 0.425, 1.86], size: 0.40, color: '#8a8568', tilt: 21, yaw: -58 },
      { do: 'floor_lamp', at: [c - 2.16, 0, 0.55] },
      { do: 'round_table', at: [c - 0.05, 0.012, 1.95], radius: 0.40, height: 0.34 },
      { do: 'round_table', at: [c - 0.66, 0.012, 2.22], radius: 0.26, height: 0.42 },
      { do: 'books', at: [c - 0.14, 0.353, 1.90], specs: [[0.27, 0.20, 0.028, '#d8cab1', 0], [0.23, 0.17, 0.022, '#7a4f33', 7]], yaw: -18 },
      { do: 'bowl', at: [c + 0.14, 0.353, 2.08], radius: 0.095, height: 0.055 },
      { do: 'cup', at: [c - 0.66, 0.433, 2.20], yaw: 40 },
      { do: 'tree', at: [c + 2.05, 0, 0.52], height: 1.55, pot: [0.17, 0.34], seed: 'living-copac' },
      { do: 'table_lamp', shelf: ['tv', -1], at: [-0.76, 0, -0.20] },
      { do: 'vase', shelf: ['tv', -1], at: [0.76, 0, -0.19], height: 0.24, girth: 0.090, color: '#8a6a4d' },
      /* raftul din stanga, de jos in sus: etajele 1..4 sunt deschise */
      { do: 'storage_box', shelf: ['raft-stanga', 1], at: [-0.17, 0, -0.17], size: [0.34, 0.22, 0.27] },
      { do: 'basket', shelf: ['raft-stanga', 1], at: [0.19, 0, -0.18], radius: 0.125, height: 0.20, oval: 1.2 },
      { do: 'standing_books', shelf: ['raft-stanga', 2], at: [-0.34, 0, -0.08], specs: [[0.032, 0.235, 0.165, '#7a4f33'], [0.026, 0.215, 0.160, '#d9cbb2'], [0.040, 0.245, 0.170, '#4a3a2e'], [0.024, 0.205, 0.155, '#b89a74'], [0.034, 0.230, 0.165, '#e5dac6'], [0.028, 0.220, 0.160, '#8b7a5c']] },
      { do: 'small_frame', shelf: ['raft-stanga', 2], at: [0.13, 0, -0.19], width: 0.20, height: 0.25, yaw: 4 },
      { do: 'cup', shelf: ['raft-stanga', 2], at: [0.30, 0, -0.10], handle: false, color: '#b79c78' },
      { do: 'vase', shelf: ['raft-stanga', 3], at: [-0.19, 0, -0.15], height: 0.27, girth: 0.092, color: '#ddd1bc', seed: 'raft-a' },
      { do: 'books', shelf: ['raft-stanga', 3], at: [0.16, 0, -0.15], specs: [[0.25, 0.18, 0.030, '#d3c3a6', 0], [0.23, 0.17, 0.024, '#8b6a4c', 4], [0.20, 0.15, 0.020, '#e9dfcd', -6]], yaw: 4 },
      { do: 'bowl', shelf: ['raft-stanga', 3], at: [0.16, 0.0745, -0.15], radius: 0.062, height: 0.042 },
      { do: 'standing_books', shelf: ['raft-stanga', 4], at: [0.13, 0, -0.09], specs: [[0.030, 0.225, 0.160, '#c7b18f'], [0.036, 0.240, 0.165, '#5e4632'], [0.024, 0.210, 0.155, '#e3d8c4'], [0.030, 0.230, 0.160, '#94795a'], [0.028, 0.220, 0.160, '#d8cab1']] },
      { do: 'bowl', shelf: ['raft-stanga', 4], at: [-0.15, 0, -0.15], radius: 0.12, height: 0.075 },
      /* raftul din dreapta */
      { do: 'books', shelf: ['raft-dreapta', 1], at: [-0.17, 0, -0.16], specs: [[0.27, 0.20, 0.034, '#5a4434', 0], [0.25, 0.185, 0.028, '#d8c9ae', -5], [0.23, 0.17, 0.024, '#a3825c', 4]], yaw: -3 },
      { do: 'storage_box', shelf: ['raft-dreapta', 1], at: [0.18, 0, -0.17], size: [0.32, 0.22, 0.27], color: '#b9a37f' },
      { do: 'vase', shelf: ['raft-dreapta', 2], at: [-0.20, 0, -0.14], height: 0.22, girth: 0.098, color: '#7d5f46', seed: 'raft-b' },
      { do: 'standing_books', shelf: ['raft-dreapta', 2], at: [0.04, 0, -0.08], specs: [[0.034, 0.240, 0.165, '#e2d6c1'], [0.028, 0.220, 0.160, '#a3825c'], [0.038, 0.250, 0.170, '#6a4a33'], [0.026, 0.210, 0.155, '#cbb796'], [0.030, 0.235, 0.160, '#3f332a'], [0.026, 0.215, 0.155, '#ddd0b8'], [0.034, 0.240, 0.165, '#8b7a5c']] },
      { do: 'small_frame', shelf: ['raft-dreapta', 3], at: [-0.17, 0, -0.20], width: 0.24, height: 0.30, seed: 'rama-b', yaw: -4, kind: 'arce' },
      { do: 'candle', shelf: ['raft-dreapta', 3], at: [0.10, 0, -0.12], height: 0.12 },
      { do: 'candle', shelf: ['raft-dreapta', 3], at: [0.175, 0, -0.15], height: 0.08 },
      { do: 'cup', shelf: ['raft-dreapta', 3], at: [0.28, 0, -0.12], handle: false, color: '#cdbb9c' },
      { do: 'basket', shelf: ['raft-dreapta', 4], at: [0.13, 0, -0.17], radius: 0.13, height: 0.19, oval: 1.3 },
      { do: 'books', shelf: ['raft-dreapta', 4], at: [-0.20, 0, -0.15], specs: [[0.25, 0.18, 0.028, '#8b6a4c', 0], [0.23, 0.17, 0.024, '#e3d8c4', 6]], yaw: 5 },
    ],
  }),
};
