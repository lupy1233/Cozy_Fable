import { render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import ro from '@/messages/ro.json';
import { QuestionTargetStrip, type TargetStrip } from './question-anchor';

const Illu = () => <svg />;
const tiles = (active: string) => {
  const data: TargetStrip = { active, items: ['BASE', 'WALL', 'ISLAND'].map((key) => ({ key, Illu })) };
  const { container } = render(
    <NextIntlClientProvider locale="ro" messages={ro}>
      <QuestionTargetStrip data={data} />
    </NextIntlClientProvider>,
  );
  // felul in care arata un raspuns ales
  return [...container.firstElementChild!.children].map((tile) => tile.classList.contains('bg-walnut-soft'));
};

describe('banda „despre ce piesa e intrebarea”', () => {
  it('intrebarea e despre toate: nicio placa nu arata ca un raspuns deja ales', () => {
    expect(tiles('*')).toEqual([false, false, false]);
  });

  it('intrebarea e despre una: doar ea e scoasa in fata', () => {
    expect(tiles('WALL')).toEqual([false, true, false]);
  });
});
