import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import ro from '@/messages/ro.json';
import { Scene3dButton } from './scene3d-button';

// OR-7a / OR-7b: butonul 3D din spatiul de lucru deschide (si inchide) planificatorul; fara calcul asteapta
const wrap = (ui: React.ReactNode) => render(<NextIntlClientProvider locale="ro" messages={ro}>{ui}</NextIntlClientProvider>);

describe('Scene3dButton', () => {
  it('fara calcul: dezactivat', () => {
    wrap(<Scene3dButton active={false} disabled onToggle={() => {}} />);
    expect(screen.getByTestId('scene3d-open')).toBeDisabled();
  });

  it('apasarea comuta planificatorul; starea se vede (aria-pressed)', () => {
    const onToggle = vi.fn();
    const { rerender } = wrap(<Scene3dButton active={false} disabled={false} onToggle={onToggle} />);
    fireEvent.click(screen.getByTestId('scene3d-open'));
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('scene3d-open')).toHaveAttribute('aria-pressed', 'false');
    rerender(<NextIntlClientProvider locale="ro" messages={ro}><Scene3dButton active disabled={false} onToggle={onToggle} /></NextIntlClientProvider>);
    expect(screen.getByTestId('scene3d-open')).toHaveAttribute('aria-pressed', 'true');
  });
});
