/* Un singur corp desfacut, pe fundal curat: usa, doua sertare, polita, spate, cu dibluri, excentrici, balamale si glisiere la vedere.
   Regulile de productie cer dibluri la toate imbinarile, deci fiecare gaura si fiecare diblu din imagine vine din motor. */
import { cabinet } from '../lib/engine.mjs';

const c = 2;
export default {
  name: 'cabinet-exploded',
  draft: {
    camere: [{ id: 'camera', nume: 'Studio', tip: 'living', pereti: [{ id: 'A', x0: 0, z0: 0, x1: 4000, z1: 0, heightMm: 2600 }, { id: 'B', x0: 0, z0: 0, x1: 0, z1: 3000, heightMm: 2600 }], goluri: [] }],
    corpuri: [cabinet('corp', 'corp_baza', {
      latime: 900, inaltime: 780, adancime: 540, usi: 0, polite: 0, palId: 'stejar', palFrontId: 'nuc', optiuni: { subBlat: false, soclu: 'picioare', tipSertar: 'bile' }, at: [2000, 0, 273],
      zones: { columns: [{ cells: [{ type: 'DRAWERS', count: 2 }] }, { cells: [{ type: 'DOOR', fill: 'SHELVES', count: 1, doorLeaves: 1 }] }] },
    })],
    extra: [], ajustari: {},
  },
  rules: { joinery: { system: 'ECCENTRIC', dowels: 'ALL', boxJoint: 'DOWEL' }, handles: { holes: 'BAR', spacingMm: 160, drawer: 'TOP', drawerTopMm: 60 } },
  /* fiecare placa pleaca doar pe axele corpului (mm: lateral, in sus, spre privitor); usa se deschide pe balamalele ei */
  explode: {
    kinds: { SIDE: 0, TOP: 0, BOTTOM: 0, SHELF: 0, BACK_PANEL: 0, DOOR: 0, DRAWER_FRONT: 0, BOX_SIDE: 0, BOX_FRONT: 0, BOX_BACK: 0, BOX_BOTTOM: 0, DIVIDER: 0 },
    tune: ({ kind, position, level }) => {
      const right = position === 'RIGHT' ? 1 : -1, out = level ? 560 : 860;       // sertarul de sus iese mai putin: se vad amandoua de sus
      return {
        SIDE: [right * 330, 0, 0], TOP: [0, 310, 0], BOTTOM: [0, -90, 0], BACK_PANEL: [0, 0, -250], SHELF: [0, 0, 150], DOOR: [430, 0, 110],
        DRAWER_FRONT: [0, 0, out + 190], BOX_FRONT: [0, 0, out + 70], BOX_BACK: [0, 0, out - 70], BOX_SIDE: [right * 60, 0, out], BOX_BOTTOM: [0, -60, out],
      }[kind];
    },
    open: { 'corp/door-0': 1 },
    cabinets: { corp: [0, 260, 0] },
    float: { DOWEL: 46, CAM_BOLT: 40, CAM: 26, SHELF_PIN: 26, LEG: 70 },
  },
  set: {
    studio: { ground: '#F1EADF', shadow: { color: '#4a2f1d', strength: 0.8 } },
    light: {
      cheie: { at: [c - 2.5, 4.3, 3.0], to: [0.52, -0.72, -0.46], size: [2.4, 2.4], power: 300, color: '#fff0da' },
      umplere: { at: [c + 3.4, 2.2, 3.4], to: [-0.72, -0.30, -0.62], size: [2.6, 2.6], power: 60, color: '#fff4e6' },
      contra: { at: [c + 0.6, 2.6, -2.6], to: [-0.12, -0.50, 0.86], size: [3.0, 1.2], power: 70, color: '#fff2e0' },
      world: 0.40,
    },
    exposure: 0.0, balance: [5700, 6], props: [], boards: [],
  },
  shots: { redare: { size: [2400, 1600], eye: [c - 3.4, 3.0, 6.6], yaw: 30, pitch: -16, lens: 79.9, shift: [0.0055, -0.0837], focus: { distance: 7, fstop: 16 } } },
};
