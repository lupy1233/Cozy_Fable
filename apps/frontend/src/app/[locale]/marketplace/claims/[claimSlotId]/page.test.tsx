import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import ro from '../../../../../messages/ro.json';
import CompanyClaimPage from './page';

// Fisa preluarii: conversatia inchisa se vede din prima, nu abia dupa ce firma incearca sa scrie. Panourile au testele lor.
const state = vi.hoisted(() => ({ readOnly: false }));
vi.mock('next/navigation', () => ({ useParams: () => ({ claimSlotId: 's1' }) }));
vi.mock('@/lib/require-auth', () => ({ useRequireAuth: () => ({ status: 'ok' }), RoleOnlyScreen: () => null }));
vi.mock('@/hooks/use-socket', () => ({ useRealtimeSync: () => {} }));
vi.mock('@/hooks/use-company', () => ({ useMyCompany: () => ({ data: { myRole: 'OWNER', members: [] } }) }));
vi.mock('@/hooks/use-marketplace', () => ({ useAssignClaim: () => ({ mutate: vi.fn(), isPending: false, error: null }), useSubscription: () => ({ data: undefined }) }));
vi.mock('@/hooks/use-chat', () => ({
  useThreads: () => ({ data: [{ id: 't-other', claimSlotId: 's2', readOnly: !state.readOnly, unreadCount: 0 }, { id: 't1', claimSlotId: 's1', readOnly: state.readOnly, unreadCount: 2 }] }),
  useMessages: () => ({ data: [], isPending: false, isError: false }),
}));
vi.mock('@/hooks/use-quotes', () => ({
  useClaimContext: () => ({
    data: {
      claimSlotId: 's1', claimStatus: 'OFFER_SENT', requestId: 'r1', requestStatus: 'OFFERS_RECEIVED', requestTitle: 'Bucătărie', threadId: 't1', visibility: 'FULL', clientHiddenReason: null,
      clientVisibleFrom: null, client: null, quote: null, projectCase: null, rooms: [], includesPaidDesign: false, slaDeadlineAt: null, slaPaused: false,
      assignment: { claimedBy: null, assignedTo: { userId: 'u1', name: 'Ana' }, assignDeadlineAt: null },
      firmActions: { claimCostCredits: 1, slaBreachAt: null, quoteWithdrawWindowEndsAt: null, validityExtensionDays: 7 },
      detail: { rooms: [], attachments: [], studioScenes: [], inspirationPhotos: [], description: '', city: 'Iași', county: 'Iași', addressText: '', addressDetails: '', budgetRange: null, budgetEstimateRon: null, budgetDeclared: false, deadlineBucket: null, hasOwnProject: false },
    },
    isPending: false, isError: false, error: null, refetch: vi.fn(),
  }),
}));
vi.mock('../../../_components/chat-panel', () => ({ ChatPanel: ({ threadId, readOnly }: { threadId: string; readOnly?: boolean }) => (readOnly ? <p>{threadId} doar de citit</p> : <input aria-label={`mesaj ${threadId}`} />) }));
vi.mock('../../../_components/offer-builder', () => ({ OfferBuilder: () => null }));
vi.mock('../../../_components/claim-lifecycle-panel', () => ({ ClaimLifecyclePanel: () => null }));
vi.mock('../../_components/subscription-status-notice', () => ({ SubscriptionStatusNotice: () => null }));
vi.mock('./request-changes-notice', () => ({ RequestChangesNotice: () => null }));
vi.mock('./client-data-reveal-button', () => ({ ClientDataRevealButton: () => null }));
vi.mock('@/components/quoting/import-from-request', () => ({ ImportFromRequestButton: () => null }));
vi.mock('@/components/quoting/claim-estimate', () => ({ ClaimEstimateCard: () => null }));
vi.mock('@/components/studio/scene-button', () => ({ StudioScenesButton: () => null }));
vi.mock('@/components/configurator/request-inspiration-by-room', () => ({ RequestInspirationByRoom: () => null }));
vi.mock('@/components/configurator/request-general-files', () => ({ RequestGeneralFiles: () => null }));
vi.mock('@/i18n/routing', () => ({
  Link: ({ children, href }: { children: ReactNode; href: string }) => <a href={String(href)}>{children}</a>,
  usePathname: () => '/marketplace/claims/s1',
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

describe('fisa preluarii: conversatia', () => {
  it.each([true, false])('inchisa = %s: starea ei ajunge la panoul conversatiei', (readOnly) => {
    state.readOnly = readOnly;
    render(<NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest"><CompanyClaimPage /></NextIntlClientProvider>);
    expect(screen.queryByText('t1 doar de citit') !== null).toBe(readOnly);
    expect(screen.queryByRole('textbox', { name: 'mesaj t1', hidden: true }) !== null).toBe(!readOnly);
  });
});
