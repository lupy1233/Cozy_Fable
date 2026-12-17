import { renderHook } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { AdminPlan } from '@/hooks/use-admin';
import ro from '../../../../../messages/ro.json';
import { FIELD } from './settings-drafts';
import { usePendingOps } from './use-pending-ops';

// PL-1 (D-OR-30): din Admin se schimba toate cheile planului, cu limitele lor; o modificare trimite planul intreg,
// cu cheile noi (AI_3D_CHAT cu limita, PORTFOLIO_INSPIRATION, BRANDED_REQUEST_FORM).
const updatePlan = vi.hoisted(() => vi.fn(async () => ({})));
vi.mock('@/hooks/use-admin', () => {
  const idle = () => ({ mutateAsync: vi.fn() });
  return {
    useUpdateSetting: idle,
    useUpdatePenaltyRule: idle,
    useUpdatePlan: () => ({ mutateAsync: updatePlan }),
    useUpdatePackage: idle,
    useUpdateThreshold: idle,
  };
});

const GOLD = {
  id: 'plan-gold',
  code: 'GOLD',
  tier: 'GOLD',
  nameRo: 'Gold',
  nameEn: 'Gold',
  priceRon: 1499,
  includedCredits: 50,
  marketplaceGatingDelayMin: 0,
  isActive: true,
  isFree: false,
  features: {
    MARKETPLACE_ACCESS: { enabled: true, limit: null },
    QUOTING_TOOL: { enabled: true, limit: null },
    AI_SKETCH_READS: { enabled: true, limit: 10 },
    AI_3D_CHAT: { enabled: true, limit: 30 },
    PORTFOLIO_INSPIRATION: { enabled: false, limit: null },
    BRANDED_REQUEST_FORM: { enabled: false, limit: null },
  },
} as AdminPlan;

const wrapper = ({ children }: { children: ReactNode }) => (
  <NextIntlClientProvider locale="ro" messages={ro} timeZone="Europe/Bucharest">
    {children}
  </NextIntlClientProvider>
);
const opsFor = (drafts: Record<string, string | boolean>) =>
  renderHook(() => usePendingOps({ settings: [], rules: [], plans: [GOLD], packages: [], thresholds: [] }, drafts), { wrapper }).result.current;

describe('Admin → planuri: cheile PL-1', () => {
  it('limita chatului 3D si avantajele Platinum apar in lista schimbarilor si pleaca in corpul cererii', async () => {
    const f = (p: Parameters<typeof FIELD.plan>[1]) => FIELD.plan(GOLD.id, p);
    const { ops } = opsFor({ [f('chat3dLimit')]: '45', [f('portfolio')]: true, [f('brandedForm')]: true });
    expect(ops).toHaveLength(1);
    const labels = ops[0].items.map((i) => i.label);
    expect(labels).toEqual([
      'Gold · Răspunsuri AI în chatul 3D pe lună',
      'Gold · Portofoliul firmei în Caietul de idei',
      'Gold · Formular de cerere cu brandul firmei',
    ]);
    expect(ops[0].invalid).toBe(false);
    await ops[0].run();
    expect(updatePlan).toHaveBeenCalledWith(
      expect.objectContaining({
        id: GOLD.id,
        features: {
          MARKETPLACE_ACCESS: { enabled: true },
          QUOTING_TOOL: { enabled: true },
          AI_SKETCH_READS: { enabled: true, limit: 10 },
          AI_3D_CHAT: { enabled: true, limit: 45 },
          PORTFOLIO_INSPIRATION: { enabled: true },
          BRANDED_REQUEST_FORM: { enabled: true },
        },
      }),
    );
  });

  it('limita chatului 3D: obligatorie, intreaga, >= 0 (altfel modificarea e invalida)', () => {
    const { ops, problems } = opsFor({ [FIELD.plan(GOLD.id, 'chat3dLimit')]: '-1' });
    expect(ops[0].invalid).toBe(true);
    expect(problems[FIELD.plan(GOLD.id, 'chat3dLimit')]).toBeTruthy();
  });

  it('oprirea chatului 3D e o schimbare vizibila', () => {
    const { ops } = opsFor({ [FIELD.plan(GOLD.id, 'chat3d')]: false });
    expect(ops[0].items).toEqual([{ label: 'Gold · Chat AI pe 3D', from: expect.any(String), to: expect.any(String) }]);
  });
});
