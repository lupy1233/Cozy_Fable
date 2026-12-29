'use client';

import { useTranslations } from 'next-intl';

/** Browserul a luat contextul grafic si imaginea 3D a disparut: pagina o spune si o poate porni din nou */
export function LostPicture({ onRetry }: { onRetry: () => void }) {
  const t = useTranslations('Scene3d');
  return (
    <div role="alert" className="absolute inset-0 grid place-items-center bg-surface-2 p-6 text-center" data-testid="scene3d-lost">
      <div className="max-w-sm space-y-3">
        <p className="text-sm">{t('lost')}</p>
        <button type="button" onClick={onRetry} className="inline-flex min-h-11 items-center rounded-full border border-border-2 bg-surface px-5 text-ui text-foreground hover:bg-walnut-soft">{t('retry')}</button>
      </div>
    </div>
  );
}
