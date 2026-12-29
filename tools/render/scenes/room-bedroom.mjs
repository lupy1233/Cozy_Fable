/* Dormitor: patul intre doua dulapuri inalte, cu noptiere suspendate, pe un perete mai inchis; privit din dreapta */
import { cabinet } from '../lib/engine.mjs';
import { c, CENTRE as C, HANDLES, draft, set } from './_house.mjs';

export const WALL = '#9a8f7c';          // peretele din spatele patului: lut inchis, linistit
export const tall = { latime: 700, inaltime: 2200, adancime: 560, usi: 2, optiuni: { soclu: 'plinta' } };
export const stand = { latime: 400, inaltime: 300, adancime: 400, usi: 0, sertare: 1, palId: 'nuc', palFrontId: 'nuc', optiuni: { soclu: 'fara', deschidere: 'push' } };
export const bed = { latime: 1480, inaltime: 1050, adancime: 2150, palId: 'nuc', palFrontId: 'nuc' };
/* patul facut si lumina de deasupra noptierelor; x = mijlocul patului (m) */
export const made = (x) => [
  { do: 'bedding', x, z0: 0.035, z1: 2.125, width: 1.41, top: 0.475, mattress: 0.235, frame: [1.48, 0.30, 2.153], duvet: '#ddd0ba', throw: '#7c5a3f', front: '#b79a76' },
  { do: 'wall_lamp', x: x - 0.945, y: 1.22 },
  { do: 'wall_lamp', x: x + 0.945, y: 1.22 },
];
export default {
  name: 'room-bedroom', rules: HANDLES, appliances: [],
  shots: { camera: { size: [2400, 1600], eye: [c + 1.42, 1.42, 6.3], yaw: -13, lens: 36, shift: [0, -0.050], focus: { distance: 5.2, fstop: 3.2 } } },
  /* lateralele patului au un singur capat cantuit; productia il pune la tablie, aici il intoarcem spre privitor */
  turned: ['pat/0:0', 'pat/0:1'],
  draft: draft('dormitor', 'Dormitor', [
    cabinet('dulap-stanga', 'dor_dulap', { ...tall, at: [C - 1500, 0, 283] }),
    cabinet('noptiera-stanga', 'dor_noptiera', { ...stand, at: [C - 945, 260, 203] }),
    cabinet('pat', 'mob_pat', { ...bed, at: [C, 0, 1078] }),
    cabinet('noptiera-dreapta', 'dor_noptiera', { ...stand, at: [C + 945, 260, 203] }),
    cabinet('dulap-dreapta', 'dor_dulap', { ...tall, at: [C + 1500, 0, 283] }),
  ]),
  set: set({
    style: { back: WALL },
    props: [
      ...made(c),
      { do: 'canvas', x: c - 0.52, y: 1.34, width: 1.04, height: 0.64, seed: 'dormitor', mat: 0.06 },
      { do: 'books', shelf: ['noptiera-stanga', -1], at: [-0.03, 0, -0.17], specs: [[0.22, 0.16, 0.026, '#7a4f33', 0], [0.20, 0.145, 0.020, '#dccfb8', 9]], yaw: 8 },
      { do: 'cup', shelf: ['noptiera-stanga', -1], at: [0.115, 0, -0.12], handle: true, yaw: 50 },
      { do: 'vase', shelf: ['noptiera-dreapta', -1], at: [0.04, 0, -0.19], height: 0.20, girth: 0.075, color: '#e2d6c2', seed: 'noapte' },
      { do: 'candle', shelf: ['noptiera-dreapta', -1], at: [-0.10, 0, -0.13], height: 0.075 },
      { do: 'rug', x0: c - 1.55, z0: 1.05, x1: c + 1.55, z1: 3.15, color: '#d6c9b2', stripe: '#d6c9b2', seed: 'covor-dormitor' },
    ],
  }),
};
