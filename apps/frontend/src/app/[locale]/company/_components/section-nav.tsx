'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

export interface SectionNavItem {
  id: string;
  label: string;
}

// pragul (px de la marginea de sus a ferestrei) sub care o sectiune conteaza drept "curenta";
// acopera antetul lipit + navigarea lipita (vezi scroll-margin la .adm-firmsection)
const ACTIVE_OFFSET = 170;

// Sectiunea curenta: ultima al carei inceput a trecut de prag (la capatul paginii, ultima din lista).
// Un click pe o ancora o fixeaza pana la urmatoarea derulare facuta de utilizator, altfel sectiunile
// de la capat (care nu mai ajung pana sus) nu s-ar putea marca niciodata.
function useActiveSection(ids: string[]): [string, (id: string) => void] {
  const key = ids.join('|');
  const [active, setActive] = useState('');
  const pinned = useRef(false);

  useEffect(() => {
    const list = key ? key.split('|') : [];
    if (list.length === 0) return;

    const compute = () => {
      if (pinned.current) return;
      let current = list[0];
      let currentTop = Number.NEGATIVE_INFINITY;
      for (const id of list) {
        const el = document.getElementById(id);
        if (!el) continue;
        const top = el.getBoundingClientRect().top;
        // la sectiuni asezate una langa alta (acelasi inceput) ramane prima din lista
        if (top <= ACTIVE_OFFSET && top > currentTop) {
          current = id;
          currentTop = top;
        }
      }
      const doc = document.documentElement;
      const atBottom = window.scrollY > 0 && window.innerHeight + window.scrollY >= doc.scrollHeight - 2;
      const last = list[list.length - 1];
      if (atBottom && last && document.getElementById(last)) current = last;
      if (current) setActive(current);
    };
    const unpin = () => {
      pinned.current = false;
    };

    compute();
    window.addEventListener('scroll', compute, { passive: true });
    window.addEventListener('resize', compute);
    window.addEventListener('wheel', unpin, { passive: true });
    window.addEventListener('touchmove', unpin, { passive: true });
    window.addEventListener('keydown', unpin);
    return () => {
      window.removeEventListener('scroll', compute);
      window.removeEventListener('resize', compute);
      window.removeEventListener('wheel', unpin);
      window.removeEventListener('touchmove', unpin);
      window.removeEventListener('keydown', unpin);
    };
  }, [key]);

  const select = useCallback((id: string) => {
    pinned.current = true;
    setActive(id);
  }, []);

  return [ids.includes(active) ? active : (ids[0] ?? ''), select];
}

// Navigare in pagina (ancore catre sectiuni), folosita de "Firma mea" si de "Portofel": un rand de
// etichete lipit sub antet; pe telefon randul se deruleaza in lateral.
export function SectionNav({ items, label }: { items: SectionNavItem[]; label: string }) {
  const [active, select] = useActiveSection(items.map((item) => item.id));
  const row = useRef<HTMLElement>(null);
  // eticheta sectiunii curente ramane la vedere in randul derulabil (doar pe orizontala)
  useEffect(() => {
    const nav = row.current;
    const tag = nav?.querySelector<HTMLElement>('[aria-current]');
    if (nav && tag) nav.scrollTo?.({ left: tag.offsetLeft - nav.clientWidth / 2 + tag.clientWidth / 2 });
  }, [active]);
  return (
    <nav ref={row} aria-label={label} className="adm-sectionnav">
      {items.map((item) => (
        <a
          key={item.id}
          href={`#${item.id}`}
          aria-current={item.id === active ? 'location' : undefined}
          onClick={() => select(item.id)}
          className={cn('adm-tag', item.id === active && 'adm-selected')}
        >
          {item.label}
        </a>
      ))}
    </nav>
  );
}
