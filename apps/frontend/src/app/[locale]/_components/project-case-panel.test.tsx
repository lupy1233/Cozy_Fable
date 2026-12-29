import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { CONTACT_MASK_TOKEN, type ProjectCaseDto } from '@marketplace/shared';
import { describe, expect, it, vi } from 'vitest';
import ro from '../../../messages/ro.json';
import { ProjectCasePanel } from './project-case-panel';

const idle = vi.hoisted(() => ({ mutate: vi.fn(), isPending: false, isError: false, error: null }));
vi.mock('@/hooks/use-fulfillment', () => ({ useOpenProjectCase: () => idle, useRespondProjectCase: () => idle }));

describe('ProjectCasePanel', () => {
  it('nota clientului: contactul ascuns de server se citeste ca eticheta, nu ca semn', () => {
    const projectCase = {
      id: 'k', requestId: 'r1', claimSlotId: 's1', openedBy: 'CLIENT', reason: 'FIRM_UNRESPONSIVE', note: `Sunați la ${CONTACT_MASK_TOKEN}`, status: 'OPEN',
      response: null, responseNote: null, respondedAt: null, creditOutcome: null, resolvedAt: null, createdAt: '2026-12-20T10:00:00.000Z',
    } satisfies ProjectCaseDto;
    const { container } = render(
      <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
        <ProjectCasePanel requestId="r1" projectCase={projectCase} canAct={false} />
      </NextIntlClientProvider>,
    );
    expect(container).not.toHaveTextContent(CONTACT_MASK_TOKEN);
    expect(container).toHaveTextContent(`“Sunați la ${ro.ContactMask.hidden}”`);
    expect(screen.getByRole('heading')).toBeVisible();
  });
});
