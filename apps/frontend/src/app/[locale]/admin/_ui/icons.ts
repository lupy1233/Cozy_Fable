import { createLucideIcon } from 'lucide-react';

// Pictograme Lucide care arata altfel in versiunea proiectului (1.18) decat in designul
// aprobat (desenul mai nou din Lucide). Restul se iau direct din lucide-react.
export const CreditCard = createLucideIcon('credit-card', [
  ['rect', { width: '20', height: '14', x: '2', y: '5', rx: '2', key: 'box' }],
  ['line', { x1: '2', x2: '22', y1: '10', y2: '10', key: 'band' }],
  ['path', { d: 'M6 14h2', key: 'chip' }],
]);

export const CalendarDays = createLucideIcon('calendar-days', [
  ['path', { d: 'M8 2v3', key: 'l' }],
  ['path', { d: 'M16 2v3', key: 'r' }],
  ['rect', { x: '3', y: '3', width: '18', height: '18', rx: '2', key: 'box' }],
  ['path', { d: 'M3 9h18', key: 'head' }],
  ['path', { d: 'M8 13h.01', key: 'd1' }],
  ['path', { d: 'M12 13h.01', key: 'd2' }],
  ['path', { d: 'M16 13h.01', key: 'd3' }],
  ['path', { d: 'M8 17h.01', key: 'd4' }],
  ['path', { d: 'M12 17h.01', key: 'd5' }],
  ['path', { d: 'M16 17h.01', key: 'd6' }],
]);

export const BookOpen = createLucideIcon('book-open', [
  ['path', { d: 'M12 5v16', key: 'spine' }],
  [
    'path',
    {
      d: 'M20.001 19A2 2 0 0 0 22 17V5a2 2 0 0 0-1.999-2L16 3.002A5 5 0 0 0 12 5a5 5 0 0 0-4-2H4a2 2 0 0 0-2 2v12a2 2 0 0 0 1.999 2H8a5 5 0 0 1 4 2 5 5 0 0 1 4-2z',
      key: 'pages',
    },
  ],
]);

export const CircleHelp = createLucideIcon('circle-help', [
  ['circle', { cx: '12', cy: '12', r: '10', key: 'ring' }],
  ['path', { d: 'M9 9.5a3 2.5 0 0 1 6 0c0 2-2 2-3 3.5', key: 'hook' }],
  ['path', { d: 'M12 17h.01', key: 'dot' }],
]);

export const CircleCheck = createLucideIcon('circle-check', [
  ['circle', { cx: '12', cy: '12', r: '10', key: 'ring' }],
  ['path', { d: 'm16 9-5.5 5.5L8 12', key: 'tick' }],
]);
