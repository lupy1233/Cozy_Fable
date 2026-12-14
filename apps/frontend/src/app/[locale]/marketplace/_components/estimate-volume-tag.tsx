import type { EstimateVolumeSummaryDto } from '@marketplace/shared';
import { useTranslations } from 'next-intl';
import { useEstimateVolumeText } from './estimate-volume';
import { RequestTag } from './request-tag';

// OR-8b: eticheta „Volum estimat” de pe cardul din „Cereri disponibile” (fara lei)
export function EstimateVolumeTag({ volume }: { volume: EstimateVolumeSummaryDto | null | undefined }) {
  const t = useTranslations('Marketplace');
  const text = useEstimateVolumeText(volume);
  if (!text) return null;
  return <RequestTag title={t('volumeLabel')}>{text}</RequestTag>;
}
