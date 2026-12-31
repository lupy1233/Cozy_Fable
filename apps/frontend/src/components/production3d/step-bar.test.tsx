import { production } from '@marketplace/pricing';
import { cleanup, render, screen } from '@testing-library/react';
import { createTranslator, NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import ro from '@/messages/ro.json';
import { stepViews } from './assembly-view';
import { sampleModel } from './sample-model';
import { StepBar } from './step-bar';
import { buildViewerModel } from './viewer-model';

// docs/23: sfaturile montajului. Cotele lor sunt ale firmei si ale corpului; pe telefon bara nu are voie sa manance imaginea
const model = sampleModel();
const HAND: production.HandRules = { countersinkMm: 10.5, backScrewStepMm: 100, wallFixFromMm: 700, worktopFromBelow: true };
const stepsOf = (c: production.ProductionCabinet, hand?: production.HandRules) => production.assemblySteps(model, c.id, hand && { hand });
function show(c: production.ProductionCabinet, { hand, compact = false, locale = 'ro', index = 0 }: { hand?: production.HandRules; compact?: boolean; locale?: 'ro' | 'en'; index?: number } = {}) {
  const views = stepViews(buildViewerModel(model, c.id)!, stepsOf(c, hand));
  const mm = new Intl.NumberFormat(locale, { useGrouping: false });
  render(
    <NextIntlClientProvider locale={locale} messages={locale === 'ro' ? ro : en} timeZone="Europe/Bucharest">
      <StepBar no={c.no} tall={c.H + c.plinth >= production.TALL_MM} formatMm={(v) => mm.format(v)} views={views} index={index} compact={compact} playing={false} onPlay={() => {}} onGo={() => {}} onClose={() => {}} />
    </NextIntlClientProvider>,
  );
  return views.map((_, i) => screen.getByTestId('production3d-steps-bar').querySelector(`.p3-steps-text > div:nth-child(${i + 1})`)!.textContent!);
}
const textOf = (c: production.ProductionCabinet, kind: production.AssemblyStepKind, options: Parameters<typeof show>[1] = {}) => {
  const text = show(c, options)[stepsOf(c, options.hand).findIndex((s) => s.kind === kind)];
  cleanup();
  return text;
};
const base = model.cabinets.find((c) => c.support === 'FULL' && !c.suspended && c.plinth > 0 && c.H + c.plinth < production.TALL_MM && stepsOf(c).some((s) => s.kind === 'FEET') && stepsOf(c).some((s) => s.kind === 'BACK'))!;
const tall = model.cabinets.find((c) => !c.suspended && c.H + c.plinth >= production.TALL_MM && c.support !== 'CUT_ONLY')!;

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('sfaturile montajului', () => {
  it('fiecare e o singura propozitie, cu cota ei cu tot, in ambele limbi', () => {
    for (const [locale, messages] of [['ro', ro], ['en', en]] as const) {
      const t = createTranslator({ locale, messages, namespace: 'Production3d.steps', onError: (e) => { throw e; } });
      for (const note of production.ASSEMBLY_NOTES) for (const is of ['yes', 'no']) expect(t(`notes.${note}`, { mm: '125', cut: '600', tall: is })).toMatch(/^(?:[^.{}!]|(?<=\d)\.(?=\d))+\.$/);
      for (const note of ['FEET_HEIGHT', 'BACK_SCREW_STEP', 'COUNTERSINK'] as const) expect(t(`notes.${note}`, { mm: '125', tall: 'no' })).toContain('125');
    }
  });

  it('spun cota corpului si pe cele din regulile firmei; fara reguli, doar ce se stie din corp', () => {
    expect(textOf(base, 'FEET')).toContain(`Reglează toate picioarele la ${base.plinth} mm.`);
    expect(textOf(base, 'FEET', { locale: 'en' })).toContain(`Set all the legs to ${base.plinth} mm.`);
    expect(textOf(base, 'BACK')).not.toContain('Pune șuruburile spatelui');
    expect(textOf(base, 'BACK', { hand: HAND })).toContain('Pune șuruburile spatelui (de exemplu 2,5 × 25) din 100 în 100 mm.');
    const screwed = model.cabinets.find((c) => stepsOf(c, HAND).some((s) => s.notes.includes('COUNTERSINK')))!;
    const kind = stepsOf(screwed, HAND).find((s) => s.notes.includes('COUNTERSINK'))!.kind;
    expect(textOf(screwed, kind)).not.toContain('Teșește');
    expect(textOf(screwed, kind, { hand: HAND })).toContain('Teșește găurile confirmatelor la Ø10,5, pe fața în care intră capul.');
    expect(textOf(screwed, kind, { hand: HAND, locale: 'en' })).toContain('Countersink the confirmat holes to Ø10.5,');
  });

  it('corpul scund, prins de perete doar fiindca o cere firma, nu e numit inalt', () => {
    const wall = (c: production.ProductionCabinet, hand?: production.HandRules) => show(c, { hand }).join(' ');
    expect(wall(base)).not.toContain('de perete');
    cleanup();
    expect(wall(base, HAND)).toContain('Prinde corpul de perete, ca să nu se răstoarne.');
    expect(document.body.textContent).not.toContain('Corp înalt');
    cleanup();
    expect(wall(tall, HAND)).toContain('Corp înalt: prinde-l de perete, ca să nu se răstoarne.');
  });

  it.each(['ro', 'en'] as const)('pe telefon cel mult trei propozitii la un pas, iar cele de siguranta raman mereu; pe ecran lat, toate (%s)', (locale) => {
    const t = createTranslator({ locale, messages: locale === 'ro' ? ro : en, namespace: 'Production3d.steps' });
    const said = (text: string) => text.match(/[^.]+\.(?!\d)/g)?.length ?? 0;
    let left = 0;
    for (const c of model.cabinets) {
      const steps = stepsOf(c, { ...HAND, countersinkMm: 10 });
      const told = (n: production.AssemblyNote, s: production.AssemblyStep) => t(`notes.${n}`, { mm: String(s.params?.[n]?.mm ?? 0), tall: c.H + c.plinth >= production.TALL_MM ? 'yes' : 'no' });
      const phone = show(c, { hand: { ...HAND, countersinkMm: 10 }, compact: true, locale });
      cleanup();
      const wide = show(c, { hand: { ...HAND, countersinkMm: 10 }, locale });
      cleanup();
      steps.forEach((s, i) => {
        for (const n of s.notes) expect(wide[i]).toContain(told(n, s));
        const kept = s.notes.filter((n) => phone[i].includes(told(n, s)));
        expect(kept).toHaveLength(Math.min(3, s.notes.length));
        expect(said(phone[i])).toBe(kept.length);
        expect(kept).toEqual(expect.arrayContaining(s.notes.filter((n) => ['FIX_BEFORE_DOORS', 'HANG_ON_WALL', 'FIX_TO_WALL'].includes(n))));
        left += s.notes.length - kept.length;
      });
    }
    // proba chiar are pasi cu mai mult de trei
    expect(left).toBeGreaterThan(0);
  });

  it('la deschidere pagina se deruleaza doar cat sa se vada toata bara, si pe telefonul tinut pe lat, unde bara nu e cea ingusta', () => {
    const into = vi.fn();
    Element.prototype.scrollIntoView = into;
    for (const compact of [false, true]) {
      into.mockClear();
      show(base, { compact });
      expect(into).toHaveBeenCalledExactlyOnceWith({ block: 'nearest' });
      expect(into.mock.contexts[0]).toBe(screen.getByTestId('production3d-steps-bar'));
      cleanup();
    }
  });
});
