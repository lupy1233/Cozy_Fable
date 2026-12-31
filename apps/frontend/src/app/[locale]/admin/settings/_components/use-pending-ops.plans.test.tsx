import { renderHook } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminAiPackage, AdminPlan } from '@/hooks/use-admin';
import ro from '../../../../../messages/ro.json';
import { FIELD } from './settings-drafts';
import { usePendingOps, type SettingsData } from './use-pending-ops';

// PL-1 (D-OR-30): din Admin se schimba toate cheile planului, cu limitele lor; o modificare trimite planul intreg,
// cu cheile noi (AI_3D_CHAT cu limita, PORTFOLIO_INSPIRATION, BRANDED_REQUEST_FORM).
const updatePlan = vi.hoisted(() => vi.fn(async () => ({})));
const updateAiPackage = vi.hoisted(() => vi.fn());
const updateSetting = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/use-admin', () => {
  const idle = () => ({ mutateAsync: vi.fn() });
  return {
    useUpdateSetting: () => ({ mutateAsync: updateSetting }),
    useUpdatePenaltyRule: idle,
    useUpdatePlan: () => ({ mutateAsync: updatePlan }),
    useUpdatePackage: idle,
    useUpdateAiPackage: () => ({ mutateAsync: updateAiPackage }),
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
const opsFor = (drafts: Record<string, string | boolean>, data: Partial<SettingsData> = {}) =>
  renderHook(() => usePendingOps({ settings: [], rules: [], plans: [GOLD], packages: [], aiPackages: [], thresholds: [], ...data }, drafts), { wrapper }).result.current;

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

// D-OR-41: pachetele de mesaje AI si cate mesaje ia o citire
describe('Admin → pachete de mesaje AI', () => {
  const PACK: AdminAiPackage = { id: 'pack-150', messages: 150, priceRon: 250, isActive: false };
  const NAME = 'Pachet de 150 de mesaje AI';
  const f = (prop: Parameters<typeof FIELD.aiPkg>[1]) => FIELD.aiPkg(PACK.id, prop);
  const packOps = (drafts: Record<string, string | boolean>) => opsFor(drafts, { aiPackages: [PACK] });
  beforeEach(() => {
    updateAiPackage.mockReset();
    updateSetting.mockReset();
  });

  it('pretul schimbat apare cu valoarea veche si cea noua; pe server pleaca doar pretul', async () => {
    const { ops, problems } = packOps({ [f('priceRon')]: '240' });
    expect(problems).toEqual({});
    expect(ops).toHaveLength(1);
    expect(ops[0]).toMatchObject({ section: 'aiPackages', title: NAME, invalid: false });
    expect(ops[0].items).toEqual([{ label: `${NAME} · Preț fără TVA`, from: '250 lei', to: '240 lei' }]);
    await ops[0].run();
    // strict: o cheie trimisa cu valoarea „undefined” ar fi tot o cheie in plus
    expect(updateAiPackage.mock.calls).toStrictEqual([[{ id: PACK.id, priceRon: 240 }]]);
  });

  it('punerea in vanzare: „Oprit” devine „În vânzare”; pe server pleaca doar starea', async () => {
    const { ops } = packOps({ [f('isActive')]: true });
    expect(ops[0].items).toEqual([{ label: `${NAME} · Stare`, from: 'Oprit', to: 'În vânzare' }]);
    await ops[0].run();
    expect(updateAiPackage.mock.calls).toStrictEqual([[{ id: PACK.id, isActive: true }]]);
  });

  it('marimea noua, cu pluralul ei; toate trei schimbarile pleaca intr-o singura cerere', async () => {
    const { ops } = packOps({ [f('messages')]: '110', [f('priceRon')]: '1200', [f('isActive')]: true });
    expect(ops).toHaveLength(1);
    expect(ops[0].items.slice(0, 2)).toEqual([
      { label: `${NAME} · Mesaje`, from: '150 de mesaje', to: '110 mesaje' },
      { label: `${NAME} · Preț fără TVA`, from: '250 lei', to: '1.200 lei' },
    ]);
    await ops[0].run();
    expect(updateAiPackage.mock.calls).toStrictEqual([[{ id: PACK.id, messages: 110, priceRon: 1200, isActive: true }]]);
  });

  it.each([
    ['messages', '0'],
    ['messages', '100001'],
    ['messages', '1,5'],
    ['messages', ''],
    ['priceRon', '0'],
    ['priceRon', '-5'],
    ['priceRon', '10000001'],
    ['priceRon', 'abc'],
  ] as const)('un numar gresit nu se poate salva: %s = „%s”', (prop, value) => {
    const { ops, problems } = packOps({ [f(prop)]: value });
    expect(ops[0].invalid).toBe(true);
    expect(Object.keys(problems)).toEqual([f(prop)]);
  });

  it('marginile permise trec', () => {
    const { ops, problems } = packOps({ [f('messages')]: '100000', [f('priceRon')]: '10000000' });
    expect(problems).toEqual({});
    expect(ops[0].invalid).toBe(false);
  });

  describe('cate mesaje ia citirea unei schite', () => {
    const KEY = 'ai_sketch_read_messages';
    const readOps = (value: string) => opsFor({ [FIELD.setting(KEY)]: value }, { settings: [{ key: KEY, value: '3' }] });

    it('sta la pachetele de mesaje si pleaca pe calea obisnuita a setarilor', async () => {
      const { ops, problems } = readOps('20');
      expect(problems).toEqual({});
      expect(ops[0].section).toBe('aiPackages');
      expect(ops[0].items).toEqual([{ label: 'Câte mesaje ia citirea unei schițe', from: '3 mesaje', to: '20 de mesaje' }]);
      await ops[0].run();
      expect(updateSetting.mock.calls).toStrictEqual([[{ key: KEY, value: '20' }]]);
    });

    it('numar intreg intre 1 si 50', () => {
      for (const bad of ['0', '51']) expect(readOps(bad).problems[FIELD.setting(KEY)]).toBe('Valoarea trebuie să fie între 1 și 50.');
      for (const bad of ['2,5', '', 'trei']) expect(readOps(bad).problems[FIELD.setting(KEY)]).toBe(ro.Admin.settings.problems.integer);
      for (const good of ['1', '50']) expect(readOps(good).ops[0].invalid).toBe(false);
    });
  });
});
