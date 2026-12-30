'use client';

import { useSearchParams } from 'next/navigation';
import { useCallback, useMemo } from 'react';
import { askedQuestions, questionState, type FirmRules, type Question } from './registry';

// Unde e omul pe pagina: capitolele, o intrebare sau lista raspunsurilor. Locul sta in adresa (`?q=<id>`, `?view=changed`), deci
// „inapoi” al browserului si al telefonului se intoarce la intrebarea dinainte, iar o intrebare se poate trimite unui coleg.
export const HOW_WE_WORK_PATH = '/quoting/rules/how-we-work';
export const LIST_FILTERS = ['CHANGED', 'LATER', 'BRAND', 'ALL'] as const;
export type ListFilter = (typeof LIST_FILTERS)[number];
/** pe unde se merge dupa raspuns: guided = urmatoarea fara raspuns; chapter = urmatoarea din capitol; list = inapoi in lista */
export type Walk = 'guided' | 'chapter' | 'list';
export type Place = { view: 'chapters' } | { view: 'list'; filter: ListFilter } | { view: 'question'; id: string; walk: Walk; filter: ListFilter };

const filterOf = (v: string | null): ListFilter => LIST_FILTERS.find((f) => f === v?.toUpperCase()) ?? 'CHANGED';
export function readPlace(params: Pick<URLSearchParams, 'get'>): Place {
  const id = params.get('q'), filter = filterOf(params.get('filter')), walk = params.get('in');
  if (id) return { view: 'question', id, walk: walk === 'chapter' || walk === 'list' ? walk : 'guided', filter };
  return params.get('view') === 'changed' ? { view: 'list', filter } : { view: 'chapters' };
}
export function placeQuery(place: Place): string {
  const p = new URLSearchParams();
  if (place.view === 'question') { p.set('q', place.id); if (place.walk !== 'guided') p.set('in', place.walk); }
  if (place.view === 'list') p.set('view', 'changed');
  if (place.view !== 'chapters' && place.filter !== 'CHANGED') p.set('filter', place.filter.toLowerCase());
  const s = p.toString();
  return s ? `?${s}` : '';
}
/** legatura spre o intrebare, din alte pagini */
export const questionHref = (id: string): string => `${HOW_WE_WORK_PATH}${placeQuery({ view: 'question', id, walk: 'guided', filter: 'CHANGED' })}`;
export const atQuestion = (q: Question, walk: Walk, filter: ListFilter = 'CHANGED'): Place => ({ view: 'question', id: q.id, walk, filter });

/* cate intrari de istoric a facut pagina: „Inapoi” se intoarce pe ele, dar nu scoate omul din pagina cand a venit direct la o intrebare */
const depth = (): number => Number((window.history.state as { howWeWork?: unknown } | null)?.howWeWork) || 0;
export function usePlace(): { place: Place; go: (to: Place) => void; swap: (to: Place) => void; back: () => void } {
  const params = useSearchParams();
  const place = useMemo(() => readPlace(params), [params]);
  const go = useCallback((to: Place) => window.history.pushState({ howWeWork: depth() + 1 }, '', `${window.location.pathname}${placeQuery(to)}`), []);
  /* alt filtru in aceeasi lista: „inapoi” nu trece prin fiecare */
  const swap = useCallback((to: Place) => window.history.replaceState({ howWeWork: depth() }, '', `${window.location.pathname}${placeQuery(to)}`), []);
  const back = useCallback(() => {
    if (depth() > 0) window.history.back();
    else window.history.replaceState({ howWeWork: 0 }, '', window.location.pathname);
  }, []);
  return { place, go, swap, back };
}

/** intrebarile prin care se merge impreuna cu aceasta: cele de la prima trecere sau, separat, celelalte; din capitol, doar ale lui */
export const walkList = (firm: FirmRules, q: Question, walk: Walk): Question[] =>
  askedQuestions(firm).filter((x) => x.first === q.first && (walk === 'guided' || x.chapter === q.chapter));
/** prima intrebare fara raspuns: intai cele de la primul corp */
export const nextOpen = (firm: FirmRules, first?: boolean): Question | undefined => {
  const open = askedQuestions(firm).filter((x) => questionState(firm, x) === 'OPEN' && (first === undefined || x.first === first));
  return open.find((x) => x.first) ?? open[0];
};
export function placeAfter(firm: FirmRules, q: Question, walk: Walk, filter: ListFilter): Place {
  if (walk === 'list') return { view: 'list', filter };
  const list = walkList(firm, q, walk), at = list.findIndex((x) => x.id === q.id);
  if (walk === 'chapter') { const next = list[at + 1]; return next ? atQuestion(next, walk) : { view: 'chapters' }; }
  const next = [...list.slice(at + 1), ...list.slice(0, Math.max(0, at))].find((x) => questionState(firm, x) === 'OPEN');
  return next ? atQuestion(next, walk) : { view: 'chapters' };
}
