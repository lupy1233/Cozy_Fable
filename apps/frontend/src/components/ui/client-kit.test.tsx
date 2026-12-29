import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import ro from '../../messages/ro.json';
import { Button } from './button';
import { EmptyState } from './empty-state';
import { FilterChips } from './filter-chips';
import { Input } from './input';
import { Sheet, SheetBody, SheetContent, SheetFooter, SheetHeader } from './sheet';
import { StatusPill } from './status-pill';
import { StepRail, type RailStep } from './step-rail';

describe('StatusPill', () => {
  it('spune starea in cuvinte; punctul si bifa sunt doar desen', () => {
    const { container, rerender } = render(<StatusPill tone="problem">Dispută deschisă</StatusPill>);
    expect(container).toHaveTextContent(/^Dispută deschisă$/);
    expect(container.querySelectorAll('[aria-hidden]')).toHaveLength(1);
    // cuvintele raman in cerneala, nu in culoarea starii
    expect(container.firstElementChild!.className).toContain('text-ink-2');
    rerender(<StatusPill tone="done">Încheiată</StatusPill>);
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });
});

describe('StepRail', () => {
  const steps: RailStep[] = [
    { key: 'a', label: 'Camere', state: 'done' },
    { key: 'b', label: 'Livrare', state: 'now' },
    { key: 'c', label: 'Trimitere', state: 'next' },
  ];

  it('e o lista numita, cu pasul curent marcat, si nu un progressbar', () => {
    render(<StepRail label="Pașii cererii" steps={steps} position="Faza 2 din 3" />);
    const list = screen.getByRole('list', { name: 'Pașii cererii' });
    const items = within(list).getAllByRole('listitem');
    expect(items.map((i) => i.getAttribute('aria-current'))).toEqual([null, 'step', null]);
    expect(items[1]).toHaveTextContent('Livrare');
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.getByText('Faza 2 din 3')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('doar pasii facuti se pot apasa', async () => {
    const onSelect = vi.fn();
    render(<StepRail label="Pașii cererii" steps={steps} onSelect={onSelect} selectLabel={(l) => `Înapoi la ${l}`} />);
    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Înapoi la Camere' }));
    expect(onSelect).toHaveBeenCalledWith(0);
  });
});

describe('Sheet', () => {
  function Example({ description }: { description?: string }) {
    const [open, setOpen] = useState(false);
    return (
      <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
        <button type="button" onClick={() => setOpen(true)}>
          Acceptă
        </button>
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetContent>
            <SheetHeader title="Accepți oferta?" description={description} />
            <SheetBody>Detalii</SheetBody>
            <SheetFooter>
              <Button>Accept</Button>
            </SheetFooter>
          </SheetContent>
        </Sheet>
      </NextIntlClientProvider>
    );
  }

  it('are nume, descriere si buton de inchis; focusul se intoarce unde era', async () => {
    render(<Example description="Celelalte oferte se închid." />);
    const opener = screen.getByRole('button', { name: 'Acceptă' });
    await userEvent.click(opener);
    const dialog = screen.getByRole('dialog', { name: 'Accepți oferta?' });
    expect(dialog).toHaveAccessibleDescription('Celelalte oferte se închid.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Închide' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await vi.waitFor(() => expect(opener).toHaveFocus());
  });

  it('fara descriere nu arata spre un text care nu exista', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(<Example />);
    await userEvent.click(screen.getByRole('button', { name: 'Acceptă' }));
    expect(screen.getByRole('dialog')).not.toHaveAttribute('aria-describedby');
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('completarile pieselor de baza', () => {
  it('EmptyState cu poza nu mai arata si iconita', () => {
    const Icon = (() => <svg data-testid="icon" />) as never;
    const { rerender } = render(<EmptyState variant="card" icon={Icon} title="Nicio cerere" />);
    expect(screen.getByTestId('icon')).toBeInTheDocument();
    rerender(<EmptyState variant="card" icon={Icon} picture={<span data-testid="poza" />} title="Nicio cerere" />);
    expect(screen.queryByTestId('icon')).toBeNull();
    expect(screen.getByTestId('poza')).toBeInTheDocument();
  });

  it('FilterChips scroll: acelasi grup, doar asezat pe un rand pe telefon', () => {
    const options = [{ value: 'a', label: 'Toate', count: 0, dimmed: true }];
    render(<FilterChips label="Stări" scroll value={null} onChange={() => {}} options={options} />);
    expect(screen.getByRole('group', { name: 'Stări' }).className).toContain('max-sm:overflow-x-auto');
    // o pastila cu zero rezultate se citeste, nu e stearsa cu opacitate
    expect(screen.getByRole('button', { name: /Toate/ }).className).not.toMatch(/(^|\s)opacity-/);
  });

  it('inaltimea data de pagina castiga in fata celei din marimea butonului', () => {
    render(
      <>
        <Button size="lg" className="h-12">
          Trimite
        </Button>
        <Button size="icon" className="h-10 w-10" aria-label="Meniu" />
        <Input aria-label="Oraș" className="h-12 sm:h-11" />
      </>,
    );
    expect(screen.getByRole('button', { name: 'Trimite' }).className).not.toContain('--control-lg');
    expect(screen.getByRole('button', { name: 'Meniu' }).className).not.toContain('--control-icon');
    const input = screen.getByRole('textbox', { name: 'Oraș' }).className.split(' ');
    expect(input).toContain('h-12');
    expect(input).not.toContain('h-10');
    expect(input).toContain('field-text');
  });
});
