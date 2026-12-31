import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

// Rand cu intrebare si raspuns: <details> nativ, merge si fara script. Plusul de alama se roteste cand e deschis.
// `deep` = pe nucul inchis al blocului pentru firme: scris ivoriu, linie si plus mai deschise.
export function Question({
  question,
  open,
  deep = false,
  className,
  children,
}: {
  question: string;
  open?: boolean;
  deep?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <details open={open} className={cn('group border-t', deep ? 'border-on-walnut/25' : 'border-border-2/70', className)}>
      <summary
        className={cn(
          'flex min-h-[52px] cursor-pointer list-none items-center justify-between gap-5 py-3 text-base font-medium leading-6 transition-colors [&::-webkit-details-marker]:hidden',
          deep ? 'text-on-walnut' : 'text-foreground [@media(hover:hover)]:hover:text-walnut',
        )}
      >
        {question}
        <span
          aria-hidden
          className={cn('relative size-4 shrink-0 transition-transform duration-200 group-open:rotate-45', deep ? 'text-brass-2' : 'text-brass-ink')}
        >
          <span className="absolute inset-x-0 top-1/2 h-[1.5px] -translate-y-1/2 bg-current" />
          <span className="absolute inset-y-0 left-1/2 w-[1.5px] -translate-x-1/2 bg-current" />
        </span>
      </summary>
      <div className={cn('pb-5 text-pretty text-base leading-6', deep ? 'text-on-walnut/85' : 'max-w-[640px] pr-6 text-muted-foreground')}>{children}</div>
    </details>
  );
}
