import { saveBlob } from '@/lib/download';

/* „Salveaza poza”, partea paginii: numele fisierului, incadrarea si drumul spre telefon sau calculator. Poza o face camera 3D
   (photo-camera.tsx); aici nu se aduce nimic din three.js. */

export interface PhotoWords { name: string; size: string }
export type Shoot = (words: PhotoWords) => HTMLCanvasElement | null;

let shoot: Shoot | null = null;
export const lendCamera = (next: Shoot): (() => void) => {
  shoot = next;
  return () => { if (shoot === next) shoot = null; };
};
/** poza camerei, asa cum se vede acum; null cat timp vederea 3D nu e pornita */
export const roomPicture: Shoot = (words) => shoot?.(words) ?? null;

/* cea mai lunga latura a pozei, in pixeli: destul pentru un ecran mare, fara sa ceara prea multa memorie unui telefon */
const LONGEST = 3000;
/* poza nu e mai inalta de 4:5 si nici mai lata de 16:10: ce ramane in plus pe ecran sta sub bare si e gol */
const TALLEST = 4 / 5, WIDEST = 16 / 10;

/** cat din ecran intra in poza (px) si de cate ori se mareste */
export function photoFrame(width: number, height: number, screenRatio: number): { width: number; height: number; k: number } {
  return {
    width: Math.min(width, height * WIDEST), height: Math.min(height, width / TALLEST),
    k: Math.min(Math.max(2, Math.min(3, screenRatio)), LONGEST / Math.max(width, height)),
  };
}

/** numele camerei → numele fisierului */
export const photoFile = (name: string): string => `${name.normalize('NFD').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'camera'}.jpg`;

/** pe telefon, foaia de trimitere a telefonului (de acolo ajunge in Poze); pe calculator, un fisier */
export async function savePhoto(picture: HTMLCanvasElement, fileName: string): Promise<void> {
  const blob = await new Promise<Blob | null>((done) => { picture.toBlob(done, 'image/jpeg', 0.92); });
  if (!blob) throw new Error('empty picture');
  const file = new File([blob], fileName, { type: 'image/jpeg' });
  if (window.matchMedia?.('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (error) {
      // omul a inchis foaia: nu mai vrea poza
      if (error instanceof DOMException && error.name === 'AbortError') return;
    }
  }
  saveBlob(blob, fileName);
}
