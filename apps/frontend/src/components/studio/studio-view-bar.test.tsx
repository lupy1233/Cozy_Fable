import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ro from '../../messages/ro.json';
import { useStudioStore } from '@/stores/studio-store';
import { useStudioView } from './studio-view';
import { StudioMorePanel, StudioViewBar } from './studio-view-bar';

const s = ro.Studio;
const inPage = (ui: React.ReactElement) => render(<NextIntlClientProvider locale="ro" messages={ro}>{ui}</NextIntlClientProvider>);
const bar = (props: Partial<Parameters<typeof StudioViewBar>[0]> = {}) => inPage(<StudioViewBar checkCount={0} checksOpen={false} onChecks={vi.fn()} moreOpen={false} onMore={vi.fn()} {...props} />);

beforeEach(() => useStudioView.setState({ daytime: 'day', camera: null, allOpen: false }));

describe('bara vederii', () => {
  it('primele trei butoane sunt vederile, in ordinea stiuta', () => {
    bar();
    const names = within(screen.getByTestId('studio-view-bar')).getAllByRole('button').slice(0, 3).map((b) => b.getAttribute('aria-label'));
    expect(names).toEqual([s.view.corner, s.view.front, s.view.top]);
    fireEvent.click(screen.getByRole('button', { name: s.view.top }));
    expect(useStudioView.getState().camera?.view).toBe('top');
  });

  it('butonul de lumina spune ora de acum si trece la urmatoarea', () => {
    bar();
    const name = (time: string) => s.light.now.replace('{time}', time);
    fireEvent.click(screen.getByRole('button', { name: name(s.light.day) }));
    fireEvent.click(screen.getByRole('button', { name: name(s.light.evening) }));
    expect(screen.getByRole('button', { name: name(s.light.morning) })).toBeTruthy();
  });

  it('ora din zi nu ajunge in desenul salvat', () => {
    const { scenes, pieces } = useStudioStore.getState();
    bar();
    act(() => useStudioView.getState().nextLight());
    expect(useStudioStore.getState().scenes).toBe(scenes);
    expect(useStudioStore.getState().pieces).toBe(pieces);
    expect(JSON.stringify(useStudioStore.getState().snapshot())).not.toContain('evening');
  });
});

describe('„Mai multe”, pe telefon', () => {
  function open(checkCount = 2) {
    const on = { onChecks: vi.fn(), onPhoto: vi.fn(), onTour: vi.fn(), onClose: vi.fn() };
    inPage(<StudioMorePanel checkCount={checkCount} {...on} />);
    return on;
  }
  it('fiecare actiune isi face treaba si inchide panoul', () => {
    const on = open();
    fireEvent.click(screen.getByRole('button', { name: s.photo.save }));
    expect(on.onPhoto).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: `${s.checks.label} (2)` }));
    expect(on.onChecks).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: s.view.doorsOpen }));
    expect(useStudioView.getState().allOpen).toBe(true);
    expect(on.onClose).toHaveBeenCalledTimes(3);
  });

  it('magnetul ramane la vedere, ca un comutator', () => {
    const on = open(), before = useStudioStore.getState().magnet;
    const magnet = screen.getByRole('button', { name: s.view.magnet });
    expect(magnet.getAttribute('aria-pressed')).toBe(String(before));
    fireEvent.click(magnet);
    expect(magnet.getAttribute('aria-pressed')).toBe(String(!before));
    expect(on.onClose).not.toHaveBeenCalled();
    act(() => useStudioStore.getState().setMagnet(before));
  });

  it('se inchide la o apasare in alta parte, nu la una din el', () => {
    const on = open();
    fireEvent.pointerDown(screen.getByRole('button', { name: s.view.magnet }));
    expect(on.onClose).not.toHaveBeenCalled();
    fireEvent.pointerDown(document.body);
    expect(on.onClose).toHaveBeenCalledOnce();
  });
});
