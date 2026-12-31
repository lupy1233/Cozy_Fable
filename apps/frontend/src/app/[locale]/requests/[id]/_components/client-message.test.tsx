import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import en from '@/messages/en.json';
import { ClientMessage } from './client-message';

const show = (text: string) =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <ClientMessage text={text} />
    </NextIntlClientProvider>,
  );

describe('ClientMessage', () => {
  it('a short message is quoted as written, without a button', () => {
    show('A bright kitchen.\nWith a coffee corner.');
    expect(screen.getByText(/A bright kitchen\./).textContent).toBe('A bright kitchen.\nWith a coffee corner.');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('a long message is folded and opens on request; the whole text stays in the page', () => {
    const text = 'word '.repeat(200).trim();
    show(text);
    const quote = screen.getByText(text);
    expect(quote.closest('blockquote')?.className).toContain('line-clamp-6');
    fireEvent.click(screen.getByRole('button', { name: en.Requests.sheet.messageMore }));
    expect(quote.closest('blockquote')?.className).not.toContain('line-clamp-6');
    expect(screen.getByRole('button', { name: en.Requests.sheet.messageLess }).getAttribute('aria-expanded')).toBe('true');
  });
});
