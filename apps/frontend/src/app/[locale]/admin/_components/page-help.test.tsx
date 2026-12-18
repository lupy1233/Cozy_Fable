import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it } from 'vitest';
import ro from '../../../../messages/ro.json';
import { ADMIN_AREAS } from './admin-areas';
import { AdminPageHelp, resetAdminPageHelp } from './page-help';

// Caseta „Ce poti face aici”: actiunile zonei, deschisa implicit; „Ascunde” tine pe toate
// paginile consolei pana la reincarcare (fara stocare in browser).

const help = ro.Admin.guide.help;
const areas = ro.Admin.guide.areas as unknown as Record<string, { actions: Record<string, string>; note?: string }>;

function renderHelp(area: Parameters<typeof AdminPageHelp>[0]['area']) {
  return render(
    <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
      <AdminPageHelp area={area} />
    </NextIntlClientProvider>,
  );
}

describe('AdminPageHelp', () => {
  beforeEach(() => resetAdminPageHelp());

  it('enumera actiunile zonei si nota ei', () => {
    renderHelp('withdrawals');
    for (const action of Object.values(areas.withdrawals.actions)) {
      expect(screen.getByText(action)).toBeTruthy();
    }
    expect(screen.getByText(areas.withdrawals.note as string)).toBeTruthy();
    expect(screen.getByRole('button', { name: new RegExp(help.title) }).getAttribute('aria-expanded')).toBe('true');
  });

  it('„Ascunde” inchide caseta si alegerea ramane la urmatoarea pagina', () => {
    const first = renderHelp('withdrawals');
    fireEvent.click(screen.getByRole('button', { name: new RegExp(help.title) }));
    expect(screen.queryByText(areas.withdrawals.actions['0'])).toBeNull();
    first.unmount();

    renderHelp('disputes');
    const button = screen.getByRole('button', { name: new RegExp(help.title) });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText(areas.disputes.actions['0'])).toBeNull();

    // „Arata” o deschide la loc
    fireEvent.click(button);
    expect(screen.getByText(areas.disputes.actions['0'])).toBeTruthy();
  });

  it('fiecare zona din meniu are cel putin o actiune descrisa, in ambele limbi', async () => {
    const en = (await import('../../../../messages/en.json')).default;
    const enAreas = en.Admin.guide.areas as unknown as Record<string, { actions: Record<string, string> }>;
    for (const area of ADMIN_AREAS.filter((a) => a.key !== 'dashboard')) {
      expect(Object.keys(areas[area.key].actions).length, area.key).toBeGreaterThan(0);
      expect(Object.keys(enAreas[area.key].actions).length, area.key).toBe(Object.keys(areas[area.key].actions).length);
    }
  });
});
