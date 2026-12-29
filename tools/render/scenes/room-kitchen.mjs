/* Bucatarie in L, alta casa din aceeasi familie: lac salvie, blat si rafturi de stejar, manere de alama. Bratul scurt sta sub fereastra, cu
   chiuveta; bratul lung, pe peretele din spate, are cuptorul sub blat si o coloana inalta la capat. Coltul e un corp orb (partea deschisa ramane
   ascunsa dupa bratul scurt), inchis cu doua masti de 40 mm; mastile si taburetele sunt tot corpuri ale motorului. */
import { cabinet } from '../lib/engine.mjs';
import { HANDLES_SHORT, draft, set } from './_house.mjs';

const Z = 283, FACE = 583, CORNER = 40;                    // mijlocul carcasei fata de perete, fata fronturilor, masca de colt (mm)
const sage = { palId: 'stejar', palFrontId: 'lac-salvie-verde', blatId: 'blat-stejar' };
const HIGH = 760, oak = { palId: 'stejar', palFrontId: 'stejar', usi: 0, polite: 1, inaltime: HIGH, adancime: 300 };      // sus, aceeasi linie cu coloana (2,26 m)
const slide = { tipSertar: 'bile' }, shown = { deschidere: 'fara', spateVazut: true, led: true };
const open = (count) => ({ cells: [{ type: 'OPEN', fill: 'SHELVES', count }] });
const left = (from, width) => [Z, 0, from + width / 2, 90];            // un corp pe peretele din stanga, de la `from` spre privitor
const START = FACE + CORNER, END = START + 450 + 800 + 450 + 18;       // bratul scurt: de la masca de colt pana la laterala vazuta
const TALL = 2275, e = END / 1000, t = TALL / 1000, W = 5.4;           // unde incepe coloana; capetele celor doua brate si latimea camerei (m)
const TILE = '#dacfba', HOLE = [e - 1.5, e - 0.2];                     // faianta de 10 cm porneste intreaga de la capete; fereastra incepe si se termina pe rost

export default {
  name: 'room-kitchen', rules: HANDLES_SHORT,
  shots: { camera: { size: [2400, 1600], eye: [4.7, 1.42, 6.2], yaw: -33.2, lens: 36, shift: [0, -0.052], focus: { distance: 5.9, fstop: 3.2 } } },
  draft: draft('bucatarie', 'Bucătărie', [
    cabinet('colt', 'buc_baza', { ...sage, latime: 1075, at: [537.5, 0, Z], zones: { columns: [{ widthMm: 596, ...open(0) }, { cells: [{ type: 'DOOR', fill: 'SHELVES', count: 1, doorLeaves: 1 }] }] } }),
    cabinet('masca-spate', 'panou_umplere', { ...sage, latime: CORNER, inaltime: 738, at: [FACE + CORNER / 2, 122, FACE - 9] }),
    cabinet('masca-stanga', 'panou_umplere', { ...sage, latime: CORNER, inaltime: 738, at: [FACE - 9, 122, FACE + CORNER / 2, 90] }),
    cabinet('cuptor', 'buc_corp_cuptor', { ...sage, latime: 600, sertare: 0, at: [1375, 0, Z] }),
    cabinet('masca-cuptor', 'panou_umplere', { ...sage, latime: 596, inaltime: 138, at: [1375, 122, FACE - 9] }),
    cabinet('sertare', 'buc_sertare', { ...sage, latime: 600, sertare: 3, optiuni: slide, at: [1975, 0, Z] }),
    cabinet('coloana', 'buc_coloana', {
      ...sage, latime: 600, usi: 0, polite: 0, optiuni: { nisa: 0, usiStivuite: false, lateralaVazutaSt: true, lateralaVazutaDr: true }, at: [TALL + 318, 0, Z],
      zones: { columns: [{ cells: [{ type: 'DOOR', fill: 'SHELVES', count: 1 }, { type: 'DOOR', fill: 'SHELVES', count: 3, heightMm: 1343 }] }] },
    }),
    cabinet('usa-stanga', 'buc_baza', { ...sage, latime: 450, usi: 1, at: left(START, 450) }),
    cabinet('chiuveta', 'buc_chiuveta', { ...sage, latime: 800, at: left(START + 450, 800) }),
    cabinet('sertare-stanga', 'buc_sertare', { ...sage, latime: 450, sertare: 3, optiuni: { ...slide, lateralaVazutaSt: true }, at: left(START + 1250, 450) }),
    cabinet('raft-lung', 'buc_suspendat', { ...oak, latime: 1075, optiuni: shown, at: [537.5, 1500, 169], zones: { columns: [open(1), open(1)] } }),
    cabinet('hota', 'buc_suspendat', { ...sage, latime: 600, inaltime: HIGH, usi: 1, polite: 1, optiuni: { led: true }, at: [1375, 1500, 163] }),
    cabinet('raft-scurt', 'buc_suspendat', { ...oak, latime: 600, optiuni: shown, at: [1975, 1500, 169] }),
    cabinet('taburet', 'mob_taburet', { latime: 340, inaltime: 460, adancime: 340, palId: 'stejar', at: [3620, 0, 1070] }),
  ], { cotaMm: HOLE[0] * 1000, latimeMm: 1300, parapetMm: 1030, inaltimeMm: 1200 }, { width: W * 1000, next: [{ cotaMm: 3550, latimeMm: 1500, parapetMm: 100, inaltimeMm: 2130 }] }),
  led: ['raft-lung', 'hota', 'raft-scurt', { cabinet: 'raft-lung', from: 1.4, power: 0.3 }, { cabinet: 'raft-scurt', from: 1.4, power: 0.3 }],
  appliances: [
    { type: 'sink', cabinet: 'chiuveta', width: 0.56, depth: 0.36, tap: 0.035 }, { type: 'oven', cabinet: 'cuptor', clock: '' },
    { type: 'hob', cabinet: 'cuptor', width: 0.58, depth: 0.50 }, { type: 'hood', cabinet: 'hota' },
  ],
  set: set({
    depth: 7.0, exposure: -0.02, curtain: null, plinth: '#8a9d8a', window: { blind: { drop: 0.30, color: '#ddd0ba' }, next: [{ power: 100 }] }, skirting: [[t + 0.636, 0, W, 0], [0, e, 0, 7.0]],
    backsplash: [
      { from: [0, 0.9, 0], to: [0.075, 1.5, 0.009] }, { from: [0.075, 0.9, 0], to: [t, 1.5, 0.009] },                                  // peretele din spate
      { from: [0, 0.9, 0.009], to: [0.009, 1.5, HOLE[0] - 0.8] }, { from: [0, 0.9, HOLE[0] - 0.8], to: [0.009, 1.5, HOLE[0]] },          // in stanga: pana la fereastra,
      { from: [0, 0.9, HOLE[0]], to: [0.009, 1.0, e] },                                                                                 // apoi un singur rand, sub pervaz
    ].map((b) => ({ ...b, kind: 'faianta', color: TILE })),
    light: {
      sun: { direction: [1, -0.45, -0.50], strength: 17 }, window: { power: 80 }, fill: { at: [2.7, 1.55, 6.85], size: [3.0, 2.1], power: 28 },
      extra: [
        { at: [4.95, 1.2, 2.2], to: [-1, -0.14, -0.14], size: [1.6, 1.4], power: 7, spread: 40, color: '#fdfcff' },                     // fronturile bratului scurt privesc spre dreapta: un reflector ingust, doar pe ele
        { at: [5.3, 1.45, 1.7], to: [-1, -0.06, -0.30], size: [1.4, 1.5], power: 30, color: '#fbfcff' },                                 // laterala coloanei: altfel primeste doar lumina intoarsa de parchet
        { at: [2.6, 1.0, 6.5], to: [0, 1, -0.6], size: [3.4, 0.8], power: 18, color: '#fffaf3' },
      ],
    },
    props: [
      { do: 'rug', x0: 0.98, z0: 1.02, x1: 2.66, z1: 1.62, color: '#d6cab3', stripe: '#8b9279', seed: 'covor-salvie' },
      { do: 'towel', x: 1.24, y: 0.703, z: 0.625, stripe: '#7f8a6e' },
      /* pe blat: o veioza in colt, oala pe plita, uleiul si lingurile langa ea; la capatul dinspre privitor, fructele */
      { do: 'table_lamp', at: [0.30, 0.9, 0.30], height: 0.42, radius: 0.125, color: '#e2d6c2', power: 4, seed: 'veioza-colt' },
      { do: 'casserole', at: [1.52, 0.9055, 0.23], yaw: 18 },
      { do: 'bottle', at: [1.76, 0.9, 0.12], height: 0.28 },
      { do: 'utensils', at: [1.88, 0.9, 0.15] },
      { do: 'bowls', at: [2.12, 0.9, 0.24], count: 3, radius: 0.085 },
      { do: 'soap', at: [0.115, 0.9, 1.09], height: 0.17, color: '#7a5a3e', seed: 'chiuveta' },
      { do: 'fruit_bowl', at: [0.30, 0.904, 2.08] },
      /* pe pervaz, plante de bucatarie */
      { do: 'vase', at: [-0.045, 1.032, 1.02], height: 0.115, girth: 0.062, color: '#a9764f', seed: 'ghiveci-1' },
      { do: 'branch', at: [-0.045, 1.115, 1.02], height: 0.19, stems: 11, spread: 0.13, density: 13, leaf_size: [0.030, 0.0125], seed: 'busuioc' },
      { do: 'vase', at: [-0.045, 1.032, 1.93], height: 0.135, girth: 0.070, color: '#d9cdb9', seed: 'ghiveci-2' },
      { do: 'branch', at: [-0.045, 1.135, 1.93], height: 0.26, stems: 12, spread: 0.15, density: 18, leaf_size: [0.024, 0.0075], seed: 'rozmarin' },
      /* rafturile deschise, de jos in sus */
      { do: 'plates', shelf: ['raft-lung', 0], at: [-0.385, 0, -0.145], count: 7, radius: 0.118 },
      { do: 'bowls', shelf: ['raft-lung', 0], at: [-0.150, 0, -0.140], count: 4, radius: 0.078, color: '#a98a66' },
      { do: 'cup', shelf: ['raft-lung', 0], at: [0.095, 0, -0.11], yaw: 70, seed: 'r1' },
      { do: 'cup', shelf: ['raft-lung', 0], at: [0.205, 0, -0.13], yaw: 40, seed: 'r2' },
      { do: 'cup', shelf: ['raft-lung', 0], at: [0.315, 0, -0.11], yaw: 85, seed: 'r3' },
      { do: 'vase', shelf: ['raft-lung', 0], at: [0.435, 0, -0.14], height: 0.20, girth: 0.070, color: '#7d5f46', seed: 'raft-vas' },
      { do: 'canister', shelf: ['raft-lung', 1], at: [-0.420, 0, -0.14], radius: 0.056, height: 0.165 },
      { do: 'canister', shelf: ['raft-lung', 1], at: [-0.285, 0, -0.14], radius: 0.052, height: 0.135, color: '#b79c78' },
      { do: 'canister', shelf: ['raft-lung', 1], at: [-0.160, 0, -0.14], radius: 0.046, height: 0.105 },
      { do: 'bowl', shelf: ['raft-lung', 1], at: [0.285, 0, -0.15], radius: 0.128, height: 0.092, seed: 'castron' },
      { do: 'standing_books', shelf: ['raft-scurt', 0], at: [-0.262, 0, -0.05], specs: [[0.034, 0.245, 0.170, '#8a8f74'], [0.028, 0.225, 0.165, '#e2d6c1'], [0.040, 0.255, 0.175, '#7a4f33'], [0.026, 0.215, 0.160, '#cdb48c'], [0.032, 0.240, 0.170, '#5e4632']] },
      { do: 'bowls', shelf: ['raft-scurt', 0], at: [0.12, 0, -0.14], count: 3, radius: 0.092 },
      { do: 'basket', shelf: ['raft-scurt', 1], at: [-0.08, 0, -0.155], radius: 0.112, height: 0.19, oval: 1.45 },
      { do: 'candle', shelf: ['raft-scurt', 1], at: [0.20, 0, -0.13], height: 0.11 },
      { do: 'basket', shelf: ['raft-lung', -1], at: [-0.24, 0, -0.155], radius: 0.125, height: 0.18, oval: 1.55, seed: 'cos-sus' },
      { do: 'vase', shelf: ['raft-lung', -1], at: [0.26, 0, -0.15], height: 0.22, girth: 0.095, color: '#d9cdb9', seed: 'sus-vas' },
      /* coltul de masa */
      { do: 'round_table', at: [3.48, 0, 0.46], radius: 0.29, height: 0.74, wood: 'stejar' },
      { do: 'cup', at: [3.35, 0.741, 0.54], yaw: -30, seed: 'm1' },
      { do: 'vase', at: [3.54, 0.741, 0.40], height: 0.19, girth: 0.072, color: '#6b5443', seed: 'masa' },
      { do: 'branch', at: [3.54, 0.90, 0.40], height: 0.36, stems: 5, spread: 0.24, seed: 'masa-ramura' },
      { do: 'pendant', x: 3.48, y: 1.66, z: 0.46, ceiling: 2.6, radius: 0.19, power: 3 },
      { do: 'tree', at: [0.46, 0, 3.22], height: 1.50, pot: [0.17, 0.32], seed: 'bucatarie-copac' },
    ],
    boards: [
      { name: 'Tocator mare', wood: 'nuc', shape: 'round', size: [0.29, 0.40], x: 0.70, angle: 10, z: 0.012 },
      { name: 'Tocator mic', wood: 'stejar', shape: 'handle', size: [0.19, 0.24, 0.10], x: 0.83, angle: 12, z: 0.042 },
    ],
  }),
};
