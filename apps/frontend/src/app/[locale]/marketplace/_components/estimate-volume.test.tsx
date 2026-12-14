import { render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import ro from '@/messages/ro.json';
import { EstimateVolumeTag } from './estimate-volume-tag';

// OR-8b: firmele vad doar volumul estimat (corpuri, metri, fronturi), fara lei
function renderTag(volume: Parameters<typeof EstimateVolumeTag>[0]['volume']) {
  return render(
    <NextIntlClientProvider locale="ro" messages={ro}>
      <EstimateVolumeTag volume={volume} />
    </NextIntlClientProvider>,
  );
}

describe('EstimateVolumeTag (OR-8b)', () => {
  it('arata corpurile, metrii si fronturile, fara lei', () => {
    const { container } = renderTag({ status: 'OK', cabinets: 12, linearM: 6.4, fronts: 15 });
    expect(container.textContent).toBe('12 corpuri · 6,4 m · 15 fronturi');
    expect(container.textContent).not.toMatch(/lei|RON/);
  });

  it('marcheaza estimarea partiala', () => {
    const { container } = renderTag({ status: 'PARTIAL', cabinets: 3, linearM: 1.8, fronts: 4 });
    expect(container.textContent).toBe('3 corpuri · 1,8 m · 4 fronturi (estimare parțială)');
  });

  it.each([null, undefined, { status: 'FAILED' as const, cabinets: 0, linearM: 0, fronts: 0 }])('nimic fara volum (%o)', (v) => {
    expect(renderTag(v).container.textContent).toBe('');
  });
});
