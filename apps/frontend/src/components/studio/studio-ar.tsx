'use client';

import type { StudioPiece, StudioScene } from '@marketplace/shared';
import { Smartphone } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { ArButton } from '@/components/production3d/ar-button';
import { Button } from '@/components/ui/button';
import { Sheet, SheetBody, SheetContent, SheetFooter, SheetHeader } from '@/components/ui/sheet';
import { useMe } from '@/hooks/use-auth';
import { Link } from '@/i18n/routing';
import { useArSupport } from '@/lib/ar/support';
import { cn } from '@/lib/utils';
import { cornerAction } from './toolbar-style';

/* „Vezi in camera ta” in Studio. Pe un telefon care stie, butonul arata mobila desenata prin camera lui, la marimea reala: toata,
   sau numai piesa aleasa. Pe calculator, unde se deseneaza de obicei si nu exista asa ceva, o fereastra mica spune cum se ajunge
   cu desenul pe telefon. Butoanele primesc chiar obiectele din magazin: fisierul se face din nou doar cand se schimba ceva. */

type Room = Pick<StudioScene, 'placements'>;
type Pieces = Record<string, StudioPiece>;

const twoLines = (label: string, hint: string, hintClass: string) => (
  <span className="flex min-w-0 flex-col items-start text-left leading-tight">
    <span className="text-lead font-semibold">{label}</span>
    <span className={cn('text-xs font-normal', hintClass)}>{hint}</span>
  </span>
);

/** toata camera: singurul buton plin de peste imagine. `data-ar-room` = semnul dupa care cartonasul primei vizite ii face loc */
export function ArRoom({ scene, pieces }: { scene: Room; pieces: Pieces }) {
  return (
    <ArButton
      what={{ studio: { placements: scene.placements, pieces } }}
      render={(button, text) => (
        <button
          {...button}
          data-ar-room=""
          className="pointer-events-auto inline-flex min-h-12 max-w-full shrink-0 items-center gap-3 rounded-full bg-walnut py-1.5 pl-4 pr-6 text-primary-foreground shadow-lg shadow-walnut/30 transition-colors hover:bg-walnut-deep focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut focus-visible:ring-offset-2 aria-busy:opacity-90"
        >
          <Smartphone aria-hidden className="size-5 shrink-0" />
          {twoLines(text.label, text.hint, 'text-primary-foreground/90')}
        </button>
      )}
    />
  );
}

/** piesa aleasa, la capatul panoului ei; pentru una suspendata nu apare (n-are podea pe care sa stea) */
export function ArPiece({ scene, pieces, placementId }: { scene: Room; pieces: Pieces; placementId: string }) {
  return (
    <ArButton
      what={{ studio: { placements: scene.placements, pieces }, only: placementId }}
      render={(button, text) => (
        <Button {...button} variant="outline" className="h-auto min-h-12 w-full justify-start gap-3 px-3.5 py-1.5 [&_svg]:size-5">
          <Smartphone aria-hidden className="text-walnut" />
          {twoLines(text.label, text.hint, 'text-muted-foreground')}
        </Button>
      )}
    />
  );
}

/** pe calculator: cum ajunge desenul pe telefon */
export function ArOnPhone({ onDrafts }: { onDrafts: () => void }) {
  const t = useTranslations('Studio');
  const here = useArSupport();
  const { data: me } = useMe();
  const [open, setOpen] = useState(false);
  if (here) return null;
  const steps = [t(me ? 'ar.save' : 'ar.account'), t('ar.phone'), t('ar.look')];
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className={cornerAction}>
        <Smartphone aria-hidden className="size-4 shrink-0 text-walnut" />
        {t('ar.open')}
      </button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent width="sm">
          <SheetHeader title={t('ar.open')} description={t('ar.lead')} />
          <SheetBody>
            {!me && <p className="mb-4 rounded-lg bg-walnut-soft px-3.5 py-3 text-sm leading-relaxed text-ink-2">{t('ar.local')}</p>}
            <ol className="flex flex-col gap-3">
              {steps.map((step, i) => (
                <li key={step} className="flex items-start gap-3 text-sm leading-relaxed">
                  <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full border border-border-2 text-xs font-semibold tabular-nums text-walnut-deep">{i + 1}</span>
                  <span className="pt-0.5">{step}</span>
                </li>
              ))}
            </ol>
            <p className="mt-4 text-xs leading-relaxed text-muted-foreground">{t('ar.which')}</p>
          </SheetBody>
          <SheetFooter>
            {me
              ? <Button variant="walnut" size="lg" onClick={() => { setOpen(false); onDrafts(); }}>{t('ar.drafts')}</Button>
              : <Button asChild variant="walnut" size="lg"><Link href="/login?redirect=/studio">{t('goToLogin')}</Link></Button>}
            <Button variant="outline" size="lg" onClick={() => setOpen(false)}>{t('close')}</Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </>
  );
}
