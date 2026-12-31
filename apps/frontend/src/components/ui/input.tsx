import * as React from 'react';
import { cn } from '@/lib/utils';

// Input — portat din prototip (.input). Focus pe border ink.
// .field-text: 16px pe telefon (altfel iPhone-ul mareste pagina la atingere), 14px de la 640px;
// border-field: marginea unui camp se vede (3.1:1). In consola si pe ecranele de cont ambele raman ca inainte (globals.css).
export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, type, ...props }, ref) => (
    <input
      type={type}
      ref={ref}
      className={cn(
        'field-text flex h-10 w-full rounded-md border border-field bg-surface px-3 py-2 transition-colors',
        'placeholder:text-muted-foreground file:border-0 file:bg-transparent file:text-sm file:font-medium',
        'focus-visible:outline-none focus-visible:border-foreground focus-visible:ring-2 focus-visible:ring-foreground/5',
        'disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = 'Input';
