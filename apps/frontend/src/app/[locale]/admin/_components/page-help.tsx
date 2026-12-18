'use client';

import { Check, ChevronDown, Lightbulb } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useState } from 'react';
import { cn } from '@/lib/utils';
import { areaActions, type AdminAreaKey } from './admin-areas';

// Caseta „Ce poti face aici” (2026-12-10, cerinta PO: actiunile adminului sa fie usor de
// inteles). Sta sub titlul fiecarei pagini din consola si enumera, in cuvinte simple, ce se poate
// face pe pagina aceea — aceleasi texte ca in ghidul de pe tabloul de bord.
// Deschisa implicit; alegerea „Ascunde” tine pentru toate paginile consolei cat timp fila ramane
// deschisa (se uita la reincarcare). Intentionat FARA localStorage: o cheie noua de stocare ar
// trebui trecuta in Politica de cookie-uri (lib/cookie-inventory.ts), iar aceea e document legal.
let closedForSession = false;

/** Doar pentru teste: readuce caseta la starea de la incarcarea paginii. */
export function resetAdminPageHelp(): void {
  closedForSession = false;
}

export function AdminPageHelp({ area, className }: { area: AdminAreaKey; className?: string }) {
  const t = useTranslations('Admin.guide');
  const bodyId = useId();
  const [open, setOpen] = useState(true);
  // alegerea se aplica dupa montare, ca prima randare sa fie aceeasi pe server si in browser
  useEffect(() => {
    if (closedForSession) setOpen(false);
  }, []);

  const actions = areaActions(t, area);
  if (actions.length === 0) return null;
  const note = t.has(`areas.${area}.note`) ? t(`areas.${area}.note`) : null;

  const toggle = () => {
    const next = !open;
    setOpen(next);
    closedForSession = !next;
  };

  return (
    <section aria-label={t('help.title')} className={cn('rounded-xl border border-border bg-surface-2', className)}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={toggle}
        className="flex min-h-11 w-full items-center gap-2.5 rounded-xl px-4 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut"
      >
        <Lightbulb aria-hidden className="size-4 shrink-0 text-walnut" />
        <span className="text-ui font-semibold">{t('help.title')}</span>
        <span className="ml-auto text-meta text-muted-foreground">{open ? t('help.hide') : t('help.show')}</span>
        <ChevronDown aria-hidden className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div id={bodyId} className="border-t border-border px-4 pb-3.5 pt-3">
          <ul className="grid gap-x-8 gap-y-1.5 text-ui lg:grid-cols-2">
            {actions.map((action) => (
              <li key={action} className="flex gap-2">
                <Check aria-hidden className="mt-[3px] size-4 shrink-0 text-sage" />
                <span>{action}</span>
              </li>
            ))}
          </ul>
          {note && (
            <p className="mt-2.5 text-meta text-muted-foreground">
              <span className="font-semibold text-ink-2">{t('help.note')}:</span> {note}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
