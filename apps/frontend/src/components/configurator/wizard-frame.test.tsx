import type { RequestDto } from '@marketplace/shared';
import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import { BudgetSlider } from './budget-slider';
import { DirectCompanyProvider, DraftStatus, EditNotice, WizardSkeleton } from './wizard-frame';

const c = en.Configurator;
const wrap = (node: ReactNode) => render(<NextIntlClientProvider locale="en" messages={en} timeZone="Europe/Bucharest">{node}</NextIntlClientProvider>);
const request = (over: Partial<RequestDto>) => ({ status: 'IN_MARKETPLACE', preClaimEditsUsed: 0, postClaimEditsUsed: 0, repostUsed: false, ...over }) as RequestDto;

describe('DraftStatus', () => {
  it('before the first answer "saved" says nothing; a failed save always shows, with its retry', () => {
    const quiet = wrap(<DraftStatus saving={false} failed={false} savedAt={0} onlyProblems />);
    expect(quiet.container).toBeEmptyDOMElement();
    quiet.unmount();
    const retry = vi.fn();
    wrap(<DraftStatus saving={false} failed savedAt={0} onRetry={retry} onlyProblems />);
    expect(screen.getByText(c.draft.localOnly)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: c.draft.retry }));
    expect(retry).toHaveBeenCalledTimes(1);
  });
  it('from the rooms on, the saved draft is said', () => {
    wrap(<DraftStatus saving={false} failed={false} savedAt={0} />);
    expect(screen.getByText(c.draft.saved)).toBeVisible();
  });
});

describe('EditNotice', () => {
  it('folded: the line that matters, the rest one tap away', () => {
    const { container } = wrap(<EditNotice request={request({ preClaimEditsUsed: 1 })} folded />);
    expect(container.querySelector('summary')).toHaveTextContent(c.edit.counter.replace('{current}', '2').replace('{max}', '3'));
    expect(container.querySelector('details')).not.toHaveAttribute('open');
    expect(screen.getByText(c.edit.saveHint)).toBeInTheDocument();
  });
  it('no edits left: does not say that saving uses one', () => {
    wrap(<EditNotice request={request({ preClaimEditsUsed: 3 })} folded />);
    expect(screen.getByText(c.edit.noneLeft)).toBeVisible();
    expect(screen.queryByText(c.edit.saveHint)).not.toBeInTheDocument();
  });
  it('a request that can no longer be edited has no counter', () => {
    const { container } = wrap(<EditNotice request={request({ status: 'OFFERS_RECEIVED' })} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('WizardSkeleton', () => {
  it('says what is loading to screen readers', () => {
    wrap(<WizardSkeleton label={c.loading} />);
    expect(screen.getByRole('status')).toHaveTextContent(c.loading);
  });
});

// PL-3: la o cerere trimisa unei singure firme, bugetul il vede doar ea
describe('budget of a request for one company', () => {
  const slider = <BudgetSlider valueRon={5000} undisclosed={false} estimate={{ minRon: 18000, maxRon: 27000 }} onChooseRon={() => {}} onUndisclosed={() => {}} />;
  it('names the company instead of "companies"', () => {
    wrap(<DirectCompanyProvider value="Test Company">{slider}</DirectCompanyProvider>);
    expect(screen.getByText(c.direct.texts.budgetHint.replace('{company}', 'Test Company'))).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent(c.direct.texts.budgetBelow);
    expect(screen.queryByText(en.Requests.budgetNoEstimateHint)).not.toBeInTheDocument();
  });
  it('any other request keeps the usual words', () => {
    wrap(slider);
    expect(screen.getByText(en.Requests.budgetNoEstimateHint)).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent(en.Requests.budgetBelowEstimateNote);
  });
});
