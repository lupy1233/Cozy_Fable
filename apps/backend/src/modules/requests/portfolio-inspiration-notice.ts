import type { Prisma } from '@prisma/client';
import { billingManagerIds } from '../billing/billing-recipients';
import type { OutboxService } from '../outbox/outbox.service';

export const PORTFOLIO_INSPIRATION_USED_EVENT = 'inspiration.portfolio_used';

// PL-3 (D-OR-36), cu cuvintele PO: „Intra in marketplace dar firma primeste o notificare pe mail in care zice ca clientul a
// folosit ca inspiratie o poza din portofoliul ei”. La publicare si la editare: pentru fiecare firma ale carei lucrari
// trimise (sursa COMPANY) apar printre pozele cererii, un e-mail catre proprietar si manageri. Cel mult o data pe
// (cerere, firma) — cheia outbox. Fara datele cererii in payload (nici requestId: titlul nu se adauga la livrare):
// firma afla doar ce lucrare a ei a inspirat o cerere.
export function portfolioInspirationKey(requestId: string, companyId: string): string {
  return `${PORTFOLIO_INSPIRATION_USED_EVENT}:${requestId}:${companyId}`;
}

export async function recordPortfolioInspirationUse(
  tx: Prisma.TransactionClient,
  outbox: Pick<OutboxService, 'record'>,
  requestId: string,
  photoIds: string[],
): Promise<void> {
  if (photoIds.length === 0) return;
  const photos = await tx.inspirationPhoto.findMany({
    // doar pozele aprobate si publice (o poza respinsa / din nou la verificare intre timp nu mai anunta firma)
    where: {
      id: { in: [...new Set(photoIds)] },
      source: 'COMPANY',
      reviewStatus: 'APPROVED',
      published: true,
      deletedAt: null,
      company: { deletedAt: null },
    },
    select: { companyId: true, title: true },
    orderBy: { title: 'asc' },
  });
  const byCompany = new Map<string, string[]>();
  for (const p of photos) byCompany.set(p.companyId, [...(byCompany.get(p.companyId) ?? []), p.title]);
  for (const [companyId, photoTitles] of byCompany) {
    const targets = await billingManagerIds(tx, companyId);
    if (targets.length === 0) continue;
    await outbox.record(
      tx,
      portfolioInspirationKey(requestId, companyId),
      PORTFOLIO_INSPIRATION_USED_EVENT,
      { companyId, photoTitles },
      targets,
    );
  }
}
