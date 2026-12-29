import * as React from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

// Select — native stilizat (merge direct cu react-hook-form register). Marimea si marginea: vezi input.tsx.
export const Select = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement>
>(({ className, children, ...props }, ref) => (
  // h-fit: langa un camp mai inalt din acelasi rand, sageata ramane in dreptul campului
  <div className="relative h-fit">
    <select
      ref={ref}
      className={cn(
        'field-text flex h-10 w-full appearance-none rounded-md border border-field bg-surface px-3 pr-9 py-2 transition-colors',
        'focus-visible:outline-none focus-visible:border-foreground focus-visible:ring-2 focus-visible:ring-foreground/5',
        'disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    >
      {children}
    </select>
    <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
  </div>
));
Select.displayName = 'Select';
