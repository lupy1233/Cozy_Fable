import * as React from 'react';
import { cn } from '@/lib/utils';

// Marimea si marginea: vezi input.tsx.
export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(
      'field-text flex min-h-[88px] w-full rounded-md border border-field bg-surface px-3 py-2 transition-colors',
      'placeholder:text-muted-foreground',
      'focus-visible:outline-none focus-visible:border-foreground focus-visible:ring-2 focus-visible:ring-foreground/5',
      'disabled:cursor-not-allowed disabled:opacity-50',
      className,
    )}
    {...props}
  />
));
Textarea.displayName = 'Textarea';
