/* Cadru apropiat: un sertar de nuc pe jumatate deschis, cu manerul de alama, tacamuri si servete de in. Cele trei corpuri cu sertare vin din
   motor; sertarul de sus al celui din mijloc e tras in afara cu OPEN mm, cu tot cu cutia si sinele lui (starea `boards`). */
import { cabinet } from '../lib/engine.mjs';
import { CENTRE as C, HANDLES, c, draft, set } from './_house.mjs';

const OPEN = 390, Z = 283;
const drawers = { latime: 600, sertare: 3, palFrontId: 'nuc', optiuni: { tipSertar: 'bile' } };
const still = Object.fromEntries(['SIDE', 'END_PANEL', 'TOP', 'RAIL', 'BOTTOM', 'SHELF', 'FIXED_SHELF', 'BACK_PANEL', 'BACK_BOARD', 'PLINTH', 'DOOR', 'DIVIDER', 'DRAWER_FRONT', 'BOX_SIDE', 'BOX_FRONT', 'BOX_BACK', 'BOX_BOTTOM'].map((k) => [k, 0]));
export default {
  name: 'detail-drawer', rules: HANDLES, appliances: [],
  whole: ['stanga', 'dreapta'],
  explode: {
    kinds: still,
    tune: ({ kind, level }) => (level === 2 && (kind === 'DRAWER_FRONT' || kind.startsWith('BOX_')) ? [0, 0, OPEN] : [0, 0, 0]),
  },
  draft: draft('bucatarie', 'Bucătărie', [
    cabinet('stanga', 'buc_sertare', { ...drawers, at: [C - 600, 0, Z] }),
    cabinet('mijloc', 'buc_sertare', { ...drawers, at: [C, 0, Z] }),
    cabinet('dreapta', 'buc_sertare', { ...drawers, at: [C + 600, 0, Z] }),
  ], { cotaMm: 500, latimeMm: 2200, parapetMm: 700, inaltimeMm: 1700 }),
  shots: { sertar: { size: [1800, 1200], eye: [c + 0.56, 1.70, 1.66], yaw: -34, pitch: -42, lens: 50, shift: [0, -0.018], focus: { distance: 1.20, fstop: 4.0 } } },
  set: set({
    curtain: null, exposure: 0.0,
    grain: { nuc: { pores: 0.30, pore: [46, 1500, 1500], fibre: 0.28 }, stejar: { pores: 0.26, pore: [46, 1400, 1400] } },
    backsplash: { from: [0, 0.9, 0], to: [6.1, 1.5, 0.014], kind: 'piatra' },
    light: { sun: { direction: [1, -0.47, -0.20], strength: 16, softness: 1.4 }, window: { power: 92 }, fill: { power: 13 }, extra: [] },
    props: [
      { do: 'cutlery_tray', at: [c - 0.100, 0.6335, 0.690], width: 0.29, depth: 0.35, metal: 'alama', rough: 0.32, back: 0.030 },
      { do: 'folded', at: [c + 0.149, 0.6335, 0.790], size: [0.165, 0.017, 0.190], colors: ['#d8c8ad', '#8b8567', '#e2d6c1', '#b0906a'], seed: 'servete-1', loose: 0.5 },
      { do: 'rolled', at: [c + 0.149, 0.6335, 0.590], colors: ['#dccfb8', '#a9855f', '#e6dccb'], radius: 0.027, length: 0.165, rows: 1, seed: 'servete-2' },
      { do: 'fruit_bowl', at: [c + 0.20, 0.9, 0.335] },
      { do: 'cup', at: [c - 0.16, 0.9, 0.22], yaw: 40 },
    ],
  }),
};
