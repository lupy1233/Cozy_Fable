import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Field, fieldErrorId } from './field';
import { Input } from './input';

const input = () => screen.getByRole('textbox', { name: 'Oraș' });

describe('Field: eroarea e legata de camp', () => {
  it('fara eroare, campul nu e marcat', () => {
    render(<Field label="Oraș"><Input /></Field>);
    expect(input()).not.toHaveAttribute('aria-invalid');
    expect(input()).not.toHaveAttribute('aria-describedby');
  });

  it('cu eroare, cititorul de ecran aude ca e gresit si de ce', () => {
    render(<Field label="Oraș" error="Completează orașul."><Input /></Field>);
    expect(input()).toBeInvalid();
    expect(input()).toHaveAccessibleDescription('Completează orașul.');
  });

  it('descrierea pe care campul o avea deja ramane, inaintea erorii', () => {
    render(
      <>
        <Field label="Oraș" error="Prea lung."><Input aria-describedby="contor" /></Field>
        <p id="contor">12 din 10</p>
      </>,
    );
    expect(input()).toHaveAccessibleDescription('12 din 10 Prea lung.');
  });

  it('un control legat de apelant ramane al lui: campurile cu unitate isi pun singure descrierea', () => {
    render(<Field label="Oraș" htmlFor="oras" error="Prea lung."><Input id="oras" /></Field>);
    expect(input()).not.toHaveAttribute('aria-invalid');
    expect(input()).not.toHaveAttribute('aria-describedby');
  });

  it('un invelis nu primeste marcajul: controlul din el isi pune legatura cu fieldErrorId', () => {
    render(
      <Field label="Oraș" htmlFor="oras" error="Completează orașul.">
        <div data-testid="invelis">
          <Input id="oras" aria-invalid aria-describedby={fieldErrorId('oras')} />
        </div>
      </Field>,
    );
    expect(screen.getByTestId('invelis')).not.toHaveAttribute('aria-invalid');
    expect(input()).toHaveAccessibleDescription('Completează orașul.');
  });
});
