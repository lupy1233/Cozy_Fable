'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { probeWebGl } from '@/components/production3d/webgl';

/** Browserul a luat contextul grafic si imaginea 3D a disparut: pagina o spune si o poate porni din nou. Dupa mai multe caderi
 *  browserul refuza o vreme orice context nou: mesajul ramane si o spune, altfel in locul lui ar fi o imagine goala.
 *  z-[2]: peste cotele si indemnurile scrise pe imagine, sub barele ei de unelte */
export function LostPicture({ onRetry }: { onRetry: () => void }) {
  const t = useTranslations('Scene3d'), [refused, setRefused] = useState(false);
  const retry = () => (probeWebGl() ? onRetry() : setRefused(true));
  return (
    <div role="alert" className="absolute inset-0 z-[2] grid place-items-center bg-surface-2 p-6 text-center" data-testid="scene3d-lost">
      <div className="max-w-sm space-y-3">
        <p className="text-sm">{t(refused ? 'lostStill' : 'lost')}</p>
        <button type="button" onClick={retry} className="inline-flex min-h-11 items-center rounded-full border border-border-2 bg-surface px-5 text-ui text-foreground hover:bg-walnut-soft">{t('retry')}</button>
      </div>
    </div>
  );
}
