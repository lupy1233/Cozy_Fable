'use client';

import { production } from '@marketplace/pricing';
import { useLocale, useTranslations } from 'next-intl';
import { useMemo } from 'react';
import type { CabinetViewerProps } from './cabinet-viewer';
import { usePartName } from './part-name';

/* Productie — fara grafica 3D (placa video oprita, browser vechi): mesaj clar si desenul izometric al corpului, cu piesele putin
   departate. Desenul intra ca imagine, nu ca HTML: textele din el raman text. */
export default function ViewerFallback({ model, cabinetId }: Pick<CabinetViewerProps, 'model' | 'cabinetId'>) {
  const t = useTranslations('Production3d'), locale = useLocale() === 'en' ? 'en' : 'ro', partName = usePartName();
  const cabinet = model.cabinets.find((c) => c.id === cabinetId);
  const src = useMemo(() => {
    try {
      const names = new Map(model.parts.map((p) => [p.id, partName(p)]));
      return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(production.cabinetIsometricSvg(model, cabinetId, { widthPx: 760, explode: 0.35, locale, partNames: (id, name) => names.get(id) ?? name }))}`;
    } catch {
      return null;
    }
  }, [model, cabinetId, locale, partName]);
  return (
    <div className="flex h-full min-h-60 flex-col overflow-hidden" data-testid="production3d-no-webgl">
      <div className="shrink-0 border-b border-border px-3 py-2" role="status">
        <p className="text-sm font-medium">{t(cabinet ? 'noWebgl' : 'missing')}</p>
        {cabinet && <p className="text-xs text-muted-foreground">{t('noWebglHint')}</p>}
      </div>
      {cabinet && src && (
        // desenul e o imagine generata local (data:), nu un fisier de optimizat
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={t('drawing', { no: cabinet.no })} className="min-h-0 w-full flex-1 bg-white object-contain p-2" />
      )}
    </div>
  );
}
