'use client';

import type { RequestStatus } from '@marketplace/shared';
import { Minus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { StatusPill, type StatusTone } from '@/components/ui/status-pill';

// Starea unei cereri vazuta de client: pastila. Propozitia si butonul de langa ea se scriu din date:
//   acasa si in lista: request-standing.tsx; pagina cererii: requests/[id]/_components/request-situation.ts.
// Drumul cererii in cinci pasi: request-journey.tsx.

// Culoarea spune cine are mutarea (docs/design-tokens.md, StatusPill): turn = clientul, waiting = se asteapta altcineva,
// good = merge bine, problem = disputa, done = incheiat. Adminul pastreaza STATUS_TONE din ui/badge.
export const CLIENT_TONE: Record<RequestStatus, StatusTone> = {
  DRAFT: 'turn',
  IN_MARKETPLACE: 'waiting',
  CLAIMED_PARTIAL: 'waiting',
  CLAIMED_FULL: 'waiting',
  OFFERS_RECEIVED: 'turn',
  // statusul singur nu spune cine raspunde acum: se vede din oferte (requests/[id]/_components/request-situation.ts)
  NEGOTIATION: 'waiting',
  ACCEPTED: 'good',
  IN_EXECUTION: 'good',
  DELIVERED_BY_COMPANY: 'turn',
  COMPLETED: 'done',
  DISPUTED: 'problem',
  EXPIRED: 'waiting',
  CANCELLED: 'done',
};

// Pastila starii pe paginile clientului (Requests.clientStatus.*). `tone` si `label` cand pagina stie mai mult decat
// statusul, ex. „E rândul tău” pe un card din lista.
export function RequestStatusBadge({
  status,
  label,
  tone,
  onPage,
  className,
}: {
  status: RequestStatus;
  /** inlocuieste eticheta implicita */
  label?: string;
  tone?: StatusTone;
  /** pe ivoriul paginii, nu pe un card */
  onPage?: boolean;
  className?: string;
}) {
  const t = useTranslations('Requests.clientStatus');
  return (
    <StatusPill
      tone={tone ?? CLIENT_TONE[status] ?? 'waiting'}
      icon={status === 'CANCELLED' ? <Minus aria-hidden strokeWidth={2.5} /> : undefined}
      onPage={onPage}
      className={className}
    >
      {label ?? t(status)}
    </StatusPill>
  );
}
