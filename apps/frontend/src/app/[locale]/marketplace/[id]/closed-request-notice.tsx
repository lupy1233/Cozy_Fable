'use client';

import { MARKETPLACE_CLOSED_REASONS, type RequestNoLongerClaimableDetails } from '@marketplace/shared';
import { Lock } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { BackLink } from '../../_firm/back-link';
import { BtnLink, Tile } from '../../admin/_ui';

// details din eroarea REQUEST_NO_LONGER_CLAIMABLE, citite defensiv (motiv necunoscut → CLOSED)
export function closedDetails(raw: unknown): RequestNoLongerClaimableDetails {
  const d = (raw ?? {}) as Partial<RequestNoLongerClaimableDetails>;
  const reason = (MARKETPLACE_CLOSED_REASONS as readonly string[]).includes(d.reason ?? '')
    ? (d.reason as RequestNoLongerClaimableDetails['reason'])
    : 'CLOSED';
  return { reason, myClaimSlotId: typeof d.myClaimSlotId === 'string' ? d.myClaimSlotId : null };
}

// a1: cererea nu mai poate fi preluata — motivul + drumul inapoi (si fisa, daca firma a preluat-o)
export function ClosedRequestNotice({ details }: { details: RequestNoLongerClaimableDetails }) {
  const t = useTranslations('Marketplace');
  return (
    <div role="status" className="adm-card adm-empty adm-blocked">
      <Tile icon={Lock} tone="orange" />
      <h2>{t('closedRequest.title')}</h2>
      <p>{t(`closedRequest.reason.${details.reason}`)}</p>
      {details.myClaimSlotId && (
        <BtnLink variant="primary" href={`/marketplace/claims/${details.myClaimSlotId}`}>
          {t('closedRequest.openWorksheet')}
        </BtnLink>
      )}
      <BackLink href="/marketplace">{t('back')}</BackLink>
    </div>
  );
}
