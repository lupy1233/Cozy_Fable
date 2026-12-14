import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ro from '../../../../messages/ro.json';
import { BrandedFormSection } from './branded-form-section';

// PL-3: sectiunea „Formularul firmei” — fara plan: blocata; cu plan, dar oprita de admin: doar explicatia;
// pornita: editorul fara campurile adminului (link / pornire)
const s: { plan: boolean; form: unknown } = { plan: false, form: null };
vi.mock('@/hooks/use-billing', () => ({
  useEntitlements: () => ({ data: { features: { BRANDED_REQUEST_FORM: { enabled: s.plan } } } }),
}));
vi.mock('@/hooks/use-branded-form', () => ({
  useCompanyBrandedForm: () => ({ data: s.form, isPending: false }),
  useUpdateCompanyBrandedForm: () => ({ mutate: vi.fn(), isPending: false, error: null }),
  useBrandedFormLogo: () => ({ upload: { mutate: vi.fn(), isPending: false, error: null }, remove: { mutate: vi.fn(), isPending: false, error: null } }),
}));
vi.mock('@/components/billing/available-with-plan', () => ({ AvailableWithPlan: () => <span data-testid="available-with-plan" /> }));

const b = ro.BrandedForm;
const form = {
  slug: 'mobila-proba', enabled: true, planIncludesFeature: true, available: true, primaryColor: '#7a4b2a',
  titleRo: 'Titlu', titleEn: null, welcomeRo: null, welcomeEn: null, logo: { status: 'NONE', url: null }, updatedAt: '2026-12-14T10:00:00Z',
};

function renderSection(canManage = true) {
  return render(
    <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
      <BrandedFormSection canManage={canManage} />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  s.plan = false;
  s.form = null;
});

describe('BrandedFormSection', () => {
  it('fara plan: blocata, cu planul care o include', () => {
    renderSection();
    expect(screen.getByText(b.company.locked, { exact: false })).toBeTruthy();
    expect(screen.getByTestId('available-with-plan')).toBeTruthy();
  });

  it('cu plan, nepornit de admin: explicatia, fara editor', () => {
    s.plan = true;
    s.form = { ...form, enabled: false, available: false };
    renderSection();
    expect(screen.getByText(b.company.notEnabled)).toBeTruthy();
    expect(screen.queryByLabelText(b.editor.titleRo)).toBeNull();
  });

  it('pornit: editorul firmei, cu linkul, fara slug si fara comutator', () => {
    s.plan = true;
    s.form = form;
    renderSection();
    expect((screen.getByLabelText(b.editor.titleRo) as HTMLInputElement).value).toBe('Titlu');
    expect(screen.getByTestId('branded-form-link').textContent).toMatch(/\/f\/mobila-proba$/);
    expect(screen.queryByLabelText(b.editor.slug)).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('fara drept de editare: doar nota', () => {
    s.plan = true;
    s.form = form;
    renderSection(false);
    expect(screen.getByText(b.company.readOnly)).toBeTruthy();
  });
});
