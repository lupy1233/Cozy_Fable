/* Cadru apropiat: placile unui corp, proaspat taiate, intinse pe banc: canturi, doua randuri de gauri pentru polite, un creion.
   Placile vin din productie (cota, gauri, cant); regula de productie cere gauri de polita pe tot randul. Doar locul lor pe banc e ales aici. */
import { cabinet } from '../lib/engine.mjs';

const TOP = 0.09;       // cinci placi de 18 mm
export default {
  name: 'detail-boards', appliances: [],
  rules: { joinery: { system: 'ECCENTRIC', dowels: 'ALL' }, shelves: { holes: 'ROWS' }, handles: { holes: 'BAR', spacingMm: 160 } },
  draft: {
    camere: [{ id: 'camera', nume: 'Banc', tip: 'living', pereti: [{ id: 'A', x0: 0, z0: 0, x1: 4000, z1: 0, heightMm: 2600 }, { id: 'B', x0: 0, z0: 0, x1: 0, z1: 3000, heightMm: 2600 }], goluri: [] }],
    corpuri: [cabinet('corp', 'corp_baza', { latime: 620, inaltime: 780, adancime: 400, usi: 2, polite: 2, palId: 'stejar', palFrontId: 'nuc', optiuni: { subBlat: false, soclu: 'picioare' }, at: [2000, 0, 203] })],
    extra: [], ajustari: {},
  },
  /* de jos in sus: usa, laterala, usa, polita, laterala cu randurile de gauri in sus; fiecare iese putin de sub cealalta */
  lay: [
    { board: 'corp/5:0', at: [0.010, 0.052], yaw: 1.6 },
    { board: 'corp/0:0', at: [-0.030, -0.018], yaw: -1.2 },
    { board: 'corp/5:1', at: [0.050, 0.066], yaw: 3.2 },
    { board: 'corp/3:0', at: [-0.080, 0.004], yaw: -2.4 },
    { board: 'corp/0:1', at: [-0.022, -0.026], yaw: 0.8 },
  ],
  shots: { banc: { size: [1800, 1200], eye: [0.60, 0.62, 0.98], yaw: -31, pitch: -26, lens: 55, shift: [-0.012, -0.045], focus: { distance: 1.10, fstop: 5.6 } } },
  set: {
    bench: { area: [-1.4, -0.75, 1.4, 0.95], wood: 'stejar-inchis', back: -1.9, wall: '#4a3626', opening: { x: -3.4, y: [1.735, 2.395], z: [0.680, 1.400], bars: [0.835], bar: 0.035 } },
    light: {
      sun: { direction: [0.80, -0.50, -0.24], strength: 8.5, softness: 0.9, color: '#ffdcae' },
      fereastra: { at: [-1.10, 0.95, 0.55], to: [0.80, -0.55, -0.30], size: [0.8, 0.8], power: 7, color: '#ffe9cc' },
      umplere: { at: [0.9, 1.3, 1.9], to: [-0.45, -0.55, -0.80], size: [1.6, 1.2], power: 5, color: '#ffe6c8', glossy: false },
      contra: { at: [0.2, 1.0, -1.5], to: [0, -0.50, 0.86], size: [1.8, 0.4], power: 6, color: '#ffe2ba' },
      perete: { at: [-0.9, 1.5, -1.1], to: [-0.35, -0.35, -0.87], size: [1.2, 0.5], power: 3.5, color: '#ffdcb0', glossy: false },
      world: 0.03,
    },
    edges: { color: '#1f1510', left: 0.26, right: 0.17, bottom: 0.32, top: 0.08, power: 0.8 },
    exposure: 0.1, balance: [5700, 0], boards: [],
    grain: { nuc: { pores: 0.30, pore: [46, 1500, 1500], fibre: 0.28 }, stejar: { pores: 0.28, pore: [46, 1400, 1400] } },
    props: [
      { do: 'pencil', at: [0.165, TOP, 0.035], yaw: -28 },
      { do: 'dowels', at: [0.02, TOP, 0.055], spots: [[0, 0, 20], [0.042, 0.022, -35], [-0.030, 0.034, 64]] },
      { do: 'dowels', at: [0.36, 0, 0.36], spots: [[0, 0, 40], [0.050, -0.020, -12], [0.018, 0.045, 85], [-0.055, 0.030, -50]] },
    ],
  },
};
