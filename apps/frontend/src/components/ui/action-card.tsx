import type { LucideIcon } from 'lucide-react';
import { ArrowRight } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { cn } from '@/lib/utils';
import { buttonVariants } from './button';
import { Card } from './card';

// Regula cardurilor puse in grila (2026-12-18, PO: „unul mai sus, altul mai jos, nu e nicio regula”):
// toate grilele au aceleasi coloane, iar cardurile dintr-un rand impart aceleasi linii (subgrid).
// Un titlu pe doua randuri impinge la fel toate cardurile de langa el, deci butoanele raman la nivel.
// Fiecare card = `alignedCard[n]` + exact n copii directi. Vezi docs/design-tokens.md.
export const alignedGrid = '-mb-4 grid grid-cols-1 gap-x-4 sm:grid-cols-2 xl:grid-cols-3';
export const alignedCard = {
  3: 'mb-4 row-span-3 grid grid-cols-1 grid-rows-subgrid',
  4: 'mb-4 row-span-4 grid grid-cols-1 grid-rows-subgrid',
} as const;

/** Cifrele mari: DM Sans. In Marcellus cifrele au inaltimi diferite si par puse stramb. */
export const figureClass = 'font-sans font-semibold tabular-nums tracking-[-0.02em]';

export type ActionCardTone = 'attention' | 'danger' | 'neutral';

const TILE: Record<ActionCardTone, string> = {
  attention: 'bg-amber-soft text-amber',
  danger: 'bg-crimson-soft text-crimson',
  neutral: 'bg-surface-3 text-muted-foreground',
};

export interface ActionCardProps {
  icon: LucideIcon;
  /** numarul deja formatat */
  count: string;
  title: string;
  description: string;
  /** verbul actiunii, pe buton */
  action: string;
  href: string;
  /** attention = asteapta o hotarare; danger = ceva a picat; neutral = fara numar cunoscut */
  tone?: ActionCardTone;
}

/**
 * Card cu o singura actiune: iconita si cifra sus, titlul, explicatia, butonul jos. Culoarea sta doar
 * pe iconita (starea) si pe buton (actiunea); textul ramane in culorile de citit. Se pune in `alignedGrid`.
 */
export function ActionCard({ icon: Icon, count, title, description, action, href, tone = 'attention' }: ActionCardProps) {
  return (
    <Card asChild padding="none" interactive className={cn(alignedCard[4], 'group p-5')}>
      <Link href={href}>
        <span className="flex items-center justify-between gap-3">
          <span className={cn('grid size-11 shrink-0 place-items-center rounded-lg', TILE[tone])}>
            <Icon aria-hidden className="size-5" />
          </span>
          <span className={cn(figureClass, 'text-4xl leading-none', tone === 'neutral' ? 'text-muted-foreground' : 'text-foreground')}>
            {count}
          </span>
        </span>
        <span className="pt-4 text-base font-semibold leading-snug text-foreground">{title}</span>
        <span className="pt-1 text-sm text-muted-foreground">{description}</span>
        <span className="self-end pt-4">
          <span
            className={cn(
              buttonVariants({ variant: tone === 'neutral' ? 'outline' : 'walnut', size: 'lg' }),
              'w-full',
              tone !== 'neutral' && 'group-hover:bg-walnut-deep',
            )}
          >
            {action}
            <ArrowRight aria-hidden />
          </span>
        </span>
      </Link>
    </Card>
  );
}
