'use client';

import type { AttachmentDto } from '@marketplace/shared';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { AttachmentThumb } from '@/components/configurator/attachment-item';
import { Card } from '@/components/ui/card';

export interface DetailRow {
  label: string;
  value: ReactNode;
  /** randul mic de sub valoare */
  note?: ReactNode;
}

// Detaliile cererii: ce a completat clientul la sfarsitul formularului, in ordinea in care le cauta, plus fisierele lui.
export function RequestDetails({ rows, attachments }: { rows: DetailRow[]; attachments: AttachmentDto[] }) {
  const t = useTranslations('Requests');
  return (
    <Card as="section" padding="none" aria-labelledby="request-details-title" className="px-5 pb-2 pt-5 sm:px-6">
      <h2 id="request-details-title" className="heading-section">
        {t('sheet.title')}
      </h2>
      <dl className="mt-2 text-sm">
        {rows.map((row) => (
          <div key={row.label} className="flex min-h-11 items-baseline justify-between gap-4 border-t border-border py-3 first:border-t-0">
            <dt className="shrink-0 basis-[34%] text-muted-foreground">{row.label}</dt>
            <dd className="min-w-0 flex-1 text-right font-medium [overflow-wrap:anywhere]">
              {row.value}
              {row.note && <span className="mt-0.5 block text-ui font-normal text-muted-foreground">{row.note}</span>}
            </dd>
          </div>
        ))}
      </dl>
      {attachments.length > 0 && (
        <section aria-labelledby="request-attachments-title" className="border-t border-border pb-3 pt-4">
          <h3 id="request-attachments-title" className="text-sm font-semibold">
            {t('sectionAttachments')}
          </h3>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {attachments.map((a) => (
              <AttachmentThumb key={a.id} attachment={a} named />
            ))}
          </div>
        </section>
      )}
    </Card>
  );
}
