'use client';

import { useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { Info } from 'lucide-react';
import { detectContactInfo } from '@marketplace/shared';

// E-admin-platform-45: nota non-blocanta cand clientul scrie un telefon, email, link
// sau cont social intr-un text liber. Acelasi detector ca serverul; mentiunile simple
// de aplicatii ("prefer WhatsApp") nu declanseaza nota.
export function ContactInTextHint({ value }: { value: string | null | undefined }) {
  const t = useTranslations('Configurator');
  const hasContact = useMemo(
    () => (value ? detectContactInfo(value).some((m) => m.kind !== 'MESSENGER') : false),
    [value],
  );
  if (!hasContact) return null;
  return (
    <p className="mt-2 flex items-start gap-2.5 rounded-lg bg-amber-soft px-4 py-3 text-ui text-ink-2" role="status" data-contact-hint>
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-brass-ink" aria-hidden />
      <span>{t('contactInText.hint')}</span>
    </p>
  );
}
