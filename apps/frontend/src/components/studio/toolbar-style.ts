import { cn } from '@/lib/utils';

/* Butoanele de peste camera 3D. O bara e o singura foaie: butoanele din ea nu mai au fiecare chenarul lui, doar un fond cand treci
   peste ele sau cand sunt pornite. Pe telefon tinta are cel putin 44 px, iar cele cu text scurt sunt celule: iconita si, sub ea,
   un cuvant. */

const base = 'inline-flex shrink-0 items-center justify-center rounded-lg text-foreground transition-colors [@media(hover:hover)]:hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut disabled:pointer-events-none disabled:opacity-40 aria-pressed:bg-walnut-soft aria-pressed:text-walnut-deep aria-expanded:bg-walnut-soft aria-expanded:text-walnut-deep';
const cell = 'h-[3.25rem] flex-1 flex-col gap-0.5 px-0.5 text-center text-xs leading-tight [&_svg]:size-[1.125rem]';

/** foaia unei bare */
export const barSheet = 'rounded-xl border border-border bg-surface/95 shadow-sheet backdrop-blur-md';
/** buton din bara de sus sau din bara vederii */
export const barAction = cn(base, 'h-11 min-w-11 gap-1.5 px-2.5 text-sm lg:h-10 lg:min-w-10');
/** buton din bara de jos */
export const dockAction = cn(base, cell, 'sm:h-11 sm:min-w-11 sm:flex-none sm:flex-row sm:gap-1.5 sm:px-3 sm:text-sm sm:font-medium sm:[&_svg]:size-4');
/** buton din panoul piesei alese */
export const cellAction = cn(base, cell, 'sm:flex-row sm:gap-1.5 sm:text-ui sm:[&_svg]:size-3.5');
/** buton de sine statator, in coltul imaginii */
export const cornerAction = cn(base, 'h-10 gap-2 border border-border bg-surface/95 px-3.5 text-sm font-medium shadow-sheet backdrop-blur-md');
