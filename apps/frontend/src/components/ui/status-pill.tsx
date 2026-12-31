import { Check } from 'lucide-react';
import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/utils';

// StatusPill — starea unui lucru pe paginile clientului (cerere, oferta, firma verificata).
// Culoarea sta in punct si in fondul slab, cuvintele raman in cerneala: se citesc la orice stare.
// O singura pastila pe card. Badge (litere de masina de scris) ramane pentru firme si admin.
//   turn    = e randul clientului       waiting = se asteapta altcineva     good = merge bine / verificat
//   problem = disputa, eroare           done    = incheiat (fara fond, cu bifa)
export type StatusTone = 'turn' | 'waiting' | 'good' | 'problem' | 'done';

const TONE: Record<StatusTone, { pill: string; dot: string; page: string }> = {
  turn: { pill: 'bg-walnut-soft text-walnut-deep', dot: 'bg-walnut', page: 'border-walnut/30' },
  waiting: { pill: 'border-border bg-surface-2 text-ink-2', dot: 'bg-brass', page: 'border-brass/30' },
  good: { pill: 'bg-sage-soft text-ink-2', dot: 'bg-sage', page: 'border-sage/30' },
  problem: { pill: 'bg-crimson-soft text-ink-2', dot: 'bg-crimson', page: 'border-crimson/30' },
  done: { pill: 'px-0 text-muted-foreground', dot: '', page: '' },
};

export interface StatusPillProps extends HTMLAttributes<HTMLSpanElement> {
  tone: StatusTone;
  /** in locul punctului (al bifei la `done`): o iconita mica, ex. ceas la un termen apropiat, linie la „anulata” */
  icon?: ReactNode;
  /** pe ivoriul paginii, nu pe un card: fondurile slabe s-ar pierde, deci primeste un contur in culoarea punctului */
  onPage?: boolean;
  children: ReactNode;
}

export function StatusPill({ tone, icon, onPage = false, className, children, ...props }: StatusPillProps) {
  const look = TONE[tone];
  return (
    <span
      className={cn(
        'inline-flex h-6 max-w-full items-center gap-1.5 whitespace-nowrap rounded-full border border-transparent px-2.5 text-ui font-medium [&_svg]:size-3.5 [&_svg]:shrink-0',
        look.pill,
        onPage && look.page,
        className,
      )}
      {...props}
    >
      {icon ?? (tone === 'done' ? <Check aria-hidden strokeWidth={2.5} /> : <span aria-hidden className={cn('size-[7px] shrink-0 rounded-full', look.dot)} />)}
      <span className="min-w-0 truncate">{children}</span>
    </span>
  );
}
