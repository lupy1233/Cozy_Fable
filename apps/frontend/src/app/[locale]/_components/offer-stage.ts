import type { ChatThreadDto, QuoteDto } from '@marketplace/shared';

/* in ce stadiu e discutia cu o firma, pentru taburi, tabelul ofertelor si panoul firmei */
export type ThreadStage = 'DISCUSSION' | 'OFFER_SENT' | 'ACCEPTED' | 'DECLINED' | 'CLOSED';

export function stageFor(thread: ChatThreadDto, quote: QuoteDto | undefined): ThreadStage {
  // E-admin-platform-3: oferta ramane ACCEPTED ca istoric si dupa anularea proiectului
  if (quote?.status === 'ACCEPTED') return thread.claimStatus === 'CANCELLED_PROJECT' ? 'CLOSED' : 'ACCEPTED';
  // a4: oferta refuzata de client (nu depinde de numele starii locului)
  if (quote?.status === 'DECLINED') return 'DECLINED';
  // claim retras/anulat/ratat → conversatia e istorie, indiferent de oferta
  if (!['ACTIVE', 'OFFER_SENT', 'COMPLETED'].includes(thread.claimStatus)) return 'CLOSED';
  if (thread.readOnly) return 'CLOSED';
  if (quote) return 'OFFER_SENT';
  return 'DISCUSSION';
}
