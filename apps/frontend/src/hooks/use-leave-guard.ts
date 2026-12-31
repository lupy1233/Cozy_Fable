'use client';

import { useEffect, useRef, useState } from 'react';

/** Ceva scris si nesalvat: la reincarcare intreaba browserul, iar o legatura spre alta pagina a site-ului se opreste si `asking` devine adevarat.
    Daca s-a salvat cat era intrebarea deschisa, drumul continua singur. */
export function useLeaveGuard(on: boolean, onLeave: () => void) {
  const [link, setLink] = useState<HTMLAnchorElement | null>(null);
  const leaving = useRef(false);

  useEffect(() => {
    if (!on) return;
    leaving.current = false;
    const stop = (e: BeforeUnloadEvent) => {
      if (!leaving.current) e.preventDefault();
    };
    const ask = (e: MouseEvent) => {
      const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>('a[href]') : null;
      /* o fila noua si locurile din aceeasi pagina nu pierd nimic; la alt site intreaba browserul */
      if (leaving.current || !a || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || (a.target && a.target !== '_self') || a.hasAttribute('download')) return;
      if (a.origin !== window.location.origin || a.pathname === window.location.pathname) return;
      e.preventDefault();
      e.stopPropagation();
      setLink(a);
    };
    window.addEventListener('beforeunload', stop);
    window.addEventListener('click', ask, true);
    return () => {
      window.removeEventListener('beforeunload', stop);
      window.removeEventListener('click', ask, true);
    };
  }, [on]);

  const leave = () => {
    if (!link) return;
    leaving.current = true;
    setLink(null);
    onLeave();
    if (link.isConnected) link.click();
    else window.location.assign(link.href);
  };
  const latest = useRef(leave);
  latest.current = leave;
  useEffect(() => {
    if (link && !on) latest.current();
  }, [link, on]);

  return { asking: link !== null && on, stay: () => setLink(null), leave };
}
