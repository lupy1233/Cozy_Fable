import { useSyncExternalStore } from 'react';
import { IN_APP, useLiveAr } from './live/way';

/* „Vezi in camera ta” — cine il poate deschide si cum: iPhone si iPad cu Quick Look (fisierul de aici), Android cu camera deschisa
   din pagina (live/). In rest butonul nu exista deloc. */

/* celelalte browsere de pe iPhone sunt tot WebKit: testul spune uneori „nu”, dar Quick Look merge (aceeasi lista ca model-viewer) */
const KNOWN = /CriOS\/|EdgiOS\/|FxiOS\/|GSA\/|DuckDuckGo\/|Ddg\//;

export function arSupported(nav: Pick<Navigator, 'userAgent' | 'platform' | 'maxTouchPoints'> = navigator): boolean {
  const agent = nav.userAgent;
  /* iPad se prezinta ca un Mac; niciun Mac nu are ecran tactil */
  const ios = /iPad|iPhone|iPod/.test(agent) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
  if (!ios || IN_APP.test(agent)) return false;
  if (KNOWN.test(agent)) return true;
  try { return document.createElement('a').relList.supports('ar'); } catch { return false; }
}

const never = () => () => {};
/** true doar cand butonul se poate arata; pe server si la primul desen, false. Pe Android raspunsul vine putin mai tarziu */
export function useArSupport(): boolean {
  const file = useSyncExternalStore(never, () => arSupported(), () => false), live = useLiveAr();
  return file || live;
}

/* cat ramane legatura in pagina dupa apasare: telefonul citeste fisierul prin ea */
const LINK_MS = 10_000;
/** deschide Quick Look: o legatura `rel="ar"` cu exact o imagine in ea (regula Safari), apasata din cod. `allowsContentScaling=0`
 *  tine mobila la marimea ei adevarata; `download` e cerut la un fisier facut in pagina */
export function openQuickLook(url: string, fileName: string): void {
  const link = document.createElement('a');
  link.rel = 'ar';
  link.href = `${url}#allowsContentScaling=0`;
  link.download = fileName;
  link.style.display = 'none';
  link.append(document.createElement('img'));
  document.body.append(link);
  link.click();
  setTimeout(() => link.remove(), LINK_MS);
}
