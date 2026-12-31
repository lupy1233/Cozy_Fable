'use client';

import { AI_MESSAGES_BLOCK_REASONS, type AiMessagesBlockReason } from '@marketplace/shared';
import { useTranslations } from 'next-intl';
import { ApiError } from '@/lib/api';

// Refuzul mesajelor AI vine cu motivul lui (409 AI_MESSAGES_NOT_AVAILABLE, details.reason); unul necunoscut cade pe textul general.
function aiMessagesReason(err: ApiError): AiMessagesBlockReason | undefined {
  if (err.code !== 'AI_MESSAGES_NOT_AVAILABLE') return undefined;
  const reason = (err.details as { reason?: unknown } | null | undefined)?.reason;
  return AI_MESSAGES_BLOCK_REASONS.find((known) => known === reason);
}

/** textul unei erori de plata, acelasi in dialog, in lista de plati si in panoul de transfer */
export function useBillingErrorText(): (err: unknown) => string {
  const tb = useTranslations('Billing');
  return (err) => {
    if (!(err instanceof ApiError)) return tb('apiErrors.INTERNAL_ERROR');
    const reason = aiMessagesReason(err);
    if (reason) return tb(`aiMessages.notAvailable.${reason}`);
    return tb.has(`apiErrors.${err.code}`) ? tb(`apiErrors.${err.code}`) : tb('apiErrors.INTERNAL_ERROR');
  };
}
