import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { CONTACT_MASK_TOKEN, type ClaimQuoteContextDto } from '@marketplace/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ro from '../../../messages/ro.json';
import { ClaimLifecyclePanel } from './claim-lifecycle-panel';

// Tabul firmei cu intrebarile catre client; dialogul de retragere are testele lui (claim-lifecycle-penalty).
const state = vi.hoisted(() => ({ asked: [] as unknown[], askError: null as unknown }));
vi.mock('@/hooks/use-auth', () => ({ useMe: () => ({ data: undefined, isPending: true }) }));
vi.mock('@/hooks/use-company', () => ({ useMyCompany: () => ({ data: undefined, isPending: true }) }));
vi.mock('@/hooks/use-legal', () => ({ useFirmRules: () => ({ data: undefined }), isFirmRules: () => false }));
vi.mock('@/hooks/use-claims-lifecycle', () => ({
  useClaimClarifications: () => ({ data: state.asked, isSuccess: true }),
  useClaimWithdrawPreview: () => ({ data: undefined }),
  useClaimWithdrawals: () => ({ data: [] }),
  useRequestClarification: () => ({ mutate: vi.fn(), isPending: false, error: state.askError }),
  useWithdrawClaim: () => ({ mutate: vi.fn(), reset: vi.fn(), isPending: false, error: null }),
}));

const ctx = { claimSlotId: 's1', claimStatus: 'ACTIVE', requestStatus: 'CLAIMED_PARTIAL', claimedAt: '2026-12-27T10:00:00.000Z', slaDeadlineAt: null, slaPaused: false, assignment: {}, quote: null } as unknown as ClaimQuoteContextDto;
const show = () => render(<NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest"><ClaimLifecyclePanel ctx={ctx} /></NextIntlClientProvider>);

describe('ClaimLifecyclePanel — intrebarile catre client', () => {
  beforeEach(() => { state.asked = []; state.askError = null; });

  it('contactele ascunse din raspunsul clientului se citesc ca eticheta, nu ca semn brut', () => {
    state.asked = [
      { id: 'c1', questionText: 'Ce înălțime are tavanul?', status: 'ANSWERED', answerText: `2,60 m. Sunați-mă la ${CONTACT_MASK_TOKEN}.` },
      { id: 'c2', questionText: 'Mutați priza?', status: 'PENDING', answerText: null },
    ];
    const { container } = show();
    expect(container).not.toHaveTextContent(CONTACT_MASK_TOKEN);
    const [answered, waiting] = screen.getAllByRole('listitem');
    expect(answered).toHaveTextContent(`${ro.Lifecycle.answered}: 2,60 m. Sunați-mă la ${ro.ContactMask.hidden}.`);
    expect(waiting).toHaveTextContent(ro.Lifecycle.awaitingClient);
  });

  it('intrebarea n-a plecat (fara retea): firma afla', () => {
    state.askError = new TypeError('Failed to fetch');
    show();
    expect(screen.getByText(ro.Lifecycle.apiErrors.INTERNAL_ERROR)).toBeInTheDocument();
  });
});
