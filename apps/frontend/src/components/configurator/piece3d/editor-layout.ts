'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { sceneBottomAfterScroll, useStickyHeaderHeight, zonePanelScrollDelta } from './sticky-scene';

// Asezarea editorului dupa latimea LUI, nu a ferestrei: acelasi editor sta in formular (353 px pe
// telefon, 576 px la 1024, 704 px la 1440) si in fereastra din Studio (361 px / 992 px).
//   phone, tablet = modelul lipit sus, partile pe file; wide, large = modelul in stanga, partile deschise in dreapta
export type EditorLayout = 'phone' | 'tablet' | 'wide' | 'large';

// fereastra scunda = telefonul tinut pe lat: modelul lipit sus ar acoperi tot panoul, deci stau alaturi de la 520 px
export const LOW_WINDOW_PX = 480;
export function layoutFor(width: number, windowHeight = Infinity): EditorLayout {
  // latime necunoscuta (fara asezare in pagina, ca in teste): tot ce exista se vede
  if (!(width > 0)) return 'wide';
  return width < 520 ? 'phone' : width < (windowHeight < LOW_WINDOW_PX ? 520 : 680) ? 'tablet' : width < 900 ? 'wide' : 'large';
}
export const isNarrow = (layout: EditorLayout) => layout === 'phone' || layout === 'tablet';

// Elementul din ref, de indata ce apare: mobilierul deseneaza editorul abia dupa ce are o
// configuratie, deci la prima randare ref-ul poate fi inca gol.
function useAttached(ref: RefObject<HTMLElement | null>): HTMLElement | null {
  const [node, setNode] = useState<HTMLElement | null>(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- citit dupa fiecare randare; aceeasi valoare nu mai randeaza
  useLayoutEffect(() => { setNode(ref.current); });
  return node;
}

export function useEditorLayout(root: RefObject<HTMLElement | null>): { layout: EditorLayout; width: number } {
  const [width, setWidth] = useState(0);
  const [windowHeight, setWindowHeight] = useState(Infinity);
  const el = useAttached(root);
  useLayoutEffect(() => {
    if (!el) return;
    // inaltimea ferestrei se citeste cand editorul isi schimba marimea (telefonul intors), nu la fiecare schimbare a ferestrei:
    // tastatura deschisa pe o tableta nu muta campul in care se scrie
    const read = () => { setWidth(el.clientWidth); setWindowHeight(window.innerHeight); };
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, [el]);
  return { layout: layoutFor(width, windowHeight), width };
}

// Aceeasi functie la fiecare randare, cu ce stie cea mai noua: pentru scena, care nu se redeseneaza
// cand i se schimba doar functiile.
export function useSteady<A extends unknown[]>(fn: (...args: A) => void): (...args: A) => void {
  const latest = useRef(fn);
  useLayoutEffect(() => { latest.current = fn; });
  return useCallback((...args: A) => latest.current(...args), []);
}

// Cutia care deruleaza in jurul editorului: fereastra din Studio are derularea ei. null = pagina.
function scrollerOf(el: HTMLElement | null): HTMLElement | null {
  for (let node = el?.parentElement ?? null; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
    const { overflowY } = window.getComputedStyle(node);
    if (overflowY === 'auto' || overflowY === 'scroll') return node;
  }
  return null;
}

// marginea interioara a cutiei: browserul lipeste elementele sub ea, nu la marginea cutiei
const paddingTop = (el: HTMLElement | null) => (el ? parseFloat(window.getComputedStyle(el).paddingTop) || 0 : 0);

// Unde se lipeste modelul: sub antetul paginii sau, intr-o fereastra, la marginea ei de sus.
export function useStickyTop(root: RefObject<HTMLElement | null>): number {
  const header = useStickyHeaderHeight();
  const [box, setBox] = useState<number | null>(null);
  const el = useAttached(root);
  useLayoutEffect(() => {
    const scroller = scrollerOf(el);
    setBox(scroller && -paddingTop(scroller));
  }, [el]);
  return box ?? header ?? 64;
}

// Un control adus pe ecran cu tastatura (Tab, Shift+Tab) nu ramane sub modelul lipit sus: panoul
// spune in --clear-top cat loc ocupa sus tot ce e lipit.
export function useClearOfStage({ sticky, panel, top, narrow }: {
  sticky: RefObject<HTMLElement | null>;
  panel: RefObject<HTMLElement | null>;
  top: number;
  narrow: boolean;
}) {
  useLayoutEffect(() => {
    const scene = sticky.current, target = panel.current;
    if (!scene || !target) return;
    const write = () => target.style.setProperty('--clear-top', `${Math.max(0, top) + (narrow ? scene.offsetHeight : 12)}px`);
    write();
    if (!narrow || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(write);
    observer.observe(scene);
    return () => observer.disconnect();
  }, [sticky, panel, top, narrow]);
}

// Dupa atingerea unui compartiment sau schimbarea partii, panoul ei vine sub modelul lipit sus, nu
// ramane sub el sau sub bara cu butoane (40.5, revizuire M2).
export function useRevealPanel({ sticky, panel, top, narrow }: {
  sticky: RefObject<HTMLElement | null>;
  panel: RefObject<HTMLElement | null>;
  top: number;
  narrow: boolean;
}) {
  const [asked, setAsked] = useState(0);
  const now = useRef({ top, narrow });
  now.current = { top, narrow };
  useEffect(() => {
    if (asked === 0) return;
    const scene = sticky.current, target = panel.current;
    if (!scene || !target) return;
    const calm = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const behavior = calm ? 'auto' : 'smooth';
    if (!now.current.narrow) {
      // pe lat modelul e mereu alaturi: ajunge ca partea cu interiorul sa fie pe ecran
      target.querySelector('[data-part="inside"]')?.scrollIntoView?.({ block: 'nearest', behavior });
      return;
    }
    const scroller = scrollerOf(scene);
    const box = scroller?.getBoundingClientRect();
    const bar = scroller ? null : document.querySelector('[data-sticky-action-bar]');
    const barTop = bar && window.getComputedStyle(bar).position === 'sticky' ? bar.getBoundingClientRect().top : Infinity;
    const delta = zonePanelScrollDelta(
      target.getBoundingClientRect(),
      sceneBottomAfterScroll(scene.getBoundingClientRect(), now.current.top + (box?.top ?? 0) + paddingTop(scroller)),
      Math.min(window.innerHeight, box?.bottom ?? Infinity, barTop),
    );
    if (delta !== 0) (scroller ?? window).scrollBy({ top: delta, behavior });
  }, [asked, sticky, panel]);
  return useCallback(() => setAsked((n) => n + 1), []);
}
