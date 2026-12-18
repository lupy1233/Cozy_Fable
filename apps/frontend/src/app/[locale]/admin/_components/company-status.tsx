'use client';

import type { CompanyDto, CompanyRiskFlag } from '@marketplace/shared';
import { useTranslations } from 'next-intl';
import { Badge, type Tone } from '../_ui';

type CompanyStatus = CompanyDto['status'];

// Tonul starii unei firme: portocaliu = asteapta decizia adminului, verde = in regula, rosu = oprita.
const TONE: Record<CompanyStatus, Tone> = {
  PENDING_VERIFICATION: 'orange',
  APPROVED: 'green',
  REJECTED: 'red',
  SUSPENDED: 'red',
};

// Starea firmei, tradusa; codul tehnic sta in tooltip si in data-code.
export function CompanyStatusBadge({ status }: { status: CompanyStatus }) {
  const t = useTranslations('AdminCompanies');
  return (
    <Badge tone={TONE[status] ?? ''} title={status} data-code={status}>
      {t.has(`statusValue.${status}`) ? t(`statusValue.${status}`) : status}
    </Badge>
  );
}

export function RiskFlags({ flags }: { flags: readonly CompanyRiskFlag[] }) {
  const t = useTranslations('AdminCompanies');
  if (flags.length === 0)
    return (
      <span title={t('noRisk')}>
        <span aria-hidden>—</span>
        <span className="sr-only">{t('noRisk')}</span>
      </span>
    );
  return (
    <span className="adm-actions">
      {flags.map((f) => (
        <Badge key={f} tone="red" title={f}>
          {t(`riskFlagValue.${f}`)}
        </Badge>
      ))}
    </span>
  );
}
