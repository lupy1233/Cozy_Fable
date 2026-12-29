/* Bucataria din prima pagina: un perete de 3,54 m intr-un apartament, cu coloana de cuptor si coloana inalta la capat.
   Cotele sunt in mm, in sistemul camerei din motor (x la dreapta, y in sus, z spre privitor; peretele din spate e z = 0).
   Regula casei: placile vin din motor si nu se ating pentru aspect. Tot ce e aici in plus (electrocasnice, faianta, obiecte,
   lumina) se adauga langa ele. */
import { cabinet } from '../lib/engine.mjs';

const Z = 283, ZW = 163;          // mijlocul carcasei: spatele aplicat (2,5 mm) ramane la jumatate de milimetru de perete
const UP = 1490, UP_H = 770;      // banda de sus: aceeasi linie la suspendate, la usa de peste cuptor si la coloana

const cabinets = [
  cabinet('chiuveta', 'buc_chiuveta', { latime: 800, at: [400, 0, Z] }),
  cabinet('sertare', 'buc_sertare', { latime: 600, sertare: 3, optiuni: { tipSertar: 'bile' }, at: [1100, 0, Z] }),
  cabinet('plita', 'buc_sertare', { latime: 900, sertare: 3, optiuni: { tipSertar: 'bile' }, at: [1850, 0, Z] }),
  cabinet('cuptor', 'buc_coloana', { latime: 600, usi: 2, polite: 2, palFrontId: 'nuc', optiuni: { nisa: 600, lateralaVazutaSt: true }, at: [2618, 0, Z] }),
  cabinet('coloana', 'buc_coloana', {
    latime: 600, usi: 0, polite: 0, palFrontId: 'nuc', optiuni: { nisa: 0, usiStivuite: false, lateralaVazutaDr: true }, at: [3218, 0, Z],
    zones: { columns: [{ cells: [{ type: 'DOOR', fill: 'SHELVES', count: 1 }, { type: 'DOOR', fill: 'SHELVES', count: 3, heightMm: 1343 }] }] },
  }),
  cabinet('sus-stanga', 'buc_suspendat', { latime: 800, inaltime: UP_H, usi: 2, polite: 2, optiuni: { led: true }, at: [400, UP, ZW] }),
  cabinet('nisa', 'buc_suspendat', { latime: 600, inaltime: UP_H, usi: 0, polite: 1, palId: 'nuc', optiuni: { deschidere: 'fara', spateVazut: true, led: true }, at: [1100, UP, ZW + 16] }),
  cabinet('sus-dreapta', 'buc_suspendat', { latime: 900, inaltime: UP_H, usi: 2, polite: 2, optiuni: { led: true }, at: [1850, UP, ZW] }),
  cabinet('masa', 'mob_masa', { latime: 1500, adancime: 800, palId: 'nuc', palFrontId: 'nuc', at: [2400, 0, 4250] }),
];

export default {
  name: 'hero-kitchen',
  draft: {
    camere: [{
      id: 'camera', nume: 'Bucătărie', tip: 'bucatarie',
      pereti: [{ id: 'A', x0: 0, z0: 0, x1: 5200, z1: 0, heightMm: 2600 }, { id: 'B', x0: 0, z0: 0, x1: 0, z1: 4600, heightMm: 2600 }],
      goluri: [{ perete: 'B', fel: 'WINDOW', cotaMm: 1000, latimeMm: 1500, inaltimeMm: 1500, parapetMm: 850 }],
    }],
    corpuri: cabinets, extra: [], ajustari: {},
  },
  /* manerele ies din regulile de productie ale motorului: bara cu gauri la 320 mm, sus pe sertare */
  rules: { handles: { holes: 'BAR', spacingMm: 320, drawer: 'TOP', drawerTopMm: 60 } },
  /* piesele care nu se desfac (masa e a camerei, nu a bucatariei din poveste) */
  whole: ['masa'],
  led: ['sus-stanga', 'nisa', 'sus-dreapta'],
  appliances: [
    { type: 'sink', cabinet: 'chiuveta' },
    { type: 'hob', cabinet: 'plita' },
    { type: 'hood', cabinet: 'sus-dreapta' },
    { type: 'oven', cabinet: 'cuptor' },
  ],
  /* desfacerea: directia fiecarei placi e cea din vizualizator (pose.ts), marimea se scade pe fel, iar corpurile se departeaza
     intai intre ele, ca vecinii sa nu treaca unul prin altul (mm) */
  explode: {
    kinds: {
      SIDE: 0.2, END_PANEL: 0.34, TOP: 0.3, RAIL: 0.42, BOTTOM: 0.42, SHELF: 0.3, FIXED_SHELF: 0.3, BACK_PANEL: 0.3, BACK_BOARD: 0.35, PLINTH: 0.5,
      DOOR: 0.62, DRAWER_FRONT: 0.5, BOX_SIDE: 0.36, BOX_FRONT: 0.36, BOX_BACK: 0.36, BOX_BOTTOM: 0.36,
    },
    apart: { DRAWER_FRONT: 0.75, BOX_SIDE: 0.6, BOX_FRONT: 0.5, BOX_BACK: 0.5, BOX_BOTTOM: 1.6 },
    cabinets: {
      chiuveta: [80, 130, 330], sertare: [186, 130, 290], plita: [290, 130, 240], cuptor: [442, 90, 200], coloana: [596, 90, 170],
      'sus-stanga': [72, 60, 220], nisa: [181, 60, 190], 'sus-dreapta': [290, 60, 160],
    },
    worktop: [186, 330, 280],
    appliances: { oven: [442, 90, 470], hob: [186, 330, 280], sink: [186, 330, 280], hood: [290, -30, 160], plinth: [300, 20, 420] },
    /* fronturile din stanga ies mai mult decat cele din dreapta, iar sertarele de jos mai mult decat cele de sus: privirea trece
       printre ele pana la placile carcasei */
    tune: ({ kind, position, level }) => {
      if (kind === 'DOOR') return [0, 0, position === 'LEFT' ? 130 : 0];
      if (kind === 'DRAWER_FRONT' || kind.startsWith('BOX_')) return [0, 0, (2 - level) * 70];
      return [0, 0, 0];
    },
  },
  /* camera, lumina si obiectele (kit/*.py); cotele de aici sunt in metri */
  set: {
    depth: 7.4,
    style: { wall: '#eee7da', ceiling: '#f3eee4', window: '#efe9dd' },
    skirting: [[3.536, 0, 5.2, 0], [0, 0.6, 0, 7.4]],
    backsplash: { from: [0, 0.9, 0], to: [2.3, 1.49, 0.014], kind: 'piatra' },
    curtain: { x: 0.10, z: [1.86, 3.05], top: 2.46, rod: [0.62, 3.20], color: '#d6c9b3' },
    light: {
      sun: { direction: [1, -0.36, -0.44], strength: 15, softness: 0.9, color: '#ffe0b8' },
      window: { power: 125, color: '#fff9f0' }, fill: { power: 32, color: '#fff8ee' }, world: 0.10, sky: 3.0, under: { power: 1.6, color: '#ffcf98' },
      extra: [
        { shots: ['desktop', 'poveste'], at: [2.3, 1.5, 4.9], to: [-0.86, -0.26, -0.44], size: [2.0, 2.0], power: 62, color: '#fffaf3' },
        { at: [2.9, 1.0, 7.1], to: [0, 1, -0.6], size: [3.6, 0.8], power: 42, color: '#fffaf3' },
      ],
    },
    exposure: 0.15, balance: [5850, -2],
    sketch: {
      paper: '#faf5eb', margin: { poveste: 0.012 }, walls: { poveste: 0.30 },
      dims: [
        { axis: 'x', of: ['chiuveta', 'coloana'], y: 2.44, z: 0.583, witness: [0, -0.16, 0], along: 0.56 },
        { axis: 'y', of: ['coloana', 'coloana'], x: 3.80, z: 0.583, witness: [-0.22, 0, 0], side: -1 },
        { axis: 'x', of: ['chiuveta', 'chiuveta'], y: 0, z: 0.86, witness: [0, 0, -0.25], side: -1, shots: ['desktop', 'poveste'] },
        { axis: 'x', of: ['sertare', 'sertare'], y: 0, z: 0.86, witness: [0, 0, -0.25], side: -1, shots: ['desktop', 'poveste'] },
        { axis: 'x', of: ['plita', 'plita'], y: 0, z: 0.86, witness: [0, 0, -0.25], side: -1, shots: ['desktop', 'poveste'] },
        { axis: 'x', of: ['cuptor', 'coloana'], y: 0, z: 0.86, witness: [0, 0, -0.25], side: -1 },
      ],
      floor: [[3.4, 2.35, 0.95], [1.9, 2.75, 0.8], [4.1, 1.75, 0.7]],
      guides: [[[0, 2.26, 0.583], [3.536, 2.26, 0.583]], [[0, 0.9, 0.603], [2.3, 0.9, 0.603]], [[0, 0, 0.583], [3.536, 0, 0.583]], [[3.536, 0, 0.583], [3.536, 2.26, 0.583]]],
    },
    /* on: 'mobila' = dispare cand bucataria se desface; 'camera' = ramane in toate starile; shots / states = doar in cadrele / starile numite */
    props: [
      { do: 'rug', on: 'camera', shots: ['desktop', 'telefon'], x0: 0.80, z0: 1.28, x1: 3.20, z1: 2.00 },
      { do: 'rug', on: 'camera', shots: ['poveste'], states: ['finished', 'boards'], x0: 0.50, z0: 1.06, x1: 2.66, z1: 1.72 },      // schita: numerele raman pe podea goala; in cadrul lat covorul e mai spre mobila, ca sa nu atinga marginea
      { do: 'picture', on: 'camera', states: ['finished', 'boards'], x: 3.74, y: 1.22, width: 0.38, height: 0.52 },
      /* desktop: partea stanga ramane deschisa si linistita; doar o vaza pe pervaz */
      { do: 'vase', on: 'camera', shots: ['desktop', 'poveste'], at: [-0.045, 0.85, 1.38], height: 0.19, girth: 0.066, color: '#cdbda4', seed: 'v2' },
      { do: 'branch', on: 'camera', shots: ['desktop', 'poveste'], at: [-0.045, 1.01, 1.38], height: 0.46, stems: 5, spread: 0.24, seed: 'maslin' },
      /* telefon: masa e in primul plan */
      { do: 'table_runner', on: 'camera', shots: ['telefon'], z: 4.25, width: 0.38, x_from: 1.73, edge: 3.15, y: 0.75 },
      { do: 'pendant', on: 'camera', shots: ['telefon'], x: 2.75, y: 1.94, z: 4.25, ceiling: 2.6, radius: 0.18, power: 3 },
      { do: 'vase', on: 'camera', shots: ['telefon'], at: [2.22, 0.754, 4.15], height: 0.25, girth: 0.082, color: '#6b5443', seed: 'v1' },
      { do: 'branch', on: 'camera', shots: ['telefon'], at: [2.22, 0.97, 4.15], height: 0.58, stems: 6, spread: 0.32, seed: 'maslin' },
      { do: 'books', on: 'camera', shots: ['telefon'], at: [2.73, 0.75, 3.96], specs: [[0.235, 0.165, 0.026, '#8a6647', 0], [0.205, 0.145, 0.020, '#d9cbb3', 9]], yaw: 24 },
      { do: 'fruit_bowl', on: 'camera', shots: ['telefon'], at: [2.73, 0.754, 4.31] },
      { do: 'chair', on: 'camera', shots: ['telefon'], at: [3.45, 0, 4.21], yaw: -74 },
      /* pe mobila */
      { do: 'towel', on: 'mobila', x: 1.87, y: 0.8, z: 0.613 },
      { do: 'utensils', on: 'mobila', at: [1.335, 0.9, 0.16] },
      { do: 'bottle', on: 'mobila', at: [2.255, 0.9, 0.13], height: 0.28 },
      { do: 'bowl', on: 'mobila', at: [0.88, 0.9, 0.36], radius: 0.115, height: 0.062, seed: 'bol2' },
      { do: 'plates', on: 'mobila', at: [0.965, 1.508, 0.19], count: 5, radius: 0.12 },
      { do: 'cup', on: 'mobila', at: [1.175, 1.508, 0.22], yaw: 60, seed: 'c1' },
      { do: 'cup', on: 'mobila', at: [1.285, 1.508, 0.19], yaw: 110, seed: 'c2' },
      { do: 'standing_books', on: 'mobila', at: [0.835, 1.892, 0.26], specs: [[0.030, 0.235, 0.17, '#6d4a30'], [0.022, 0.215, 0.16, '#d8c9b0'], [0.036, 0.245, 0.175, '#3a2c22'], [0.024, 0.205, 0.155, '#a9825a']] },
      { do: 'bowls', on: 'mobila', at: [1.24, 1.892, 0.19], count: 3 },
    ],
    boards: [
      { name: 'Tocator mare', wood: 'nuc', shape: 'round', size: [0.30, 0.42], x: 1.06, angle: 11, z: 0.014 },
      { name: 'Tocator mic', wood: 'stejar', shape: 'handle', size: [0.19, 0.24, 0.10], x: 1.17, angle: 13, z: 0.045 },
    ],
  },
  /* camerele sunt potrivite ca nicio placa desfacuta sa nu iasa din cadru; pe desktop primele 20% din stanga raman libere */
  shots: {
    desktop: { size: [2400, 1600], eye: [4.5, 1.42, 5.9], yaw: -28.2, lens: 35.8, shift: [0, -0.026], focus: { distance: 5.6, fstop: 2.8 }, hide: ['masa'] },
    /* cele trei stari ale povestii, 2:1: aceeasi privire ca pe desktop, cu 12% mai de departe; placile si numerele au aer pana la margine */
    poveste: { size: [2400, 1200], eye: [4.84, 1.42, 6.54], yaw: -28.2, lens: 35, shift: [0.005, -0.037], focus: { distance: 6.3, fstop: 2.8 }, hide: ['masa'] },
    telefon: { size: [1200, 1500], eye: [3.75, 1.5, 6.6], yaw: -15.4, lens: 46.6, shift: [0, -0.103], focus: { distance: 6.0, fstop: 2.8 } },
  },
};
