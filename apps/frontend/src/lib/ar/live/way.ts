import { useSyncExternalStore } from 'react';

/* „Vezi in camera ta” pe Android — poate browserul sa deschida camera din pagina (WebXR)? Fisier mic, fara three: il incarca
   orice vizitator. Vederea insasi (components/ar, restul dosarului) vine doar pe un telefon care a raspuns „da”. */

/** paginile deschise in interiorul altor aplicatii: acolo camera nu are cine sa o deschida, orice ar raspunde testul */
export const IN_APP = /FBAN|FBAV|FB_IAB|Instagram|LinkedInApp|Twitter|Pinterest|Snapchat|TikTok|musical_ly|BytedanceWebview|\bLine\/|; wv\)/i;
/* cine nu e intrebat: calculatoarele (pe Windows, intrebarea porneste programul castilor VR), iPhone si iPad (au Quick Look) si
   castile (au AR, dar nu au ecran de atins) */
const OTHERS = /Windows NT|Macintosh|CrOS|iPhone|iPad|iPod|OculusBrowser|Quest|Pico|\bVR\b/;

/** are rost intrebarea? Dupa ce stie browserul, nu dupa cuvantul „Android”: o tableta cere paginile de calculator si se da drept Linux */
export function mayOpenLive(nav: Pick<Navigator, 'userAgent' | 'maxTouchPoints' | 'xr'> = navigator): boolean {
  return !!nav.xr && nav.maxTouchPoints > 1 && !OTHERS.test(nav.userAgent) && !IN_APP.test(nav.userAgent);
}

let answer: boolean | null = null;
const waiting = new Set<() => void>();
/* o singura intrebare pe pagina, cand apare primul buton; raspunsul vine mai tarziu */
function ask(tell: () => void): () => void {
  waiting.add(tell);
  if (answer === null) {
    answer = false;
    if (mayOpenLive()) navigator.xr!.isSessionSupported('immersive-ar').then((yes) => { answer = yes; if (yes) for (const f of [...waiting]) f(); }, () => { /* nu se poate: ramane fara buton */ });
  }
  return () => { waiting.delete(tell); };
}
/** true abia dupa ce browserul a raspuns ca poate; pe server si pana atunci, false */
export const useLiveAr = (): boolean => useSyncExternalStore(ask, () => answer === true, () => false);
