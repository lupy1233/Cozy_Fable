'use client';

import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { cn } from '@/lib/utils';

// Cuvintele clientului catre firme, citate intocmai. Un mesaj lung (pana la 5.000 de caractere) se strange, ca sa nu
// ingroape restul paginii.
const LONG = 420;

export function ClientMessage({ text }: { text: string }) {
  const t = useTranslations('Requests');
  const titleId = useId();
  const bodyId = useId();
  const [all, setAll] = useState(false);
  const long = text.length > LONG;
  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-2">
      <h2 id={titleId} className="heading-section">
        {t('sheet.message')}
      </h2>
      <blockquote
        id={bodyId}
        className={cn('whitespace-pre-line text-pretty break-words border-l-2 border-brass/60 pl-4 font-serif text-lg leading-relaxed text-ink-2', long && !all && 'line-clamp-6')}
      >
        <q>{text}</q>
      </blockquote>
      {long && (
        <button type="button" aria-expanded={all} aria-controls={bodyId} onClick={() => setAll((v) => !v)} className="quiet-link self-start pl-4 text-sm">
          {t(all ? 'sheet.messageLess' : 'sheet.messageMore')}
        </button>
      )}
    </section>
  );
}
