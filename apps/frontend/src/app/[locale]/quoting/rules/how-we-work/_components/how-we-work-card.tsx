'use client';

import { ArrowRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { MouseEvent } from 'react';
import { Meter } from '@/app/[locale]/_firm/meter';
import { buttonVariants } from '@/components/ui/button';
import { Link } from '@/i18n/routing';
import { cn } from '@/lib/utils';
import { FIRST_QUESTIONS, questionProgress, type FirmRules } from './registry';
import { HOW_WE_WORK_PATH } from './use-place';

/** Intrarea spre „Cum lucreaza firma”, sus in fila „Productie” a regulilor: cat s-a raspuns si drumul spre intrebari */
export function HowWeWorkCard({ firm, canEdit, onLeave }: { firm: FirmRules; canEdit: boolean; onLeave?: (e: MouseEvent) => void }) {
  const t = useTranslations('Quoting.howWeWork');
  const first = questionProgress(firm, FIRST_QUESTIONS), done = first.open === 0;
  const progress = t('card.text', { done: first.answered, total: first.total });
  return (
    <section aria-labelledby="hww-card" className="grid gap-4 rounded-xl border border-border bg-surface p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center" data-testid="how-we-work-card">
      <div className="min-w-0 space-y-2">
        <h2 id="hww-card" className="text-sm font-semibold">{t('title')}</h2>
        <Meter value={first.answered} max={first.total} label={progress} role="progressbar" tone={done ? 'green' : 'action'} />
        <p className="text-ui text-muted-foreground">{progress}</p>
      </div>
      <Link href={HOW_WE_WORK_PATH} onClick={onLeave} className={cn(buttonVariants({ variant: canEdit && !done ? 'walnut' : 'outline' }), 'h-11 lg:h-9')} data-testid="how-we-work-open">
        {t(canEdit && !done ? 'card.open' : 'card.see')} <ArrowRight aria-hidden />
      </Link>
    </section>
  );
}
