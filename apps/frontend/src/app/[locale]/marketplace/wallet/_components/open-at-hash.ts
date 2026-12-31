'use client';

import { useEffect, useState } from 'react';
import { holdInView } from '../../../admin/settings/_components/hold-in-view';

// Legaturile catre o sectiune (/marketplace/wallet#ai-messages) ajung inaintea datelor: sectiunea apare abia dupa
// raspunsul serverului, iar cele de deasupra ei mai cresc. O asteptam, o aducem sus si o tinem acolo cat se incarca pagina.
// Primul gest al omului opreste totul; la „Inapoi” si la reincarcare pozitia ramane cea pusa de browser.
const GESTURES = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;
const POP_WINDOW_MS = 2000;
let lastPopAt = -POP_WINDOW_MS;
if (typeof window !== 'undefined') {
  // si o apasare pe o legatura din pagina (#orders) da popstate, dar fara starea routerului: aceea nu e „Inapoi”
  window.addEventListener('popstate', (e) => {
    if (e.state) lastPopAt = performance.now();
  });
}

function positionRestored(): boolean {
  if (performance.now() - lastPopAt < POP_WINDOW_MS) return true;
  const nav = performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined;
  // intrarea spune cum s-a deschis documentul: conteaza doar daca s-a deschis chiar la pagina asta
  if (!nav || new URL(nav.name).pathname !== window.location.pathname) return false;
  return nav.type === 'back_forward' || (nav.type === 'reload' && window.scrollY > 0);
}

export function OpenAtHash({ sections }: { sections: string[] }) {
  const [wanted, setWanted] = useState('');

  useEffect(() => {
    // dupa evenimentul curent: la „Inapoi”, routerul monteaza pagina chiar in timpul popstate, inaintea ascultatorului de mai sus
    const timer = window.setTimeout(() => {
      if (!positionRestored()) setWanted(window.location.hash.slice(1));
    });
    const forget = () => {
      window.clearTimeout(timer);
      setWanted('');
    };
    GESTURES.forEach((name) => window.addEventListener(name, forget, { passive: true }));
    return () => {
      window.clearTimeout(timer);
      GESTURES.forEach((name) => window.removeEventListener(name, forget));
    };
  }, []);

  const ready = wanted !== '' && sections.includes(wanted);
  useEffect(() => {
    const section = ready ? document.getElementById(wanted) : null;
    if (!section) return;
    const release = holdInView(section);
    const title = section.querySelector<HTMLElement>('h2');
    if (title) {
      // focusul e pentru tastatura si cititoarele de ecran; titlul nu e un buton, deci fara chenar
      title.tabIndex = -1;
      title.style.outline = 'none';
      title.focus({ preventScroll: true });
    }
    return release;
  }, [ready, wanted]);

  return null;
}
