import { cn } from '@/lib/utils';

/* Productie — butoanele din barele vizualizatorului: aceeasi forma peste tot, mari pe telefon si pe ecranele cu degetul */
export const chip = (active: boolean, compact: boolean) => cn(
  'inline-flex items-center justify-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut disabled:cursor-not-allowed disabled:opacity-45 [&_svg]:h-4 [&_svg]:w-4 [&_svg]:shrink-0',
  compact ? 'min-h-11 min-w-11' : 'min-h-8 min-w-8 pointer-coarse:min-h-11 pointer-coarse:min-w-11',
  active ? 'border-walnut bg-walnut text-white' : 'border-border-2 bg-surface text-foreground hover:bg-walnut-soft',
);
