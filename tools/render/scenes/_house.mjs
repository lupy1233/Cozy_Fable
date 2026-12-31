/* Casa comuna a camerelor: aceeasi lumina calda de zi, aceleasi finisaje, aceeasi mobila de nuc si lac ivoriu. Fiecare camera are insa
   peretii, golul (fereastra sau usa), podeaua si pozitia fotografului ei; ce nu spune ea vine de aici.
   Obiectele se dau in metri fata de mijlocul cadrului (c = CENTRE / 1000), corpurile in mm. */
export const CENTRE = 2480;       // mijlocul cadrului, pe peretele din spate (mm); peretele cu fereastra e la x = 0
export const c = CENTRE / 1000;

export const HANDLES = { handles: { holes: 'BAR', spacingMm: 320, drawer: 'TOP', drawerTopMm: 60 } };
export const HANDLES_SHORT = { handles: { holes: 'BAR', spacingMm: 160, drawer: 'TOP', drawerTopMm: 45 } };

/* fereastra (mm): cota de la perete, latime, inaltime, parapet; de ea depinde unde cade soarele, iar umbra barei din mijloc nu are
   voie sa cada pe marginea unei usi (o usa plata ar parea bombata): camerele care au nevoie isi muta fereastra */
const WINDOW = { cotaMm: 1050, latimeMm: 2000, inaltimeMm: 1800, parapetMm: 600 };
/* width = latimea camerei, right = golul e in peretele din dreapta, fel = WINDOW sau DOOR (un gol de usa prin care vine lumina),
   next = alte ferestre in acelasi perete */
export const draft = (tip, nume, corpuri, window = {}, { width = 6100, right = false, fel = 'WINDOW', next = [] } = {}) => ({
  camere: [{
    id: 'camera', nume, tip,
    pereti: [{ id: 'A', x0: 0, z0: 0, x1: width, z1: 0, heightMm: 2600 }, { id: 'B', x0: right ? width : 0, z0: 0, x1: right ? width : 0, z1: 5200, heightMm: 2600 }],
    goluri: window ? [window, ...next].map((one) => ({ perete: 'B', fel, ...WINDOW, ...one })) : [],
  }],
  corpuri, extra: [], ajustari: {},
});

/* cadrul: linia podelei la 79% din inaltime, tavanul la 13%, 5,9 m vizibili pe peretele din spate */
export const shots = {
  camera: { size: [2400, 1600], eye: [c, 1.35, 6.0], yaw: 0, lens: 36.5, shift: [0, -0.0327], focus: { distance: 5.5, fstop: 3.2 } },
};

const plain = (x) => x && typeof x === 'object' && !Array.isArray(x);
const merge = (a, b) => (plain(a) && plain(b) ? Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map((k) => [k, k in b ? merge(a[k], b[k]) : a[k]])) : b);
export const set = (over = {}) => merge({
  depth: 7.6,
  style: { wall: '#eee7da', ceiling: '#f3eee4', window: '#efe9dd' },
  skirting: 'auto',
  light: {
    sun: { direction: [1, -0.25, -0.42], strength: 16, softness: 1.2, color: '#ffe0b8' },
    window: { power: 165, color: '#fff9f0' }, fill: { power: 38, color: '#fff8ee' }, world: 0.10, sky: 3.0, under: { power: 1.6, color: '#ffcf98' },
    extra: [{ at: [c + 0.4, 1.0, 7.3], to: [0, 1, -0.6], size: [4.2, 0.8], power: 36, color: '#fffaf3' }],
  },
  curtain: { x: 0.115, z: [0.16, 1.02], top: 2.44, color: '#dccfb9', rod: [0.06, 3.4] },
  exposure: 0.15, balance: [5850, -2], props: [], boards: [],
}, over);
