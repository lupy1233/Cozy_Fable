import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-all focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default:
          'bg-primary text-primary-foreground shadow hover:bg-primary/90 active:translate-y-px',
        // "walnut" = accentul de brand (nuc).
        // Umbra colorata + lift la hover: actiunea principala iese in fata
        // fara sa schimbe paleta (feedback PO 2026-07-31, "butoane mai vizibile").
        walnut:
          'bg-walnut text-primary-foreground shadow-md shadow-walnut/30 hover:bg-walnut-deep hover:shadow-lg hover:shadow-walnut/35 hover:-translate-y-px active:translate-y-px active:shadow-sm',
        destructive:
          'bg-destructive text-destructive-foreground shadow-sm hover:bg-destructive/90 active:translate-y-px',
        outline:
          'border border-border-2 bg-surface shadow-sm hover:border-muted-2 hover:bg-secondary hover:shadow-sheet active:translate-y-px active:shadow-none',
        // contur vizibil: butoanele secundare (+/-, actiuni de rand) nu se mai
        // topesc in fundal (feedback PO 2026-07-31)
        secondary:
          'border border-border-2 bg-secondary text-secondary-foreground shadow-sm hover:border-walnut/50 hover:bg-secondary/80 hover:text-walnut',
        // pe banda de nuc (CtaBand): butonul e coala de hartie, nu nuc pe nuc; inelul de focus, si el deschis, are o distanta de buton
        onWalnut:
          'bg-on-walnut font-semibold text-walnut-deep shadow-sm hover:bg-on-walnut/90 active:translate-y-px focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-walnut-deep',
        ghost: 'hover:bg-accent hover:text-accent-foreground',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-9 px-4 py-2',
        sm: 'h-8 rounded-md px-3 text-xs',
        // `lg` = 44px, `icon` = 44px sub 1024px: tinta de atins pe telefon. Inaltimea vine din globals.css
        // (--control-*), fiindca in consola firmelor si pe ecranele de cont ramane cea de dinainte.
        // Un h-* dat de apelant castiga, ca la orice utilitar.
        lg: 'h-[var(--control-lg)] rounded-md px-5 text-sm',
        // actiunea principala pe telefon: 48px, de obicei cu className="w-full sm:w-auto"
        xl: 'h-12 rounded-md px-8 text-base',
        icon: 'h-[var(--control-icon)] w-[var(--control-icon)]',
        'icon-sm': 'h-8 w-8 rounded-md',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />
    );
  },
);
Button.displayName = 'Button';

export { Button, buttonVariants };
