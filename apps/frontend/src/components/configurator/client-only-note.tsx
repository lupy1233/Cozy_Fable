'use client';

import { Info, LogOut } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useSignOut } from '@/app/[locale]/_components/sign-out';
import { cn } from '@/lib/utils';

// f2: doar un cont de client publica cereri (serverul refuza cu REQUEST_PUBLISH_CLIENT_ONLY).
// Firma sau adminul vede nota in locul butonului, cu iesirea din cont la indemana.
export function isNonClientRole(role: string | null | undefined): boolean {
  return Boolean(role) && role !== 'CLIENT';
}

export function ClientOnlyNote({ className }: { className?: string }) {
  const t = useTranslations('Configurator');
  // iesirea din cont sterge ciorna din browser: aceeasi intrebare ca in meniul contului
  const { signOut, pending, dialog } = useSignOut('/login?redirect=/requests/new');
  return (
    <div
      data-client-only-note
      className={cn('flex items-start gap-2.5 rounded-lg bg-amber-soft px-4 pb-1 pt-3 text-sm text-ink-2', className)}
    >
      <Info aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-brass-ink" />
      <div className="flex min-w-0 flex-col">
        <p className="font-medium">{t('clientOnly.note')}</p>
        <button
          type="button"
          disabled={pending}
          onClick={signOut}
          className="inline-flex min-h-11 items-center gap-1.5 self-start font-semibold text-walnut-deep underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut disabled:opacity-50"
        >
          <LogOut aria-hidden className="h-4 w-4" />
          {t('clientOnly.logout')}
        </button>
      </div>
      {dialog}
    </div>
  );
}
