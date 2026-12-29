import { cn } from '@/lib/utils';

/* Productie — butoanele din barele vizualizatorului: aceeasi forma peste tot, mari pe telefon; pe orice ecran cu degetul le mareste
   production3d.css */
export const chip = (active: boolean, compact: boolean) => cn('p3-btn', active && 'p3-on', compact ? 'min-h-11 min-w-11' : 'min-h-9 min-w-9');
