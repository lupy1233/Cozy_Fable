import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { expect, it, vi } from 'vitest';
import { Field } from '@/components/ui/field';
import ro from '@/messages/ro.json';
import { PhoneInput } from './phone-input';

it('greseala numarului se leaga de numar, nu de prefixul tarii', () => {
  render(
    <NextIntlClientProvider locale="ro" messages={ro}>
      <Field label="Telefon" error="Introdu un număr valid."><PhoneInput value="+4072" onChange={vi.fn()} /></Field>
    </NextIntlClientProvider>,
  );
  expect(screen.getByRole('textbox')).toBeInvalid();
  expect(screen.getByRole('textbox')).toHaveAccessibleDescription('Introdu un număr valid.');
  expect(screen.getByRole('combobox')).not.toHaveAttribute('aria-invalid');
});
