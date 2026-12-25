'use client';

import { SlidersHorizontal } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { QuotingDraft } from '@marketplace/shared';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { installOf, num, withInstall, type AnyRec, type InstallMethod } from '@/lib/quoting/install';
import { cn } from '@/lib/utils';
import { FieldBox, NumField, STALE_VALUE, SelectField } from './fields';
import { useQuotingFormat } from './format';

// OR-4 — ajustarile proiectului: montajul (D-OR-15, regulile in lib/quoting/install.ts), transportul, discountul.
export function AdjustmentsButton({
  draft,
  viewCosts,
  readOnly,
  installTotal,
  installStale = false,
  onChange,
}: {
  draft: QuotingDraft;
  viewCosts: boolean;
  readOnly: boolean;
  installTotal: number | null;
  // etapa 2a, punctul 0: totalul montajului e al altei ciorne (pretul se recalculeaza)
  installStale?: boolean;
  onChange: (ajustari: AnyRec) => void;
}) {
  const t = useTranslations('Quoting.adjust');
  const tq = useTranslations('Quoting');
  const f = useQuotingFormat();
  const aj = (draft.ajustari ?? {}) as AnyRec;
  const inst = installOf(aj);
  // montajul pe ore stabilit de cine vede costurile: angajatul nu il poate schimba (vede doar totalul)
  const lockedHours = inst.method === 'HOURS' && !viewCosts;
  const methods: InstallMethod[] = viewCosts ? ['NONE', 'PERCENT', 'PER_CABINET', 'PER_ML', 'HOURS'] : ['NONE', 'PERCENT', 'PER_CABINET', 'PER_ML'];
  const valueOf = (m: InstallMethod) => (m === 'PERCENT' ? inst.percent : m === 'PER_CABINET' ? inst.perCabinet : m === 'PER_ML' ? inst.perMl : undefined);
  // motorul: doar "procent" e procent, orice alta valoare inseamna lei. Tipul ales ramane ales (si fara valoare: altfel
  // „lei” revenea la „%”, iar 500 tastat devenea 100 % — discount-type-select-snaps-back); fara tip ales: lei daca exista o
  // valoare (asa o calculeaza motorul), altfel procentul
  const discountTip: 'procent' | 'valoare' = aj.discountTip === 'procent' ? 'procent' : aj.discountTip ? 'valoare' : num(aj.discountVal) ? 'valoare' : 'procent';
  const setDiscountTip = (v: string) => {
    const tip = v === 'procent' ? 'procent' : 'valoare';
    // o suma in lei mai mare de 100 nu devine procent: se goleste (discount-lei-unselectable-clamped-100pct)
    const val = num(aj.discountVal) ?? 0;
    onChange({ ...aj, discountTip: tip, ...(tip === 'procent' && val > 100 ? { discountVal: 0 } : {}) });
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button type="button" size="sm" variant="outline" aria-label={t('open')} title={t('open')} data-testid="adjustments-open">
          <SlidersHorizontal className="h-4 w-4" />
          {/* sub 1680 px doar iconita: bara de sus ramane pe un rand si la 1366 px (panoul pastreaza inaltimea), iar de la
              1440 px titlul proiectului are loc langa cele sapte butoane */}
          <span className="hidden min-[1680px]:inline">{t('open')}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 space-y-3 p-3" data-testid="adjustments">
        <div className="space-y-1.5">
          <div className="kicker">{t('install')}</div>
          {lockedHours ? (
            <div className="rounded-md border border-border-2 bg-surface-2 p-2 text-ui" data-testid="install-locked">
              <div className="font-medium">{t('installHoursLocked')}</div>
              <div className="mt-0.5 flex justify-between text-meta text-muted-foreground">
                <span>{t('installTotal')}</span>
                <span className={cn('relative font-mono', installStale && STALE_VALUE)} data-testid="install-total" data-stale={installStale || undefined} title={installStale ? tq('panel.recalculating') : undefined}>
                  {f.money(installTotal)}
                  {installStale && <span className="sr-only"> ({tq('panel.recalculating')})</span>}
                </span>
              </div>
            </div>
          ) : (
            <>
              <SelectField
                ariaLabel={t('installMethod')}
                value={inst.method}
                onChange={(m) => onChange(withInstall(aj, { method: m as InstallMethod, value: valueOf(m as InstallMethod), people: inst.people, hours: inst.hours }))}
                disabled={readOnly}
                testId="install-method"
              >
                {methods.map((m) => (
                  <option key={m} value={m}>
                    {t(`method_${m}`)}
                  </option>
                ))}
              </SelectField>
              {inst.method === 'PERCENT' || inst.method === 'PER_CABINET' || inst.method === 'PER_ML' ? (
                <FieldBox label={t(`value_${inst.method}`)}>
                  <NumField
                    ariaLabel={t(`value_${inst.method}`)}
                    value={valueOf(inst.method) ?? 0}
                    max={inst.method === 'PERCENT' ? 100 : 100_000}
                    step={inst.method === 'PERCENT' ? 0.5 : 1}
                    onCommit={(v) => onChange(withInstall(aj, { method: inst.method, value: v }))}
                    disabled={readOnly}
                    testId="install-value"
                  />
                </FieldBox>
              ) : null}
              {inst.method === 'HOURS' && viewCosts && (
                <div className="grid grid-cols-2 gap-2">
                  <FieldBox label={t('people')}>
                    <NumField ariaLabel={t('people')} value={inst.people ?? 1} min={1} max={50} onCommit={(v) => onChange(withInstall(aj, { method: 'HOURS', people: v, hours: inst.hours }))} disabled={readOnly} testId="install-people" />
                  </FieldBox>
                  <FieldBox label={t('hours')}>
                    <NumField ariaLabel={t('hours')} value={inst.hours ?? 0} max={1_000} step={0.5} onCommit={(v) => onChange(withInstall(aj, { method: 'HOURS', people: inst.people, hours: v }))} disabled={readOnly} testId="install-hours" />
                  </FieldBox>
                </div>
              )}
              <div className="flex justify-between text-meta text-muted-foreground">
                <span>{t('installTotal')}</span>
                <span className={cn('relative font-mono', installStale && STALE_VALUE)} data-testid="install-total" data-stale={installStale || undefined} title={installStale ? tq('panel.recalculating') : undefined}>
                  {f.money(installTotal)}
                  {installStale && <span className="sr-only"> ({tq('panel.recalculating')})</span>}
                </span>
              </div>
            </>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2 border-t border-border pt-2">
          <FieldBox label={t('transport')}>
            <NumField ariaLabel={t('transport')} value={num(aj.transport) ?? 0} max={1_000_000} onCommit={(v) => onChange({ ...aj, transport: v })} disabled={readOnly} testId="adjust-transport" />
          </FieldBox>
          <FieldBox label={t('discount')}>
            <div className="flex gap-1">
              <NumField
                ariaLabel={t('discount')}
                value={num(aj.discountVal) ?? 0}
                max={discountTip === 'procent' ? 100 : 10_000_000}
                step={discountTip === 'procent' ? 0.5 : 1}
                onCommit={(v) => onChange({ ...aj, discountVal: v, discountTip })}
                disabled={readOnly}
                testId="adjust-discount"
              />
              <SelectField ariaLabel={t('discountType')} value={discountTip} onChange={setDiscountTip} disabled={readOnly} className="w-16 px-1" testId="adjust-discount-type">
                <option value="procent">%</option>
                <option value="valoare">{t('lei')}</option>
              </SelectField>
            </div>
          </FieldBox>
        </div>
      </PopoverContent>
    </Popover>
  );
}
