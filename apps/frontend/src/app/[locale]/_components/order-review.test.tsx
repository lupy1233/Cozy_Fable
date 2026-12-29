import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import en from '../../../messages/en.json';
import ro from '../../../messages/ro.json';
import { SentReview } from './order-review';

// Cine vede o recenzie: de la 3 stele in sus doar clientul si firma (asa spun si Termenii); 1 sau 2 stele deschid o disputa,
// pe care o citeste si administratorul, deci propozitia de langa recenzie il numeste.
function show(rating: number, locale: 'ro' | 'en' = 'ro') {
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === 'ro' ? ro : en} timeZone="Europe/Bucharest">
      <SentReview review={{ rating, comment: null }} />
    </NextIntlClientProvider>,
  );
}

describe('SentReview: cine vede recenzia', () => {
  it.each([1, 2])('%i stele: si echipa Cozy Home', (rating) => {
    const { unmount } = show(rating);
    expect(screen.getByText('Recenzia nu e publică: o vedeți tu, firma și echipa Cozy Home.')).toBeInTheDocument();
    expect(screen.queryByText(ro.Fulfillment.reviewPrivate)).toBeNull();
    unmount();
    show(rating, 'en');
    expect(screen.getByText('Not public: you, the company and the Cozy Home team can see it.')).toBeInTheDocument();
  });

  it.each([3, 4, 5])('%i stele: doar clientul si firma', (rating) => {
    const { container } = show(rating);
    expect(screen.getByText('Recenzia nu e publică: o vedeți tu și firma.')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/administrator/i);
  });
});
