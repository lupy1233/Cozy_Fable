'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useLayoutEffect, useRef } from 'react';

const address = () => window.location.pathname + window.location.search;

// „Inapoi” dupa o legatura simpla catre o sectiune (<a href="#comenzi">). Intrarea pusa de browser in istoric nu are starea
// routerului, iar pe o astfel de intrare Next nu face nimic: la intoarcere se schimba doar adresa si pe ecran ramane pagina de
// pe care s-a plecat. Aici intrarea primeste starea chiar la apasare, deci nicio legatura din pagina nu trebuie scrisa altfel.
// O intrare a altei pagini ramasa totusi fara stare: adresa e deja a ei, asa ca pagina se incarca de la inceput.
export function SectionLinkHistory() {
  const pathname = usePathname();
  const shown = useRef('');
  const pressed = useRef<{ at: string; state: object } | null>(null);
  // adresa browserului in clipa in care pagina ajunge pe ecran, nu cea din randare: o navigare inceputa si neterminata nu conteaza
  useLayoutEffect(() => {
    shown.current = window.location.pathname;
  }, [pathname]);

  useEffect(() => {
    // Starea paginii de pe ecran, luata cat intrarea ei e inca cea curenta. Doar partea routerului (ca in Next,
    // copyNextJsInternalHistoryState): formularul de cerere isi tine tot aici locul lui, care nu trece pe sectiune.
    const keep = () => {
      const { __NA, __PRIVATE_NEXTJS_INTERNALS_TREE } = window.history.state ?? {};
      if (__NA && __PRIVATE_NEXTJS_INTERNALS_TREE) pressed.current = { at: address(), state: { __NA, __PRIVATE_NEXTJS_INTERNALS_TREE } };
    };
    const onPopState = () => {
      if (window.history.state) return;
      if (window.location.pathname !== shown.current) {
        window.location.reload();
        return;
      }
      // Cu __NA, replaceState-ul lui Next doar scrie intrarea. Cu null intreaba routerul, iar el poate fi deja la pagina
      // urmatoare (legatura catre ea, apoi sectiunea, cat se incarca): pagina noua ar ajunge la adresa celei vechi.
      // Null ramane pentru o sectiune deschisa fara apasare, de exemplu o adresa scrisa de mana.
      window.history.replaceState(pressed.current?.at === address() ? pressed.current.state : null, '', window.location.href);
    };
    // la capturare: si cand pagina opreste apasarea mai departe
    window.addEventListener('click', keep, true);
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('click', keep, true);
      window.removeEventListener('popstate', onPopState);
    };
  }, []);

  return null;
}
