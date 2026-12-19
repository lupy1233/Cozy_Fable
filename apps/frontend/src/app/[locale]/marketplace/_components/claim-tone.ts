import type { ClaimSlotStatus } from '@marketplace/shared';
import type { Tone } from '../../admin/_ui';

// Culoarea starii (regula consolei): portocaliu = randul firmei, albastru = asteapta clientul,
// verde = finalizata, rosu = termen ratat; restul (anulari, retrageri) raman gri.
const CLAIM_TONE: Partial<Record<ClaimSlotStatus, Tone>> = {
  ACTIVE: 'orange',
  OFFER_SENT: 'blue',
  COMPLETED: 'green',
  SLA_EXPIRED: 'red',
};

export const claimTone = (status: string): Tone => CLAIM_TONE[status as ClaimSlotStatus] ?? '';
