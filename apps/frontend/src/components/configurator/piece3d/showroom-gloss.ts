/* Regulile de imagine comune tuturor ecranelor 3D (Productie, planificator, oferta clientului, configurator, Studio):
   acelasi decor arata la fel peste tot. Tonul e mereu NeutralToneMapping; nu se mai regleaza culori pe fiecare ecran. */

/* luciul din catalog → rugozitatea fetei */
export const GLOSS_ROUGHNESS = { MATTE: 0.58, SATIN: 0.4, GLOSS: 0.12 } as const;

/* sticla: aproape neteda, abia verzuie; se vede mai mult din lateral */
export const GLASS = { tint: '#dfe9e6', roughness: 0.05, front: 0.12, side: 0.7 } as const;

/* metalul: maner si bara de alama, sina gri, oglinda. Metalul arata doar ce reflecta, de aceea primeste studioul foto mai tare */
export const METALS = {
  BRASS: { color: '#d1ab6e', roughness: 0.3, metalness: 1 },
  METAL: { color: '#a3a7a9', roughness: 0.32, metalness: 1 },
  MIRROR: { color: '#cbd5d9', roughness: 0.06, metalness: 1 },
} as const;
export const METAL_GAIN = 1.55;

/* corpul singur pe scena, respectiv camera cu pereti si podea: expunerea si taria reflexiilor din studioul foto */
export const STAGE = { exposure: 0.84, reflections: 0.8 } as const;
export const ROOM = { exposure: 0.86, reflections: 0.75 } as const;
/* in Studio lumina vine din lateral (ferestre, lampa de sus) si fronturile primesc mai putina: expunerea le aduce la culoarea lor de pe celelalte ecrane */
export const STUDIO = { exposure: 0.92 } as const;
/* desenul tehnic („Prelucrari”): placile transparente si culorile feroneriei raman la fel de deschise ca in legenda lor */
export const DRAWING = { exposure: 1.12, reflections: 0.7 } as const;
/* configuratorul isi tine lampile lui (piece-canvas.tsx), mai slabe decat ale camerei: expunerea aduce decorul la aceeasi culoare */
export const PIECE = { exposure: 1.27 } as const;

/* lampa mare a studioului foto si lumina de sus */
export const LAMP_COLOR = '#fffbf5';
export const SKY_COLOR = '#ffffff';
export const GROUND_COLOR = '#e0d6c8';
