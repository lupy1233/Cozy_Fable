import { render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ro from '../../../../messages/ro.json';
import { ProductionRules } from './production-rules';
import { SECTIONS } from './production-rules-model';

vi.mock('@/i18n/routing', () => ({ Link: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a> }));

// docs/23: „Verificări” trimite chiar la grupa in care se rezolva o hotarare (/quoting/rules?tab=production&group=sliding).
const show = (visible = true) => {
  const page = (on: boolean) => (
    <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
      <ProductionRules value={{}} disabled={false} onChange={vi.fn()} visible={on} />
    </NextIntlClientProvider>
  );
  const r = render(page(visible));
  return { reveal: () => r.rerender(page(true)) };
};
const head = (key: string) => within(screen.getByTestId(`production-group-${key}`)).getAllByRole('button')[0];
const opened = () => SECTIONS.map((s) => s.key).filter((key) => head(key).getAttribute('aria-expanded') === 'true');
const at = (search: string) => window.history.replaceState(null, '', `/ro/quoting/rules${search}`);

afterEach(() => at(''));

describe('grupa din adresa', () => {
  it.each(SECTIONS.map((s) => s.key))('%s: e singura deschisa si are focusul', (key) => {
    at(`?tab=production&group=${key}`);
    show();
    expect(opened()).toEqual([key]);
    expect(head(key)).toHaveFocus();
  });

  it('fara grupa sau cu una necunoscuta: pagina ramane ca inainte si nu ia focusul', () => {
    at('?tab=production');
    show();
    const usual = opened();
    document.body.replaceChildren();
    at('?tab=production&group=altceva');
    show();
    expect(opened()).toEqual(usual);
    expect(document.body).toHaveFocus();
  });

  it('fila inca ascunsa: focusul vine abia cand se vede', () => {
    at('?tab=production&group=runners');
    const { reveal } = show(false);
    expect(head('runners')).not.toHaveFocus();
    reveal();
    expect(head('runners')).toHaveFocus();
  });
});
