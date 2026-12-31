// Adresele partilor unui corp, folosite de scena 3D, de desenul din fata si de panouri.
// Stau separat de piece-canvas.tsx: panourile nu incarca three.js doar pentru o cheie.

export type ZoneRef = { col: number; zone: number };

export const zoneKey = (col: number, zone: number) => `${col}:${zone}`;
// cheia de "deschis" a unei usi glisante: per coloana, nu per compartiment
export const slideKey = (col: number) => `slide:${col}`;

export const sameZone = (a: ZoneRef | null | undefined, b: ZoneRef | null | undefined) =>
  a?.col === b?.col && a?.zone === b?.zone;

// functie de captura expusa parintelui (R4): randeaza un cadru si intoarce PNG
export type SnapshotFn = () => string | null;
