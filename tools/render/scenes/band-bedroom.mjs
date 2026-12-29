/* Dormitorul, ca banda lata la sfarsitul paginii: un dulap, patul si o lampa in stanga; treimea din dreapta e doar perete si lumina
   (acolo sta un cartus de nuc). Nicio mobila nu e taiata de marginea imaginii. */
import { cabinet } from '../lib/engine.mjs';
import { HANDLES, draft, set } from './_house.mjs';
import { WALL, bed, made, stand } from './room-bedroom.mjs';

const BED = 3300, b = BED / 1000;
export default {
  name: 'band-bedroom', rules: HANDLES, appliances: [],
  shots: { banda: { size: [2880, 1108], eye: [4.05, 1.32, 8.4], yaw: -2, lens: 35.5, shift: [0.030, -0.0475], focus: { distance: 7.0, fstop: 3.2 } } },
  turned: ['pat/0:0', 'pat/0:1'],
  draft: draft('dormitor', 'Dormitor', [
    cabinet('dulap', 'dor_dulap', { latime: 1400, inaltime: 2200, adancime: 560, usi: 4, optiuni: { soclu: 'plinta' }, at: [BED - 1880, 0, 283] }),
    cabinet('noptiera-stanga', 'dor_noptiera', { ...stand, at: [BED - 955, 260, 203] }),
    cabinet('pat', 'mob_pat', { ...bed, at: [BED, 0, 1078] }),
    cabinet('noptiera-dreapta', 'dor_noptiera', { ...stand, at: [BED + 955, 260, 203] }),
  ], { cotaMm: 1250, latimeMm: 2000 }, { width: 8600 }),
  set: set({
    depth: 9.6, curtain: { x: 0.115, z: [0.16, 1.02], top: 2.565, color: '#dccfb9', rod: [0.06, 3.4] },      // bara sus, langa tavan: in afara cadrului
    style: { back: WALL },
    light: {
      sun: { direction: [1, -0.17, -0.42], strength: 15 }, fill: { power: 60, size: [5.0, 2.1] },
      extra: [{ at: [4.4, 1.0, 9.2], to: [0, 1, -0.6], size: [5.6, 0.8], power: 60, color: '#fffaf3' }],
    },
    props: [
      ...made(b),
      { do: 'canvas', x: b - 0.52, y: 1.34, width: 1.04, height: 0.64, seed: 'dormitor', mat: 0.06 },
      { do: 'books', shelf: ['noptiera-stanga', -1], at: [-0.03, 0, -0.17], specs: [[0.22, 0.16, 0.026, '#7a4f33', 0], [0.20, 0.145, 0.020, '#dccfb8', 9]], yaw: 8 },
      { do: 'table_lamp', shelf: ['noptiera-dreapta', -1], at: [0.02, 0, -0.20], height: 0.40 },
      { do: 'rug', x0: b + 0.84, z0: 0.80, x1: b + 1.54, z1: 1.92, color: '#d6c9b2', stripe: '#d6c9b2', seed: 'covor-pat' },
    ].filter((p) => p.do !== 'wall_lamp' || p.x < b),
  }),
};
