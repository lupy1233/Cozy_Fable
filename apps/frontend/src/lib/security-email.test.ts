import { afterEach, describe, expect, it, vi } from 'vitest';

// 2026-11-30: security.txt arata casuta de securitate; fara ea, adresa de suport.
describe('SECURITY_EMAIL', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('foloseste NEXT_PUBLIC_SECURITY_EMAIL cand e setat', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPPORT_EMAIL', 'suport@cozyhome.ro');
    vi.stubEnv('NEXT_PUBLIC_SECURITY_EMAIL', ' securitate@cozyhome.ro ');
    const { SECURITY_EMAIL } = await import('./security-email');
    expect(SECURITY_EMAIL).toBe('securitate@cozyhome.ro');
  });

  it('cade pe adresa de suport cand lipseste', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPPORT_EMAIL', 'suport@cozyhome.ro');
    vi.stubEnv('NEXT_PUBLIC_SECURITY_EMAIL', '  ');
    const { SECURITY_EMAIL } = await import('./security-email');
    expect(SECURITY_EMAIL).toBe('suport@cozyhome.ro');
  });

  it('ambele goale → gol (route-ul raspunde 404)', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPPORT_EMAIL', '');
    vi.stubEnv('NEXT_PUBLIC_SECURITY_EMAIL', '');
    const { SECURITY_EMAIL } = await import('./security-email');
    expect(SECURITY_EMAIL).toBe('');
  });
});
