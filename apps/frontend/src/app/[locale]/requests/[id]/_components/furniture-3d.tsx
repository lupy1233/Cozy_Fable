'use client';

import type { QuoteDto } from '@marketplace/shared';
import { useTranslations } from 'next-intl';
import { Scene3dDialog } from '@/components/quoting3d';
import { useQuoteScene3d } from '@/hooks/use-quotes';
import { displayedVersion } from '@/lib/quote-version';

// Mobila din oferta acceptata, in 3D. Se monteaza abia la deschidere: scena si three.js nu costa nimic pana atunci.
export function Furniture3d({ quote, onClose }: { quote: QuoteDto; onClose: () => void }) {
  const t = useTranslations('Fulfillment.clientSummary');
  const version = displayedVersion(quote);
  const scene = useQuoteScene3d(quote.id, version?.id ?? '', !!version);
  if (!version) return null;
  return (
    <Scene3dDialog
      mode="client"
      title={t('title3d')}
      view={scene.data ?? null}
      loading={scene.isPending}
      error={scene.isError}
      onRetry={() => void scene.refetch()}
      onClose={onClose}
    />
  );
}
