import type { Prisma } from '@prisma/client';
import { billingManagerIds } from '../billing/billing-recipients';
import type { OutboxService } from '../outbox/outbox.service';

export const DIRECT_REQUEST_RECEIVED_EVENT = 'request.direct_received';

// PL-3 (D-OR-36): o cerere trimisa prin formularul cu brandul firmei ajunge doar la ea. Proprietarul si managerii afla pe
// e-mail, o singura data pe cerere (cheia outbox). Fara datele cererii in payload (nici requestId: titlul nu se adauga la
// livrare), ca masca PL-2: firma vede cererea in marketplace, dupa regulile de acolo.
export async function recordDirectRequestReceived(
  tx: Prisma.TransactionClient,
  outbox: Pick<OutboxService, 'record'>,
  requestId: string,
  companyId: string,
): Promise<void> {
  const targets = await billingManagerIds(tx, companyId);
  if (targets.length === 0) return;
  await outbox.record(tx, `${DIRECT_REQUEST_RECEIVED_EVENT}:${requestId}`, DIRECT_REQUEST_RECEIVED_EVENT, { companyId }, targets);
}
