import { AI_MESSAGES_BLOCK_REASONS, BILLING_ORDER_TYPES, METERED_PLAN_FEATURE_KEYS } from '@marketplace/shared';
import { describe, expect, it } from 'vitest';
import en from '../../../../../messages/en.json';
import ro from '../../../../../messages/ro.json';

// Textele alese dupa felul platii sau dupa motiv: o valoare noua in shared cere aici textele ei, in ambele limbi.
const texts = (node: unknown): string[] => (typeof node === 'string' ? [node] : Object.values(node as object).flatMap(texts));

describe.each([
  ['ro', ro.Billing],
  ['en', en.Billing],
])('textele platilor (%s)', (_, billing) => {
  it('fiecare fel de plata spune ce urmeaza dupa card, dupa transfer si dupa „Am plătit”', () => {
    expect(Object.keys(billing.orderKind).sort()).toEqual([...BILLING_ORDER_TYPES].sort());
    for (const kind of Object.values(billing.orderKind)) expect(Object.keys(kind).sort()).toEqual(['afterCard', 'afterReport', 'afterTransfer']);
  });

  it('fiecare motiv si fiecare functie AI au textul lor', () => {
    expect(Object.keys(billing.aiMessages.blocked).sort()).toEqual([...AI_MESSAGES_BLOCK_REASONS].sort());
    expect(Object.keys(billing.aiMessages.notAvailable).sort()).toEqual([...AI_MESSAGES_BLOCK_REASONS].sort());
    for (const byFeature of [billing.aiMessages.feature, billing.aiMessages.perUse, billing.aiMessages.history.use]) {
      expect(Object.keys(byFeature).sort()).toEqual([...METERED_PLAN_FEATURE_KEYS].sort());
    }
  });

  it('creditele si mesajele AI sunt lucruri diferite: niciun text nu le amesteca', () => {
    const mixed = texts(billing).filter((text) => /credit/i.test(text) && /mesaj|message/i.test(text));
    expect(mixed).toEqual([]);
  });
});
