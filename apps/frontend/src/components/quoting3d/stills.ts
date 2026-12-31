import type { SceneView, SceneViewRoom } from '@marketplace/pricing';

/* Imaginile ofertelor, facute in browser din 3D-ul trimis de firma: ce s-a facut deja si ce mai e de facut. Aici doar randul de
   asteptare, fara React si fara three; scena o deseneaza StillStudio (scene-still.tsx), una singura odata in pagina.
   Cheia e varianta ofertei si camera: o varianta trimisa e inghetata, deci imaginea ei ramane buna cat e pagina deschisa. */

export interface StillJob {
  key: string;
  view: SceneView;
  room: number;
  /** numarul cererii: aceeasi scena, ceruta de doua ori, se incadreaza din nou */
  n: number;
}

interface Wish { job: StillJob; rank: number; by: number }

/* cam 100 KB fiecare; peste atatea, cele vechi si nearatate acum pleaca */
const MOST = 40;
/** null = nu s-a putut face */
const made = new Map<string, string | null>();
const wishes = new Map<string, Wish>();
const listeners = new Set<() => void>();
let holds = 0, count = 0, current: StillJob | null = null, busy: string | null = null;

function pick(): StillJob | null {
  let best: Wish | null = null;
  for (const w of wishes.values()) if (!made.has(w.job.key) && (!best || w.rank < best.rank || (w.rank === best.rank && w.job.n < best.job.n))) best = w;
  return best?.job ?? null;
}
/* imaginea inceputa se termina, chiar daca intre timp vine una mai grabita */
function settle(): void {
  if (holds > 0 || !current || current.key !== busy || !wishes.has(busy) || made.has(busy)) {
    busy = null;
    current = holds > 0 ? null : pick();
  }
  for (const f of [...listeners]) f();
}
/** scena acestei imagini a pornit: de acum nu mai lasa locul alteia */
export const beginStill = (key: string): void => { busy = key; };

export const stillKey = (versionId: string, room: number): string => `${versionId}:${room}`;

/** cere o imagine; cel mai mic `rank` vine primul. Intoarce renuntarea (de chemat o data sau de mai multe ori, e tot aia) */
export function wantStill(key: string, view: SceneView, room: number, rank: number): () => void {
  const own = wishes.get(key);
  if (own) { own.by += 1; own.rank = Math.min(own.rank, rank); } else wishes.set(key, { job: { key, view, room, n: ++count }, rank, by: 1 });
  settle();
  let gone = false;
  return () => {
    if (gone) return;
    gone = true;
    const w = wishes.get(key);
    if (!w || --w.by > 0) return;
    wishes.delete(key);
    /* ce nu a iesit se incearca din nou la urmatoarea deschidere a paginii */
    if (made.get(key) === null) made.delete(key);
    settle();
  };
}

/** imaginea e gata (adresa ei) sau nu se poate face (null) */
export function finishStill(key: string, url: string | null): void {
  if (made.has(key)) { if (url) URL.revokeObjectURL(url); return; }
  made.set(key, url);
  for (const [old, address] of made) {
    if (made.size <= MOST) break;
    if (wishes.has(old)) continue;
    if (address) URL.revokeObjectURL(address);
    made.delete(old);
  }
  settle();
}

/** cat e deschisa o fereastra 3D, placa video e a ei: un singur context viu in pagina. Intoarce eliberarea */
export function holdStills(): () => void {
  holds += 1;
  settle();
  let gone = false;
  return () => { if (gone) return; gone = true; holds -= 1; settle(); };
}

export const subscribeStills = (f: () => void): (() => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
export const currentStill = (): StillJob | null => current;
/** undefined = inca nu */
export const stillOf = (key: string): string | null | undefined => made.get(key);

/* aceeasi vedere pentru toate imaginile unei oferte: scena nu se construieste de doua ori */
const drawable = new WeakMap<SceneView, SceneView>();
/** camerele cu mobila, in ordinea din oferta (ca in fereastra 3D) */
export function roomsWithFurniture(view: SceneView): { view: SceneView; rooms: SceneViewRoom[] } {
  let own = drawable.get(view);
  if (!own) { own = { rooms: view.rooms.filter((r) => r.panels.length > 0), materials: view.materials }; drawable.set(view, own); }
  return { view: own, rooms: own.rooms };
}

/** doar pentru teste */
export function forgetStills(): void { made.clear(); wishes.clear(); holds = 0; settle(); }
