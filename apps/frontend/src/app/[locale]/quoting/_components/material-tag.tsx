'use client';

import { useTranslations } from 'next-intl';
import type { FrontKind } from '@/lib/quoting/workspace-model';
import { cn } from '@/lib/utils';

// OR-4 — eticheta de material a frontului: mostra de culoare DOAR cand catalogul are culoarea (fara colorHex, fara patrat:
// un patrat gri ar parea o culoare reala) + PAL / MDF / Sticla pe culori diferite; NONE = corp fara fronturi
const TONE: Record<FrontKind, string> = {
  PAL: 'bg-sage-soft text-sage-ink',
  MDF: 'bg-walnut-soft text-walnut',
  GLASS: 'bg-info-soft text-info',
  // OR-P: produsul cumparat (canapea, fotoliu, lavoar …)
  PRODUCT: 'bg-surface-3 text-foreground',
  NONE: 'bg-surface-3 text-muted-foreground',
};
// marginea stanga a randului, pe categoria frontului (nota PO: PAL / MDF / Sticla se deosebesc dintr-o privire)
export const FRONT_EDGE: Record<FrontKind, string> = {
  PAL: 'border-l-sage',
  MDF: 'border-l-walnut',
  GLASS: 'border-l-info',
  PRODUCT: 'border-l-foreground/40',
  NONE: 'border-l-transparent',
};
const HEX = /^#[0-9a-f]{3}([0-9a-f]{3})?$/i;

export function MaterialTag({ kind, color, className }: { kind: FrontKind; color?: string | null; className?: string }) {
  const t = useTranslations('Quoting.material');
  const swatch = color && HEX.test(color) ? color : null;
  return (
    <span className={cn('inline-flex shrink-0 items-center gap-1', className)} data-kind={kind} data-testid="material-tag">
      {swatch && <span className="h-3.5 w-3.5 rounded-sm border border-foreground/20" style={{ background: swatch }} aria-hidden data-testid="material-swatch" />}
      <span className={cn('rounded px-1 font-mono text-micro font-semibold uppercase leading-4', TONE[kind])}>{t(kind)}</span>
    </span>
  );
}
