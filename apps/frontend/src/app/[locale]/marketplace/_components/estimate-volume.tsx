import type { EstimateVolumeSummaryDto } from '@marketplace/shared';
import { useFormatter, useTranslations } from 'next-intl';

// OR-8b: volumul estimat al cererii (corpuri, metri liniari, fronturi), fara lei — firmele nu vad
// nicio suma calculata din preturi. Nimic cand estimarea lipseste sau n-a iesit.
export function hasEstimateVolume(volume: EstimateVolumeSummaryDto | null | undefined): volume is EstimateVolumeSummaryDto {
  return !!volume && volume.status !== 'FAILED' && volume.cabinets > 0;
}

export function useEstimateVolumeText(volume: EstimateVolumeSummaryDto | null | undefined): string | null {
  const t = useTranslations('Marketplace');
  const format = useFormatter();
  if (!hasEstimateVolume(volume)) return null;
  const text = t('volume', {
    cabinets: volume.cabinets,
    metres: format.number(volume.linearM, { maximumFractionDigits: 1 }),
    fronts: volume.fronts,
  });
  return volume.status === 'PARTIAL' ? `${text} (${t('volumePartial')})` : text;
}

export function EstimateVolumeText({ volume }: { volume: EstimateVolumeSummaryDto }) {
  return <>{useEstimateVolumeText(volume)}</>;
}
