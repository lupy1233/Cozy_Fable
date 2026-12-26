'use client';

import { LifeBuoy } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { STUDIO_COPY_KEY } from '@/stores/studio-persistence';
import { useStudioStore } from '@/stores/studio-store';

// Ce s-a scos la repararea ciornei locale. Ramane pe ecran pana cand omul o inchide: e singurul loc unde afla.
export function StudioRecoveryNotice() {
  const t = useTranslations('Studio.recovery');
  const recovery = useStudioStore((s) => s.recovery);
  const dismiss = useStudioStore((s) => s.dismissRecovery);
  if (!recovery) return null;
  const { report } = recovery;
  const lines = (['pieces', 'placements', 'openings', 'scenes', 'sizes', 'names'] as const).filter((key) => report[key] > 0).map((key) => t(key, { count: report[key] }));
  if (report.house) lines.push(t('house'));

  const download = () => {
    const raw = localStorage.getItem(STUDIO_COPY_KEY);
    if (!raw) return;
    const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'studio-original.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div role="alert" className="absolute inset-x-3 top-20 z-30 mx-auto max-w-lg rounded-xl border border-walnut/40 bg-surface p-4 shadow-lg">
      <div className="flex items-start gap-3">
        <LifeBuoy aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-walnut" />
        <div className="min-w-0 text-sm leading-relaxed">
          <p className="font-semibold">{t('title')}</p>
          <p className="mt-1 text-muted-foreground">{t('body')}</p>
          <ul className="mt-1.5 list-disc pl-5">
            {(lines.length ? lines : [t('nothing')]).map((line) => <li key={line}>{line}</li>)}
          </ul>
          <p className="mt-1.5 text-muted-foreground">{t('kept')}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="walnut" className="h-11 sm:h-9" onClick={dismiss}>{t('dismiss')}</Button>
            <Button variant="outline" className="h-11 sm:h-9" onClick={download}>{t('download')}</Button>
          </div>
        </div>
      </div>
    </div>
  );
}
