'use client';
import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';

// Sheet — fereastra paginilor clientului: pe telefon o foaie care urca de jos, de la 640px o fereastra pe mijloc.
// Antetul si butoanele raman pe loc, doar mijlocul se deruleaza: actiunea nu iese niciodata din ecran.
//   <Sheet open onOpenChange> <SheetContent> <SheetHeader title/> <SheetBody/> <SheetFooter/> </SheetContent> </Sheet>
// Focusul, Escape si atingerea in afara vin din Radix. Fara `animate-out` (se inchide pe loc, ca Popover).
export const Sheet = DialogPrimitive.Root;
export const SheetTrigger = DialogPrimitive.Trigger;
export const SheetClose = DialogPrimitive.Close;

/** voalul si cadrul comune cu IdeaViewer: pozitionarea o face cadrul, deci foaia nu are `transform` de centrare */
export const sheetVeilClass = 'fixed inset-0 z-50 bg-foreground/45 data-[state=open]:animate-in data-[state=open]:fade-in-0';
export const sheetFrameClass = 'pointer-events-none fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6';

const WIDTH = { sm: 'sm:max-w-[440px]', md: 'sm:max-w-[560px]', lg: 'sm:max-w-[760px]' } as const;

// antetul spune ferestrei daca are propozitia de sub titlu: fara ea, `aria-describedby` ar arata spre nimic
const DescribedContext = React.createContext<(described: boolean) => void>(() => {});

export const SheetContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & { width?: keyof typeof WIDTH }
>(({ className, width = 'md', children, onOpenAutoFocus, onCloseAutoFocus, ...props }, ref) => {
  const [described, setDescribed] = React.useState(false);
  const opener = React.useRef<Element | null>(null);
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className={sheetVeilClass} />
      <div className={sheetFrameClass}>
        <DialogPrimitive.Content
          ref={ref}
          {...(described ? {} : { 'aria-describedby': undefined })}
          onOpenAutoFocus={(e) => {
            opener.current = document.activeElement;
            onOpenAutoFocus?.(e);
          }}
          // deschisa din cod (fara SheetTrigger), Radix n-ar sti unde sa intoarca focusul
          onCloseAutoFocus={(e) => {
            onCloseAutoFocus?.(e);
            if (e.defaultPrevented || !(opener.current instanceof HTMLElement) || opener.current === document.body) return;
            e.preventDefault();
            opener.current.focus();
          }}
          className={cn(
            'pointer-events-auto flex max-h-[calc(100dvh-1.5rem)] w-full flex-col overflow-hidden rounded-t-2xl bg-surface shadow-lg outline-none sm:max-h-[min(calc(100dvh-3rem),760px)] sm:rounded-xl',
            'data-[state=open]:animate-sheetIn sm:data-[state=open]:animate-riseIn',
            WIDTH[width],
            className,
          )}
          {...props}
        >
          <DescribedContext.Provider value={setDescribed}>{children}</DescribedContext.Provider>
        </DialogPrimitive.Content>
      </div>
    </DialogPrimitive.Portal>
  );
});
SheetContent.displayName = 'SheetContent';

/** titlu (numele ferestrei), o propozitie optionala si X-ul de 44px */
export function SheetHeader({
  title,
  description,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  className?: string;
}) {
  const t = useTranslations('Accessibility');
  const setDescribed = React.useContext(DescribedContext);
  const hasDescription = Boolean(description);
  React.useEffect(() => {
    setDescribed(hasDescription);
    return () => setDescribed(false);
  }, [setDescribed, hasDescription]);
  return (
    <div className={cn('flex items-start gap-3 px-5 pb-3 pt-4 sm:px-6 sm:pt-5', className)}>
      <div className="min-w-0 flex-1 pt-1.5">
        <DialogPrimitive.Title className="text-balance break-words font-serif text-2xl leading-[1.2]">{title}</DialogPrimitive.Title>
        {description && (
          <DialogPrimitive.Description className="mt-1.5 text-pretty text-lead text-muted-foreground">
            {description}
          </DialogPrimitive.Description>
        )}
      </div>
      <DialogPrimitive.Close className="-mr-2.5 grid size-11 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut">
        <X aria-hidden className="size-5" />
        <span className="sr-only">{t('close')}</span>
      </DialogPrimitive.Close>
    </div>
  );
}

/** partea care se deruleaza; jos, o margine moale arata ca mai urmeaza ceva */
export function SheetBody({ className, children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn('min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-1 sm:px-6', className)} {...props}>
      {children}
      {/* la capatul derularii sta peste golul de sub text, deci nu se vede */}
      <div aria-hidden className="pointer-events-none sticky bottom-0 h-6 bg-gradient-to-t from-surface to-transparent" />
    </div>
  );
}

/** butoanele, mereu vizibile: pe telefon unul sub altul, cel principal primul; de la 640px pe un rand, la dreapta */
export function SheetFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'flex flex-col gap-2.5 border-t border-border bg-surface px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3.5 sm:flex-row-reverse sm:justify-start sm:px-6 sm:pb-5 sm:pt-4',
        className,
      )}
      {...props}
    />
  );
}
