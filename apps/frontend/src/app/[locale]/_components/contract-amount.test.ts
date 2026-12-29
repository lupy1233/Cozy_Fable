import type { QuoteVersionDto } from '@marketplace/shared';
import { describe, expect, it } from 'vitest';
import { contractAmount } from './contract-amount';

// Aceeasi suma in fereastra de acceptare si in „Acordul vostru”: ce plateste clientul, cu TVA cand firma il adauga.

const v = (over: Partial<QuoteVersionDto>): QuoteVersionDto =>
  ({
    price: 10000, priceRon: 10000, priceEur: 2000, designFee: null, total: 10000, totalRon: 10000, totalEur: 2000,
    currency: 'RON', vatMode: 'VAT_INCLUDED', totalWithVat: 10000, ...over,
  }) as QuoteVersionDto;

describe('contractAmount', () => {
  it('TVA inclus, firma neplatitoare sau oferta veche fara rubrica: totalul ofertei', () => {
    expect(contractAmount(v({}))).toEqual({ value: 10000, alt: 2000, withVat: false });
    expect(contractAmount(v({ vatMode: 'NOT_VAT_PAYER' }))).toEqual({ value: 10000, alt: 2000, withVat: false });
    expect(contractAmount(v({ vatMode: null, totalWithVat: null }))).toEqual({ value: 10000, alt: 2000, withVat: false });
  });

  it('TVA adaugat peste pret: suma serverului, cu echivalentul la acelasi curs ca totalul', () => {
    expect(contractAmount(v({ vatMode: 'VAT_EXCLUDED', totalWithVat: 12100 }))).toEqual({ value: 12100, alt: 2420, withVat: true });
  });

  it('proiectarea cu plata intra in suma; in euro echivalentul e in lei', () => {
    const paid = v({ currency: 'EUR', price: 2000, designFee: 100, total: 2100, totalRon: 10500, totalEur: 2100, totalWithVat: 2100 });
    expect(contractAmount(paid)).toEqual({ value: 2100, alt: 10500, withVat: false });
  });

  it('serverul nu a trimis suma cu TVA: nu o inventam', () => {
    expect(contractAmount(v({ vatMode: 'VAT_EXCLUDED', totalWithVat: null }))).toEqual({ value: 10000, alt: 2000, withVat: false });
  });
});
