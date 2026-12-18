import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSettingsView } from './use-settings-view';

describe('useSettingsView', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.history.replaceState(null, '', '/admin/settings#plans');
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    window.history.replaceState(null, '', '/');
  });

  it('urmeaza o adresa schimbata la putin timp dupa clic (clopotelul, router.push)', () => {
    const { result } = renderHook(() => useSettingsView());
    expect(result.current.theme).toBe('subscriptions');
    act(() => {
      document.body.click();
      window.setTimeout(() => window.history.pushState(null, '', '/admin/settings#s-eur_ron_rate'), 60);
      vi.advanceTimersByTime(200);
    });
    expect(result.current).toEqual({ theme: 'money', anchor: 's-eur_ron_rate' });
  });

  it('cu Navigation API urmeaza adresa fara clic', () => {
    const navigation = new EventTarget();
    vi.stubGlobal('navigation', navigation);
    const { result } = renderHook(() => useSettingsView());
    act(() => {
      window.history.pushState(null, '', '/admin/settings#requests');
      navigation.dispatchEvent(new Event('currententrychange'));
    });
    // nu in acelasi pas: Next schimba adresa dintr-un useInsertionEffect
    expect(result.current.theme).toBe('subscriptions');
    act(() => void vi.advanceTimersByTime(0));
    expect(result.current.theme).toBe('requests');
  });
});
