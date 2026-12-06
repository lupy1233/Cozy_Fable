import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CONSENT_MAX_AGE_MS,
  CONSENT_STORAGE_KEY,
  CONSENT_VERSION,
  onOpenCookieSettings,
  openCookieSettings,
  parseConsent,
  readConsent,
  useConsent,
  writeConsent,
} from './consent';

const NOW = Date.UTC(2026, 11, 4, 12, 0, 0);
const stored = (over: Record<string, unknown> = {}) =>
  JSON.stringify({ v: CONSENT_VERSION, statistics: true, marketing: false, at: NOW, ...over });

describe('parseConsent', () => {
  it('intoarce alegerea valabila', () => {
    expect(parseConsent(stored(), NOW)).toEqual({ v: CONSENT_VERSION, statistics: true, marketing: false, at: NOW });
  });

  it('fara valoare, cu format stricat sau cu campuri lipsa nu exista alegere', () => {
    expect(parseConsent(null, NOW)).toBeNull();
    expect(parseConsent('', NOW)).toBeNull();
    expect(parseConsent('{nu e json', NOW)).toBeNull();
    expect(parseConsent('"text"', NOW)).toBeNull();
    expect(parseConsent(stored({ statistics: 'da' }), NOW)).toBeNull();
    expect(parseConsent(stored({ marketing: undefined }), NOW)).toBeNull();
    expect(parseConsent(stored({ at: 'ieri' }), NOW)).toBeNull();
  });

  it('o versiune veche a categoriilor cere o alegere noua', () => {
    expect(parseConsent(stored({ v: CONSENT_VERSION - 1 }), NOW)).toBeNull();
  });

  it('alegerea expira dupa 6 luni, iar o data din viitor nu e crezuta', () => {
    expect(parseConsent(stored(), NOW + CONSENT_MAX_AGE_MS - 1000)).not.toBeNull();
    expect(parseConsent(stored(), NOW + CONSENT_MAX_AGE_MS + 1000)).toBeNull();
    expect(parseConsent(stored({ at: NOW + 24 * 60 * 60 * 1000 }), NOW)).toBeNull();
  });
});

describe('alegerea in browser', () => {
  beforeEach(() => window.localStorage.clear());

  it('fara alegere salvata nu exista acord', () => {
    expect(readConsent()).toBeNull();
  });

  it('writeConsent salveaza alegerea cu versiune si data', () => {
    writeConsent({ statistics: false, marketing: true }, NOW);
    expect(JSON.parse(window.localStorage.getItem(CONSENT_STORAGE_KEY)!)).toEqual({
      v: CONSENT_VERSION,
      statistics: false,
      marketing: true,
      at: NOW,
    });
  });

  it('useConsent urmareste schimbarea alegerii', () => {
    const { result } = renderHook(() => useConsent());
    expect(result.current).toBeNull();
    act(() => writeConsent({ statistics: true, marketing: true }));
    expect(result.current).toMatchObject({ statistics: true, marketing: true });
    act(() => writeConsent({ statistics: false, marketing: false }));
    expect(result.current).toMatchObject({ statistics: false, marketing: false });
  });

  it('useConsent vede alegerea facuta in alt tab', () => {
    const { result } = renderHook(() => useConsent());
    act(() => {
      window.localStorage.setItem(CONSENT_STORAGE_KEY, stored({ at: Date.now() }));
      window.dispatchEvent(new StorageEvent('storage', { key: CONSENT_STORAGE_KEY }));
    });
    expect(result.current).toMatchObject({ statistics: true, marketing: false });
  });

  it('openCookieSettings anunta cine asculta, pana la dezabonare', () => {
    const handler = vi.fn();
    const off = onOpenCookieSettings(handler);
    openCookieSettings();
    expect(handler).toHaveBeenCalledTimes(1);
    off();
    openCookieSettings();
    expect(handler).toHaveBeenCalledTimes(1);
  });
});
