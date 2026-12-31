/* Productie: propozitiile feroneriei care nu are gauri in program sau nu are cod (hardware-places.ts, drawer-runner.ts), romana si engleza
   la un loc, ca fisa si ecranul sa spuna acelasi lucru. Nu se adreseaza nimanui, deci nu au doua voci. */
import type { PlacedHardware } from '../hardware-places';
import type { OrderHardware } from '../order-list';
import type { ProductionCabinet } from '../types';
import { mm } from './drawing';
import { drawingNumber, type DrawingLocale } from './drawing-texts';
import { partNumber } from './isometric';

interface PlaceTexts {
  rail: (up: string, front: string) => string; gaps: (numbers: number[]) => string;
  doorEnd: (p: { knob: boolean; edge: string; first: string; top: boolean }) => string;
  doorCentre: (p: { knob: boolean; edge: string; up: string; floor: string | null }) => string;
  drawer: (knob: boolean, down: string | null) => string; flap: (knob: boolean, up: string) => string;
  doors: (numbers: string[], row: PlacedHardware['row']) => string;
}
const TEXTS: Record<DrawingLocale, PlaceTexts> = {
  ro: {
    rail: (up, front) => `axul la ${up} mm peste fața de sus a fundului și la ${front} mm de muchia din față`, gaps: (x) => `în ${x.length > 1 ? 'golurile' : 'golul'} ${x.join(', ')} din stânga`,
    doorEnd: ({ knob, edge, first, top }) => `${knob ? 'gaura' : 'vertical, prima gaură'} la ${edge} mm de muchia fără balamale și la ${first} mm de capătul de ${top ? 'sus' : 'jos'} al ușii`,
    doorCentre: ({ knob, edge, up, floor }) => `${knob ? 'gaura' : 'vertical, mijlocul'} la ${up} mm de capătul de jos al ușii${floor === null ? '' : ` (${floor} mm de la podea)`} și la ${edge} mm de muchia fără balamale`,
    drawer: (knob, down) => (knob ? '' : 'orizontal, ') + (down === null ? 'în mijlocul frontului de sertar, pe lățime și pe înălțime' : `la mijlocul lățimii frontului, la ${down} mm de marginea lui de sus`), flap: (knob, up) => `${knob ? '' : 'orizontal, '}la mijlocul lățimii clapetei, la ${up} mm de marginea ei de jos`,
    doors: (numbers, row) => `la ${numbers.length > 1 ? 'ușile' : 'ușa'} ${numbers.join(', ')}${row ? `, cea de ${row === 'UPPER' ? 'sus' : 'jos'}` : ''}`,
  },
  en: {
    rail: (up, front) => `axis ${up} mm above the top face of the bottom panel and ${front} mm from the front edge`, gaps: (x) => `in ${x.length > 1 ? 'openings' : 'opening'} ${x.join(', ')} from the left`,
    doorEnd: ({ knob, edge, first, top }) => `${knob ? 'hole' : 'vertical, first hole'} ${edge} mm from the edge without hinges and ${first} mm from the ${top ? 'top' : 'bottom'} end of the door`,
    doorCentre: ({ knob, edge, up, floor }) => `${knob ? 'hole' : 'vertical, centre'} ${up} mm from the bottom end of the door${floor === null ? '' : ` (${floor} mm from the floor)`} and ${edge} mm from the edge without hinges`,
    drawer: (knob, down) => (knob ? '' : 'horizontal, ') + (down === null ? 'in the middle of the drawer front, both ways' : `in the middle of the front’s width, ${down} mm from its top edge`), flap: (knob, up) => `${knob ? '' : 'horizontal, '}in the middle of the flap’s width, ${up} mm from its bottom edge`,
    doors: (numbers, row) => `on ${numbers.length > 1 ? 'doors' : 'door'} ${numbers.join(', ')}${row ? `, the ${row === 'UPPER' ? 'upper' : 'lower'} one` : ''}`,
  },
};
/** `on` = „la ușa 08, cea de sus”, „în golul 2 din stânga”: gol cand toate manerele de pe usi (toate barele) stau la fel */
export interface PlaceText { on: string; text: string }
/** locul fiecarui fel de asezare, in ordinea lui */
export function placeTexts(places: readonly PlacedHardware[], locale: DrawingLocale = 'ro'): PlaceText[] {
  const t = TEXTS[locale], n = (x: number): string => drawingNumber(mm(x), locale), isDoor = (x: PlacedHardware): boolean => x.place.kind === 'DOOR_END' || x.place.kind === 'DOOR_CENTRE';
  const several = (is: (x: PlacedHardware) => boolean): boolean => places.filter(is).length > 1;
  return places.map((x): PlaceText => {
    const { place: p, parts, row, gaps } = x;
    if (p.kind === 'RAIL') return { on: gaps && several((y) => y.place.kind === 'RAIL') ? t.gaps([...gaps].sort((a, b) => a - b)) : '', text: t.rail(n(p.up), n(p.front)) };
    if (p.kind === 'DRAWER') return { on: '', text: t.drawer(p.knob, p.down === null ? null : n(p.down)) };
    if (p.kind === 'FLAP') return { on: '', text: t.flap(p.knob, n(p.up)) };
    const text = p.kind === 'DOOR_END' ? t.doorEnd({ knob: p.knob, edge: n(p.edge), first: n(p.first), top: p.end === 'TOP' }) : t.doorCentre({ knob: p.knob, edge: n(p.edge), up: n(p.up), floor: p.floor === null ? null : n(p.floor) });
    return { on: several(isDoor) ? t.doors([...parts].map(partNumber).sort(), row) : '', text };
  });
}
/** pe un rand, locurile bucatilor alese (`has` primeste indicele din cabinet.hardware); gol = nu li se stie locul */
export const placeLine = (places: readonly PlacedHardware[], has: (item: number) => boolean, locale: DrawingLocale = 'ro'): string =>
  placeTexts(places, locale).flatMap(({ on, text }, k) => (places[k].items.some(has) ? [[on, text].filter(Boolean).join(': ')] : [])).join('; ');
/** acelasi lucru, pentru un rand din feroneria corpului (hardwareTotals) */
export function placeOfRow(c: Pick<ProductionCabinet, 'hardware'>, places: readonly PlacedHardware[], row: Pick<OrderHardware, 'kind' | 'variant' | 'size' | 'drilled'>, locale: DrawingLocale = 'ro'): string {
  return row.drilled ? '' : placeLine(places, (i) => { const h = c.hardware[i]; return h.kind === row.kind && (h.size ?? null) === row.size && (row.variant === null || h.variant === row.variant); }, locale);
}
