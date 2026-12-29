/* Ora la care se priveste camera din Studio: dimineata, ziua, seara. Doar o vedere: nu intra in ciorna si nu se salveaza.
   Ziua e lumina comuna a camerelor 3D (RoomRig), neschimbata; dimineata si seara pornesc de la ea si spun numai ce difera. */

export const DAYTIMES = ['morning', 'day', 'evening'] as const;
export type Daytime = (typeof DAYTIMES)[number];

/** apasarea repetata a butonului: ziua, seara, dimineata */
export const nextDaytime = (now: Daytime): Daytime => (now === 'day' ? 'evening' : now === 'evening' ? 'morning' : 'day');

/** o lampa din RoomRig la alta ora: culoarea ei si de cate ori mai tare (lipsa = cum o da RoomRig) */
export interface Tone { color: string; strength: number; ground?: string }
/** geamul vazut din camera: cerul de sus in jos si lumina care se prelinge pe perete in jurul lui */
export interface WindowLook { top: string; bottom: string; halo: string; spill: number }
export interface Daylight {
  /** ce se vede in jurul camerei */
  backdrop: string;
  /** scrisul de sub poza camerei, pe `backdrop`: numele, apoi marimea */
  ink: readonly [string, string];
  /** cat de sus e soarele, in grade; null = a apus, lumineaza lampa din camera */
  sun: number | null;
  exposure: number;
  /** taria studioului foto (reflexii si lumina de fond) */
  reflections: number;
  tones: { ambient: Tone; sky: Tone; lamp: Tone; fill: Tone } | null;
  patch: { tint: string; strength: number };
  window: WindowLook;
}

/** lampa din tavan, aprinsa seara: lumineaza tare sub ea si tot mai slab spre colturi */
export const CEILING_LAMP = { color: '#ffb36b', strength: 5.5, below: 0.35, reach: 9 };

const INK = ['#3d2f22', '#5b4632'] as const;

/** la fel ca petele de soare si lampa din RoomRig */
export const NOON_SUN = 37;

export const DAYLIGHT: Record<Daytime, Daylight> = {
  morning: {
    backdrop: '#f8f1e5', ink: INK, sun: 20, exposure: 1, reflections: 0.92,
    tones: {
      ambient: { color: '#fff1df', strength: 0.95 }, sky: { color: '#c3c4c8', ground: '#f6e7d0', strength: 0.95 },
      lamp: { color: '#ffdfb4', strength: 1.15 }, fill: { color: '#eaf0ff', strength: 2 },
    },
    patch: { tint: '#ffd49a', strength: 1.45 }, window: { top: '#d9e9f4', bottom: '#ffedd0', halo: '#ffe3b5', spill: 0.42 },
  },
  day: {
    backdrop: '#f7f3ec', ink: INK, sun: NOON_SUN, exposure: 1, reflections: 1, tones: null,
    patch: { tint: '#ffeccd', strength: 1 }, window: { top: '#d5e8f1', bottom: '#fbfaf4', halo: '#fffaf0', spill: 0.32 },
  },
  evening: {
    backdrop: '#54483d', ink: ['#fbf6ee', '#e6d9c8'], sun: null, exposure: 1, reflections: 0.4,
    tones: {
      ambient: { color: '#ffd9b0', strength: 0.4 }, sky: { color: '#8b8fa3', ground: '#d9b48c', strength: 0.4 },
      lamp: { color: '#ffd0a0', strength: 0.5 }, fill: { color: '#9fb0cf', strength: 0.6 },
    },
    patch: { tint: '#000000', strength: 0 }, window: { top: '#34465e', bottom: '#8f93a3', halo: '#000000', spill: 0 },
  },
};

/* seara: lampa din camera, sus si putin in fata, ca umbrele sa cada scurte pe podea */
const EVENING_LAMP = [0.45, 1.35, 0.6] as const;

/** de unde vine lumina mare. `sun` = directia in care merge lumina ferestrelor; null = camera fara ferestre */
export function lampFrom(daytime: Daytime, sun: { x: number; z: number } | null, noWindow: readonly [number, number, number]): readonly [number, number, number] {
  const { sun: height } = DAYLIGHT[daytime];
  if (height === null) return EVENING_LAMP;
  return sun ? [-sun.x, Math.tan((height * Math.PI) / 180), -sun.z] : noWindow;
}
