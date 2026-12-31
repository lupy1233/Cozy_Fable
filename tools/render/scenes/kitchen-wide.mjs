/* Bucataria din prima pagina, pe lat: aceleasi corpuri si aceeasi lumina ca in hero-kitchen, intr-o camera cu loc de masa in dreapta.
   Cadrul se taie in pagina la 2,42:1 si la 2,74:1, iar o foaie alba acopera ultimii 80 px: podeaua mobilei sta la 73% din inaltime,
   numerele scrise de mana sub 16%, iar in stanga (partea de creion) raman fereastra si perdeaua. */
import { cabinet } from '../lib/engine.mjs';
import hero from './hero-kitchen.mjs';

const TABLE = [5.12, 4.05], WIDE = 5.45, DEEP = 9.4;        // locul lucrurilor de pe masa, latimea si adancimea camerei (m); masa sta cu capatul la peretele din dreapta
const on = (dx, dz, y = 0.75) => [TABLE[0] + dx, y, TABLE[1] + dz];
const { camere: [room], corpuri } = hero.draft;

export default {
  ...hero,
  name: 'kitchen-wide',
  draft: {
    ...hero.draft,
    camere: [{ ...room, pereti: [{ id: 'A', x0: 0, z0: 0, x1: WIDE * 1000, z1: 0, heightMm: 2600 }, { id: 'B', x0: 0, z0: 0, x1: 0, z1: 6200, heightMm: 2600 }] }],
    corpuri: [...corpuri.filter((x) => x.id !== 'masa'), cabinet('masa', 'mob_masa', { latime: 1080, adancime: 800, palId: 'nuc', palFrontId: 'nuc', at: [WIDE * 1000 - 540, 0, TABLE[1] * 1000] })],
  },
  set: {
    ...hero.set,
    depth: DEEP,
    skirting: [[3.536, 0, WIDE, 0], [0, 0.6, 0, DEEP], [WIDE - 0.015, 0, WIDE - 0.015, DEEP]],
    light: {
      ...hero.set.light, sun: { ...hero.set.light.sun, direction: [1, -0.40, -0.24], strength: 16 }, fill: { power: 36, color: '#fff8ee' },
      extra: [
        { at: [2.6, 1.5, 6.2], to: [-0.80, -0.22, -0.56], size: [2.2, 2.2], power: 48, color: '#fffaf3' },
        { at: [3.2, 1.0, 9.1], to: [0, 1, -0.6], size: [4.2, 0.8], power: 42, color: '#fffaf3' },
      ],
    },
    sketch: {
      ...hero.set.sketch,
      margin: 0.030, walls: 0.30,
      dims: [
        { axis: 'x', of: ['chiuveta', 'coloana'], y: 2.45, z: 0.583, witness: [0, -0.17, 0], along: 0.36 },
        { axis: 'x', of: ['chiuveta', 'chiuveta'], y: 0, z: 0.86, witness: [0, 0, -0.25], side: -1 },
        { axis: 'x', of: ['sertare', 'sertare'], y: 0, z: 0.86, witness: [0, 0, -0.25], side: -1 },
        { axis: 'x', of: ['plita', 'plita'], y: 0, z: 0.86, witness: [0, 0, -0.25], side: -1 },
        { axis: 'x', of: ['cuptor', 'coloana'], y: 0, z: 0.86, witness: [0, 0, -0.25], side: -1 },
      ],
      floor: [[1.2, 3.2, 1.3], [2.4, 4.2, 1.2], [0.7, 4.8, 1.2], [3.6, 2.6, 0.9]],
    },
    props: [
      ...hero.set.props.filter((p) => p.on === 'mobila'),
      { do: 'rug', on: 'camera', states: ['finished', 'boards'], x0: 0.80, z0: 1.28, x1: 3.20, z1: 2.00 },
      { do: 'picture', on: 'camera', states: ['finished', 'boards'], x: 3.86, y: 1.16, width: 0.46, height: 0.62 },
      { do: 'picture', on: 'camera', states: ['finished', 'boards'], x: 4.42, y: 1.16, width: 0.46, height: 0.62, seed: 'tablou-2' },
      { do: 'vase', on: 'camera', at: [-0.045, 0.85, 1.38], height: 0.19, girth: 0.066, color: '#cdbda4', seed: 'v2' },
      { do: 'branch', on: 'camera', at: [-0.045, 1.01, 1.38], height: 0.46, stems: 5, spread: 0.24, seed: 'maslin' },
      /* masa din primul plan, in dreapta */
      { do: 'pendant', on: 'camera', x: TABLE[0] + 0.02, y: 1.80, z: TABLE[1], ceiling: 2.6, radius: 0.20, power: 4 },
      { do: 'vase', on: 'camera', at: on(-0.42, -0.10, 0.754), height: 0.25, girth: 0.082, color: '#6b5443', seed: 'v1' },
      { do: 'branch', on: 'camera', at: on(-0.42, -0.10, 0.97), height: 0.52, stems: 6, spread: 0.30, seed: 'maslin' },
      { do: 'table_runner', on: 'camera', z: -(TABLE[0] - 0.02), width: 0.36, x_from: TABLE[1] - 0.40, edge: TABLE[1] + 0.40, y: 0.75, drop: 0.20, turn: [[0, 0, 0], -90] },
      { do: 'fruit_bowl', on: 'camera', at: on(-0.02, 0.10, 0.754) },
      { do: 'books', on: 'camera', at: on(0.30, -0.18), specs: [[0.235, 0.165, 0.026, '#8a6647', 0], [0.205, 0.145, 0.020, '#d9cbb3', 9]], yaw: 24 },
      { do: 'chair', on: 'camera', at: [TABLE[0] - 0.86, 0, TABLE[1] - 0.10], yaw: 66 },
    ],
  },
  shots: {
    lat: { size: [2880, 1350], eye: [4.05, 1.5, 8.6], yaw: -14, lens: 29.5, shift: [0, -0.0424], focus: { distance: 7.6, fstop: 4 } },
  },
};
