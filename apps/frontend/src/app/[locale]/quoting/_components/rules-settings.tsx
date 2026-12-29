'use client';

import { LABOUR_B_CATEGORY_KEYS, QUOTING_RULE_SECTION_KEYS, quotingRuleSectionsSchema, type QuotingRuleSectionKey } from '@marketplace/shared';
import { newFirmSections } from '@marketplace/pricing';
import { RotateCcw, Save } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { QueryState } from '@/components/ui/query-state';
import { SkeletonList } from '@/components/ui/skeleton';
import { Tabs } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { useMyCompany } from '@/hooks/use-company';
import { useQuotingRecipes, useQuotingRules, useResetRecipe, useSaveRecipe, useUpdateRules } from '@/hooks/use-quoting-settings';
import type { QuotingRecipeDto, RuleSectionsDto } from '@/lib/quoting/types';
import { cn } from '@/lib/utils';
import { useQuotingErrorText } from './error-text';
import { loadErrorFallback } from './notices';
import { ProductionRules } from './production-rules';
import { sameRules, type RulesInput } from './production-rules-model';
import { QuotingCostsSetting } from './quoting-costs-setting';
import { CheckSetting, FieldRow, fracToPercent, NumberSetting, percentToFrac, SelectSetting, SettingsCard, TextSetting, useInvalidFields, useReportInvalid } from './settings-fields';
import type { SettingsContext } from './settings-shell';

// OR-4 2c — pagina regulilor firmei (docs/19 §3.7, docs/20 OR-4 livrabilul 5): „Preturi si procente” (adaosuri, manopera
// A pe ore si B ca procente pe piese, montajul si transportul propuse unui proiect nou, TVA, discountul implicit) si
// „Avansat” (restul regulilor, retetele, numerotarea si textele documentelor). Sus: comutatorul D-OR-26 (mutat aici din
// pagina firmei). Procentele se pastreaza ca fractii si se arata ca procente (rotunjite la ambele conversii). Se trimit
// doar sectiunile schimbate, fiecare INTREAGA (serverul inlocuieste sectiunea): nimic din ce nu se vede nu se pierde.
// O cheie lipsa din sectiunea stocata se arata cu valoarea implicita a unei firme noi (aceeasi baza ca motorul).
// Productie (docs/23): a treia fila, cu regulile de gaurire (production-rules.tsx); sectiunea ei tine doar ce difera de implicit.
type Sections = RuleSectionsDto;
type Rec = Record<string, unknown>;
type RulesTab = 'simple' | 'advanced' | 'production';

const DEFAULTS = newFirmSections() as unknown as Sections;
const clone = <T,>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));

// valoarea afisata: cea stocata sau, lipsa, cea implicita
export function ruleValue(sections: Sections, section: QuotingRuleSectionKey, key: string): unknown {
  const s = sections[section] ?? {};
  return Object.prototype.hasOwnProperty.call(s, key) ? s[key] : (DEFAULTS[section] as Rec)?.[key];
}

// validarea locala, cu schemele din shared (aceleasi ca pe server); intoarce caile cu probleme
export function invalidPaths(sections: Partial<Sections>): string[] {
  const out: string[] = [];
  for (const k of Object.keys(sections) as QuotingRuleSectionKey[]) {
    const r = quotingRuleSectionsSchema.shape[k].safeParse(sections[k]);
    if (!r.success) for (const i of r.error.issues) out.push([k, ...i.path].join('.'));
  }
  return out;
}

export function RulesSettings({ access, canEdit }: SettingsContext) {
  const t = useTranslations('Quoting.rulesPage');
  const viewCosts = access.permissions.viewCosts;
  const company = useMyCompany();
  const [tab, setTab] = useState<RulesTab>('simple');
  // legaturile din „Producție” deschid fila buna: /quoting/rules?tab=advanced
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get('tab');
    if (wanted === 'advanced' || wanted === 'production') setTab(wanted);
  }, []);
  return (
    <div className="space-y-4" data-testid="rules-page">
      {company.data && <QuotingCostsSetting company={company.data} canManage={access.permissions.manageCatalog} />}
      {!viewCosts ? (
        <Alert tone="info" className="py-2" data-testid="rules-no-costs">
          {t('noCosts')}
        </Alert>
      ) : (
        <>
          <Tabs
            tabs={[
              { value: 'simple', label: t('tabs.simple') },
              { value: 'advanced', label: t('tabs.advanced') },
              { value: 'production', label: t('tabs.production') },
            ]}
            current={tab}
            onChange={(v) => setTab(v as RulesTab)}
            panelId="rules-tab"
            label={t('tabs.label')}
            scrollable
          />
          <div id="rules-tab" role="tabpanel">
            <RulesForm tab={tab} canEdit={canEdit} />
          </div>
        </>
      )}
    </div>
  );
}

function RulesForm({ tab, canEdit }: { tab: RulesTab; canEdit: boolean }) {
  const t = useTranslations('Quoting.rulesPage');
  const rules = useQuotingRules();
  const update = useUpdateRules();
  const errText = useQuotingErrorText();
  const [draft, setDraft] = useState<Sections | null>(null);
  const [dirty, setDirty] = useState<Set<QuotingRuleSectionKey>>(new Set());
  const [message, setMessage] = useState<{ tone: 'crimson' | 'sage'; text: string } | null>(null);
  const [resetKey, setResetKey] = useState(0);
  const invalid = useInvalidFields();
  // campurile gresite din fila „Productie”, pe nume: bara de salvare le spune si de pe alta fila
  const [productionInvalid, setProductionInvalid] = useState<string[]>([]);

  // datele serverului intra in formular doar cand nu e nimic nesalvat
  useEffect(() => {
    if (rules.data && dirty.size === 0) setDraft(clone(rules.data.sections));
  }, [rules.data, dirty.size]);

  const set = (section: QuotingRuleSectionKey, key: string, value: unknown) => {
    setDraft((d) => {
      if (!d) return d;
      const next = { ...d, [section]: { ...(d[section] ?? {}), [key]: value } };
      return next;
    });
    setDirty((s) => new Set(s).add(section));
    setMessage(null);
  };
  const get = (section: QuotingRuleSectionKey, key: string) => (draft ? ruleValue(draft, section, key) : undefined);
  // sectiunea „productie” se scrie intreaga (cheile intoarse la implicit dispar) si nu ramane „schimbata” cand ajunge iar la
  // ce e salvat
  const savedProduction = rules.data?.sections.production;
  const setProduction = useCallback(
    (next: RulesInput) => {
      setDraft((d) => (d ? { ...d, production: next as Rec } : d));
      setDirty((s) => {
        const n = new Set(s);
        if (sameRules(next, savedProduction)) n.delete('production');
        else n.add('production');
        return n;
      });
      setMessage(null);
    },
    [savedProduction],
  );

  const save = () => {
    if (!draft || invalid.count > 0) return;
    const body = Object.fromEntries([...dirty].map((k) => [k, draft[k]])) as Partial<Sections>;
    const bad = invalidPaths(body);
    if (bad.length) {
      setMessage({ tone: 'crimson', text: t('invalid', { paths: bad.slice(0, 5).join(', ') }) });
      return;
    }
    update.mutate(body, {
      onSuccess: (data) => {
        setDirty(new Set());
        setDraft(clone(data.sections));
        setMessage({ tone: 'sage', text: t('saved') });
      },
      onError: (e) => setMessage({ tone: 'crimson', text: errText(e) }),
    });
  };
  const discard = () => {
    setDirty(new Set());
    if (rules.data) setDraft(clone(rules.data.sections));
    setResetKey((k) => k + 1);
    setMessage(null);
  };

  const ctx: FormCtx = { get, set, disabled: !canEdit || update.isPending };
  return (
    <QueryState
      pending={rules.isPending}
      error={rules.data ? null : rules.error}
      onRetry={() => void rules.refetch()}
      errorFallback={loadErrorFallback(rules.error, () => void rules.refetch())}
      skeleton={<SkeletonList rows={6} />}
    >
      {draft && (
        <invalid.Provider>
        <div className="space-y-4" key={resetKey}>
          {rules.data?.isDefault && (
            <Alert tone="info" className="py-2">
              {t('defaults')}
            </Alert>
          )}
          {/* toate filele raman montate (doar ascunse): un camp invalid pe fila ascunsa tine salvarea oprita */}
          <div hidden={tab !== 'simple'}>
            <SimpleTab c={ctx} />
          </div>
          <div hidden={tab !== 'advanced'}>
            <AdvancedTab c={ctx} canEdit={canEdit} />
          </div>
          <div hidden={tab !== 'production'}>
            <ProductionRules value={draft.production} onChange={setProduction} onInvalid={setProductionInvalid} disabled={ctx.disabled} joinery={get('advanced', 'joinery') === 'demontabil' ? 'demontabil' : 'confirmat'} visible={tab === 'production'} />
          </div>
          {canEdit && (
            <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-end gap-2 border-t border-border bg-background/95 py-3 backdrop-blur" data-testid="rules-savebar">
              {message && (
                <span role={message.tone === 'crimson' ? 'alert' : 'status'} className={cn('mr-auto text-ui', message.tone === 'crimson' ? 'text-crimson' : 'text-sage-ink')}>
                  {message.text}
                </span>
              )}
              {invalid.count > 0 ? <span className="text-meta text-crimson" data-testid="rules-invalid">{productionInvalid.length ? t('production.fix', { fields: productionInvalid.join('; ') }) : t('fixInvalid')}</span> : dirty.size > 0 && <span className="text-meta text-muted-foreground">{t('unsaved')}</span>}
              <Button type="button" size="sm" variant="outline" disabled={dirty.size === 0 || update.isPending} onClick={discard} data-testid="rules-discard">
                <RotateCcw /> {t('discard')}
              </Button>
              <Button type="button" size="sm" variant="walnut" disabled={dirty.size === 0 || update.isPending || invalid.count > 0} onClick={save} data-testid="rules-save">
                <Save /> {update.isPending ? t('saving') : t('save')}
              </Button>
            </div>
          )}
        </div>
        </invalid.Provider>
      )}
    </QueryState>
  );
}

interface FormCtx {
  get: (section: QuotingRuleSectionKey, key: string) => unknown;
  set: (section: QuotingRuleSectionKey, key: string, value: unknown) => void;
  disabled: boolean;
}
const n = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const rec = (v: unknown): Rec => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : {});

/* ------------------------------ Preturi si procente ------------------------------ */
function SimpleTab({ c }: { c: FormCtx }) {
  const t = useTranslations('Quoting.rulesPage');
  const tf = useTranslations('Quoting.rulesPage.f');
  const bad = t('badNumber');
  const markup = rec(c.get('simple', 'markup'));
  const setMarkup = (k: string, pct: number | null) => c.set('simple', 'markup', { ...markup, [k]: percentToFrac(pct ?? 0) });
  const labourB = rec(c.get('labour', 'labourB'));
  const bPercent = rec(labourB.percent);
  const setB = (patch: Rec) => c.set('labour', 'labourB', { percent: { ...bPercent }, excludeWaste: Boolean(labourB.excludeWaste), minPerPiece: n(labourB.minPerPiece) ?? 0, minPerCabinet: n(labourB.minPerCabinet) ?? 0, ...patch });
  const pricedBy = c.get('labour', 'labourPricedBy') === 'B' ? 'B' : 'A';
  const install = rec(c.get('installationTransport', 'install'));
  const method = typeof install.method === 'string' ? install.method : 'NONE';
  const setInstall = (next: Rec | null) => c.set('installationTransport', 'install', next);
  const discount = rec(c.get('simple', 'defaultDiscount'));
  const discountTip = discount.tip === 'valoare' ? 'valoare' : 'procent';
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <SettingsCard title={t('cards.markup')} testId="rules-markup">
        {/* markup.base nu intra in pret in motorul v2 (in aplicatia veche era doar rezerva categoriilor): nu se arata, ramane salvat neatins */}
        {(['materials', 'hardware', 'labour'] as const).map((k) => (
          <NumberSetting key={k} label={tf(`markup.${k}`)} value={fracToPercent(markup[k])} max={1000} suffix="%" disabled={c.disabled} invalidText={bad} onChange={(v) => setMarkup(k, v)} testId={`rules-markup-${k}`} />
        ))}
      </SettingsCard>

      <SettingsCard title={t('cards.taxes')}>
        <NumberSetting label={tf('vatRate')} value={fracToPercent(c.get('simple', 'vatRate'))} max={100} suffix="%" disabled={c.disabled} invalidText={bad} onChange={(v) => c.set('simple', 'vatRate', percentToFrac(v ?? 0))} testId="rules-vat" />
        <NumberSetting label={tf('roundingStep')} hint={tf('roundingStepHint')} value={n(c.get('simple', 'roundingStep'))} max={1000} suffix="lei" disabled={c.disabled} invalidText={bad} onChange={(v) => c.set('simple', 'roundingStep', v ?? 0)} />
        <SelectSetting
          label={tf('discountTip')}
          value={discountTip}
          disabled={c.disabled}
          options={[
            { value: 'procent', label: tf('discountPercent') },
            { value: 'valoare', label: tf('discountValue') },
          ]}
          onChange={(v) => {
            const val = n(discount.value) ?? 0;
            c.set('simple', 'defaultDiscount', val > 0 ? { tip: v, value: v === 'procent' ? Math.min(val, 100) : val } : null);
          }}
        />
        <NumberSetting
          label={tf('defaultDiscount')}
          hint={tf('defaultDiscountHint')}
          value={n(discount.value) ?? 0}
          max={discountTip === 'procent' ? 100 : 10_000_000}
          suffix={discountTip === 'procent' ? '%' : 'lei'}
          disabled={c.disabled}
          invalidText={bad}
          onChange={(v) => c.set('simple', 'defaultDiscount', v && v > 0 ? { tip: discountTip, value: v } : null)}
          testId="rules-discount"
        />
      </SettingsCard>

      <SettingsCard title={t('cards.labour')} testId="rules-labour">
        <SelectSetting
          label={tf('labourPricedBy')}
          hint={tf('labourPricedByHint')}
          value={pricedBy}
          disabled={c.disabled}
          options={[
            { value: 'A', label: tf('labourA') },
            { value: 'B', label: tf('labourB') },
          ]}
          onChange={(v) => c.set('labour', 'labourPricedBy', v)}
          testId="rules-priced-by"
        />
        <NumberSetting
          label={tf('labourRateValue')}
          hint={tf('labourRateHint')}
          value={n(c.get('simple', 'labourRateValue'))}
          nullable
          max={100_000}
          disabled={c.disabled}
          invalidText={bad}
          onChange={(v) => c.set('simple', 'labourRateValue', v)}
          testId="rules-labour-rate"
        />
        <SelectSetting
          label={tf('labourRateCurrency')}
          value={c.get('simple', 'labourRateCurrency') === 'EUR' ? 'EUR' : 'RON'}
          disabled={c.disabled}
          options={[
            { value: 'RON', label: 'RON' },
            { value: 'EUR', label: 'EUR' },
          ]}
          onChange={(v) => c.set('simple', 'labourRateCurrency', v)}
        />
      </SettingsCard>

      <SettingsCard title={t('cards.labourB')} testId="rules-labour-b">
        <p className="py-1.5 text-meta text-muted-foreground">{tf(pricedBy === 'B' ? 'labourBActive' : 'labourBInactive')}</p>
        {LABOUR_B_CATEGORY_KEYS.map((k) => (
          <NumberSetting
            key={k}
            label={tf(`labourBCat.${k}`)}
            value={fracToPercent(bPercent[k])}
            max={2000}
            suffix="%"
            disabled={c.disabled}
            invalidText={bad}
            onChange={(v) => setB({ percent: { ...bPercent, [k]: percentToFrac(v ?? 0) } })}
            testId={`rules-b-${k}`}
          />
        ))}
        <NumberSetting label={tf('minPerPiece')} value={n(labourB.minPerPiece) ?? 0} suffix="lei" disabled={c.disabled} invalidText={bad} onChange={(v) => setB({ minPerPiece: v ?? 0 })} />
        <NumberSetting label={tf('minPerCabinet')} value={n(labourB.minPerCabinet) ?? 0} suffix="lei" disabled={c.disabled} invalidText={bad} onChange={(v) => setB({ minPerCabinet: v ?? 0 })} />
        <CheckSetting label={tf('excludeWaste')} checked={Boolean(labourB.excludeWaste)} disabled={c.disabled} onChange={(v) => setB({ excludeWaste: v })} />
      </SettingsCard>

      <SettingsCard title={t('cards.install')} testId="rules-install">
        <p className="py-1.5 text-meta text-muted-foreground">{tf('installHint')}</p>
        <SelectSetting
          label={tf('installMethod')}
          value={method}
          disabled={c.disabled}
          options={['NONE', 'PERCENT', 'PER_CABINET', 'PER_ML', 'HOURS'].map((m) => ({ value: m, label: tf(`installMethods.${m}`) }))}
          onChange={(m) => setInstall(m === 'NONE' ? null : m === 'PERCENT' ? { method: m, percent: 0 } : m === 'PER_CABINET' ? { method: m, perCabinet: 0 } : m === 'PER_ML' ? { method: m, perMl: 0 } : { method: m, people: 1, hours: 0 })}
          testId="rules-install-method"
        />
        {method === 'PERCENT' && (
          <NumberSetting label={tf('installPercent')} value={fracToPercent(install.percent) ?? 0} max={100} suffix="%" disabled={c.disabled} invalidText={bad} onChange={(v) => setInstall({ ...install, percent: percentToFrac(v ?? 0) })} testId="rules-install-value" />
        )}
        {method === 'PER_CABINET' && (
          <NumberSetting label={tf('installPerCabinet')} value={n(install.perCabinet) ?? 0} suffix="lei" disabled={c.disabled} invalidText={bad} onChange={(v) => setInstall({ ...install, perCabinet: v ?? 0 })} testId="rules-install-value" />
        )}
        {method === 'PER_ML' && (
          <NumberSetting label={tf('installPerMl')} value={n(install.perMl) ?? 0} suffix="lei" disabled={c.disabled} invalidText={bad} onChange={(v) => setInstall({ ...install, perMl: v ?? 0 })} testId="rules-install-value" />
        )}
        {method === 'HOURS' && (
          <>
            <NumberSetting label={tf('installPeople')} value={n(install.people) ?? 1} min={1} max={50} disabled={c.disabled} invalidText={bad} onChange={(v) => setInstall({ ...install, people: Math.round(v ?? 1) })} />
            <NumberSetting label={tf('installHours')} value={n(install.hours) ?? 0} max={10_000} suffix="h" disabled={c.disabled} invalidText={bad} onChange={(v) => setInstall({ ...install, hours: v ?? 0 })} />
          </>
        )}
        <NumberSetting label={tf('transport')} value={n(c.get('installationTransport', 'transport')) ?? 0} suffix="lei" disabled={c.disabled} invalidText={bad} onChange={(v) => c.set('installationTransport', 'transport', v ?? 0)} testId="rules-transport" />
      </SettingsCard>
    </div>
  );
}

/* ------------------------------ Avansat ------------------------------ */
const MM_KEYS = [
  'sheetThicknessMm', 'frontGapMm', 'stackedGapMm', 'drawerBoxHeightMm', 'drawerDepthClearanceMm', 'corniceBandMm', 'slidingMedianReductionMm',
  'compartmentMaxMm', 'plinthHeightMm', 'drawerHeightUnderDoorsMm', 'endPanelExtraMm', 'fillerMaxMm',
] as const;
const CUT_KEYS = ['defaultSheetLengthMm', 'nestingMarginMm', 'kerfMm', 'minOffcutMm'] as const;

function AdvancedTab({ c, canEdit }: { c: FormCtx; canEdit: boolean }) {
  const t = useTranslations('Quoting.rulesPage');
  const tf = useTranslations('Quoting.rulesPage.f');
  const bad = t('badNumber');
  const team = rec(c.get('labour', 'team'));
  // echipa se scrie intreaga (schema cere toate cele trei campuri)
  const teamWith = (patch: Rec) => ({ people: n(team.people) ?? 2, hoursPerDay: n(team.hoursPerDay) ?? 8, efficiency: n(team.efficiency) ?? 1, ...patch });
  const services = Array.isArray(c.get('labour', 'purchasedServices')) ? (c.get('labour', 'purchasedServices') as string[]) : [];
  const header = rec(c.get('document', 'header'));
  const setHeader = (k: string, v: string) => c.set('document', 'header', { ...header, [k]: v.trim() ? v : null });
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <SettingsCard title={t('cards.dimensions')}>
        {MM_KEYS.map((k) => (
          <NumberSetting key={k} label={tf(`adv.${k}`)} value={n(c.get('advanced', k))} min={k === 'drawerHeightUnderDoorsMm' ? 60 : 0} max={20_000} suffix="mm" disabled={c.disabled} invalidText={bad} onChange={(v) => c.set('advanced', k, v ?? 0)} />
        ))}
        <NumberSetting label={tf('adv.plinthHeightKitchenMm')} hint={tf('emptyIsDefault')} value={n(c.get('advanced', 'plinthHeightKitchenMm'))} nullable max={20_000} suffix="mm" disabled={c.disabled} invalidText={bad} onChange={(v) => c.set('advanced', 'plinthHeightKitchenMm', v)} />
        <TextSetting label={tf('adv.plinthOtherRooms')} hint={tf('plinthOtherRoomsHint')} value={String(c.get('advanced', 'plinthOtherRooms') ?? '')} maxLength={40} disabled={c.disabled} onChange={(v) => c.set('advanced', 'plinthOtherRooms', v)} width="w-40" />
        <SelectSetting label={tf('adv.joinery')} value={c.get('advanced', 'joinery') === 'demontabil' ? 'demontabil' : 'confirmat'} disabled={c.disabled} options={[{ value: 'confirmat', label: tf('joinery.confirmat') }, { value: 'demontabil', label: tf('joinery.demontabil') }]} onChange={(v) => c.set('advanced', 'joinery', v)} />
        <HingesSetting c={c} />
      </SettingsCard>

      <SettingsCard title={t('cards.materials')}>
        <SelectSetting label={tf('adv.sheetPricing')} value={c.get('advanced', 'sheetPricing') === 'placiIntregi' ? 'placiIntregi' : 'procent'} disabled={c.disabled} options={[{ value: 'procent', label: tf('sheetPricing.procent') }, { value: 'placiIntregi', label: tf('sheetPricing.placiIntregi') }]} onChange={(v) => c.set('advanced', 'sheetPricing', v)} />
        {(['wasteSheet', 'wasteEdge'] as const).map((k) => (
          <NumberSetting key={k} label={tf(`adv.${k}`)} value={fracToPercent(c.get('advanced', k))} max={500} suffix="%" disabled={c.disabled} invalidText={bad} onChange={(v) => c.set('advanced', k, percentToFrac(v ?? 0))} />
        ))}
        {(['targetRatioPal', 'targetRatioMdf'] as const).map((k) => (
          <NumberSetting key={k} label={tf(`adv.${k}`)} value={fracToPercent(c.get('advanced', k))} max={1000} suffix="%" disabled={c.disabled} invalidText={bad} onChange={(v) => c.set('advanced', k, percentToFrac(v ?? 0))} />
        ))}
        {(['glassPriceSet', 'glassPriceFallback'] as const).map((k) => (
          <NumberSetting key={k} label={tf(`adv.${k}`)} value={n(c.get('advanced', k))} suffix="lei" disabled={c.disabled} invalidText={bad} onChange={(v) => c.set('advanced', k, v ?? 0)} />
        ))}
        <CheckSetting label={tf('adv.worktopRails')} checked={Boolean(c.get('advanced', 'worktopRails'))} disabled={c.disabled} onChange={(v) => c.set('advanced', 'worktopRails', v)} />
        <CheckSetting label={tf('adv.worktopWholeSheet')} checked={Boolean(c.get('advanced', 'worktopWholeSheet'))} disabled={c.disabled} onChange={(v) => c.set('advanced', 'worktopWholeSheet', v)} />
        <ListSetting label={tf('adv.ballSlideLengths')} value={c.get('advanced', 'ballSlideLengths')} disabled={c.disabled} invalidText={bad} onChange={(v) => c.set('advanced', 'ballSlideLengths', v)} />
        <ListSetting label={tf('adv.boxSystemLengths')} value={c.get('advanced', 'boxSystemLengths')} disabled={c.disabled} invalidText={bad} onChange={(v) => c.set('advanced', 'boxSystemLengths', v)} />
        <NumberSetting label={tf('adv.stalePriceDays')} value={n(c.get('advanced', 'stalePriceDays'))} min={1} max={3650} suffix={tf('days')} disabled={c.disabled} invalidText={bad} onChange={(v) => c.set('advanced', 'stalePriceDays', Math.round(v ?? 90))} testId="rules-stale-days" />
        {CUT_KEYS.map((k) => (
          <NumberSetting key={k} label={tf(`adv.${k}`)} value={n(c.get('advanced', k))} max={20_000} suffix="mm" disabled={c.disabled} invalidText={bad} onChange={(v) => c.set('advanced', k, v ?? 0)} />
        ))}
      </SettingsCard>

      <SettingsCard title={t('cards.hours')}>
        <SelectSetting label={tf('labourMode')} value={c.get('labour', 'labourMode') === 'operatii' ? 'operatii' : 'corp'} disabled={c.disabled} options={[{ value: 'corp', label: tf('labourModes.corp') }, { value: 'operatii', label: tf('labourModes.operatii') }]} onChange={(v) => c.set('labour', 'labourMode', v)} />
        <NumberSetting label={tf('adv.baseHoursFallback')} value={n(c.get('advanced', 'baseHoursFallback'))} max={1000} suffix="h" disabled={c.disabled} invalidText={bad} onChange={(v) => c.set('advanced', 'baseHoursFallback', v ?? 0)} />
        <RecordSetting label={tf('adv.baseHours')} value={c.get('advanced', 'baseHours')} max={1000} disabled={c.disabled} invalidText={t('badRecord')} onChange={(v) => c.set('advanced', 'baseHours', v)} />
        <RecordSetting label={tf('adv.hourIncrements')} value={c.get('advanced', 'hourIncrements')} max={1000} disabled={c.disabled} invalidText={t('badRecord')} onChange={(v) => c.set('advanced', 'hourIncrements', v)} />
        <RecordSetting label={tf('opMinutes')} value={c.get('labour', 'opMinutes')} max={10_000} disabled={c.disabled} invalidText={t('badRecord')} onChange={(v) => c.set('labour', 'opMinutes', v)} />
        <RecordSetting label={tf('activityRates')} hint={tf('emptyIsDefault')} value={c.get('labour', 'activityRates')} nullable max={100_000} disabled={c.disabled} invalidText={t('badRecord')} onChange={(v) => c.set('labour', 'activityRates', v)} />
        <FieldRow label={tf('purchasedServices')}>
          <div className="flex flex-col items-end gap-1">
            {(['CUTTING', 'EDGE_BANDING'] as const).map((s) => (
              <label key={s} className="flex items-center gap-2 text-ui">
                {tf(`services.${s}`)}
                <input type="checkbox" className="size-4 accent-walnut" disabled={c.disabled} checked={services.includes(s)} onChange={(e) => c.set('labour', 'purchasedServices', e.target.checked ? [...services.filter((x) => x !== s), s] : services.filter((x) => x !== s))} />
              </label>
            ))}
          </div>
        </FieldRow>
      </SettingsCard>

      <SettingsCard title={t('cards.schedule')}>
        <NumberSetting label={tf('teamPeople')} value={n(team.people) ?? 2} min={1} max={100} disabled={c.disabled} invalidText={bad} onChange={(v) => c.set('labour', 'team', teamWith({ people: Math.round(v ?? 1) }))} />
        <NumberSetting label={tf('teamHours')} value={n(team.hoursPerDay) ?? 8} max={24} suffix="h" disabled={c.disabled} invalidText={bad} onChange={(v) => c.set('labour', 'team', teamWith({ hoursPerDay: v ?? 0 }))} />
        <NumberSetting label={tf('teamEfficiency')} value={fracToPercent(team.efficiency ?? 1)} max={200} suffix="%" disabled={c.disabled} invalidText={bad} onChange={(v) => c.set('labour', 'team', teamWith({ efficiency: percentToFrac(v ?? 100) }))} />
        <NumberSetting label={tf('adv.workshopHoursPerDay')} value={n(c.get('advanced', 'workshopHoursPerDay'))} min={1} max={1200} suffix="h" disabled={c.disabled} invalidText={bad} onChange={(v) => c.set('advanced', 'workshopHoursPerDay', v ?? 16)} />
        <NumberSetting label={tf('adv.minWorkDays')} value={n(c.get('advanced', 'minWorkDays'))} max={365} suffix={tf('days')} disabled={c.disabled} invalidText={bad} onChange={(v) => c.set('advanced', 'minWorkDays', Math.round(v ?? 0))} />
        <NumberSetting label={tf('adv.supplyDays')} value={n(c.get('advanced', 'supplyDays'))} max={365} suffix={tf('days')} disabled={c.disabled} invalidText={bad} onChange={(v) => c.set('advanced', 'supplyDays', Math.round(v ?? 0))} />
        <HolidaysSetting c={c} />
      </SettingsCard>

      <SettingsCard title={t('cards.document')} testId="rules-document">
        <TextSetting label={tf('numberPrefix')} hint={tf('numberPrefixHint')} value={String(c.get('document', 'numberPrefix') ?? 'OF-')} maxLength={12} disabled={c.disabled} onChange={(v) => c.set('document', 'numberPrefix', v)} width="w-32" testId="rules-prefix" />
        <NumberSetting label={tf('validityDays')} hint={tf('emptyIsNone')} value={n(c.get('document', 'validityDays'))} nullable min={1} max={365} suffix={tf('days')} disabled={c.disabled} invalidText={bad} onChange={(v) => c.set('document', 'validityDays', v == null ? null : Math.round(v))} testId="rules-validity" />
        <NumberSetting label={tf('advancePercent')} hint={tf('emptyIsNone')} value={fracToPercent(c.get('document', 'advancePercent'))} nullable max={100} suffix="%" disabled={c.disabled} invalidText={bad} onChange={(v) => c.set('document', 'advancePercent', v == null ? null : percentToFrac(v))} testId="rules-advance" />
        <TermsSetting c={c} />
        {(['slogan', 'phone', 'email', 'address'] as const).map((k) => (
          <TextSetting key={k} label={tf(`header.${k}`)} value={String(header[k] ?? '')} maxLength={k === 'phone' ? 40 : k === 'email' ? 254 : k === 'address' ? 300 : 200} disabled={c.disabled} onChange={(v) => setHeader(k, v)} />
        ))}
      </SettingsCard>

      <RecipesCard canEdit={canEdit} />
    </div>
  );
}

// textul se pastreaza local cat timp e invalid; o valoare valida se scrie in formular
function useTextField<T>(initial: string, parse: (s: string) => T | undefined, onValid: (v: T) => void) {
  const [text, setText] = useState(initial);
  const [bad, setBad] = useState(false);
  useReportInvalid(bad);
  return {
    text,
    bad,
    onChange: (s: string) => {
      setText(s);
      const v = parse(s);
      setBad(v === undefined);
      if (v !== undefined) onValid(v);
    },
  };
}

function FieldError({ id, text }: { id: string; text: string }) {
  return (
    <span id={id} role="alert" className="col-span-2 text-meta text-crimson">
      {text}
    </span>
  );
}

export function parseNumberList(s: string): number[] | undefined {
  const parts = s.split(/[;\s]+/).map((x) => x.trim()).filter(Boolean);
  const out: number[] = [];
  for (const p of parts) {
    const v = Number(p.replace(',', '.'));
    if (!Number.isFinite(v) || v < 0 || v > 20_000) return undefined;
    out.push(v);
  }
  return out.length <= 50 ? out : undefined;
}

function ListSetting({ label, value, disabled, invalidText, onChange }: { label: ReactNode; value: unknown; disabled: boolean; invalidText: string; onChange: (v: number[]) => void }) {
  const id = useId();
  const f = useTextField((Array.isArray(value) ? value : []).join('; '), parseNumberList, onChange);
  return (
    <FieldRow label={label} htmlFor={id}>
      <input id={id} value={f.text} disabled={disabled} aria-invalid={f.bad || undefined} onChange={(e) => f.onChange(e.target.value)} className={cn('h-8 w-56 rounded-md border border-input bg-surface px-2 text-right text-ui disabled:opacity-60', f.bad && 'border-crimson')} />
      {f.bad && <FieldError id={`${id}-e`} text={invalidText} />}
    </FieldRow>
  );
}

// „cheie = numar” pe linii (orele de baza pe tip, minutele pe operatie)
export function parseRecord(s: string, max: number): Record<string, number> | undefined {
  const out: Record<string, number> = {};
  for (const line of s.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const m = /^\s*([^=]{1,64}?)\s*=\s*(-?\d+(?:[.,]\d+)?)\s*$/.exec(line);
    if (!m) return undefined;
    const v = Number(m[2]!.replace(',', '.'));
    if (!(v >= 0 && v <= max)) return undefined;
    out[m[1]!] = v;
  }
  return out;
}
export const recordToText = (v: unknown): string =>
  Object.entries(rec(v))
    .map(([k, x]) => `${k} = ${x}`)
    .join('\n');

function RecordSetting({ label, hint, value, max, nullable, disabled, invalidText, onChange }: { label: ReactNode; hint?: ReactNode; value: unknown; max: number; nullable?: boolean; disabled: boolean; invalidText: string; onChange: (v: Record<string, number> | null) => void }) {
  const id = useId();
  const f = useTextField(recordToText(value), (s) => (nullable && !s.trim() ? null : parseRecord(s, max)), onChange);
  return (
    <div className="space-y-1 py-1.5">
      <label htmlFor={id} className="text-ui">
        {label}
        {hint && <span className="block text-meta text-muted-foreground">{hint}</span>}
      </label>
      <Textarea id={id} value={f.text} rows={4} disabled={disabled} aria-invalid={f.bad || undefined} onChange={(e) => f.onChange(e.target.value)} className={cn('font-mono text-meta', f.bad && 'border-crimson')} />
      {f.bad && (
        <span role="alert" className="text-meta text-crimson">
          {invalidText}
        </span>
      )}
    </div>
  );
}

// balamalele pe inaltime: „inaltimea maxima (mm) = balamale”; „* = n” pentru ce trece de ultimul prag
export function parseHinges(s: string): { maxHeightMm: number | null; hinges: number }[] | undefined {
  const out: { maxHeightMm: number | null; hinges: number }[] = [];
  for (const line of s.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const m = /^\s*(\*|\d+(?:[.,]\d+)?)\s*=\s*(\d+)\s*$/.exec(line);
    if (!m) return undefined;
    const h = Number(m[2]);
    if (h > 20) return undefined;
    out.push({ maxHeightMm: m[1] === '*' ? null : Number(m[1]!.replace(',', '.')), hinges: h });
  }
  return out.length >= 1 && out.length <= 20 ? out : undefined;
}

function HingesSetting({ c }: { c: FormCtx }) {
  const t = useTranslations('Quoting.rulesPage');
  const tf = useTranslations('Quoting.rulesPage.f');
  const id = useId();
  const cur = (Array.isArray(c.get('advanced', 'hingesByHeight')) ? c.get('advanced', 'hingesByHeight') : []) as { maxHeightMm: number | null; hinges: number }[];
  const f = useTextField(cur.map((r) => `${r.maxHeightMm ?? '*'} = ${r.hinges}`).join('\n'), parseHinges, (v) => c.set('advanced', 'hingesByHeight', v));
  return (
    <div className="space-y-1 py-1.5">
      <label htmlFor={id} className="text-ui">
        {tf('adv.hingesByHeight')}
        <span className="block text-meta text-muted-foreground">{tf('hingesHint')}</span>
      </label>
      <Textarea id={id} value={f.text} rows={4} disabled={c.disabled} aria-invalid={f.bad || undefined} onChange={(e) => f.onChange(e.target.value)} className={cn('font-mono text-meta', f.bad && 'border-crimson')} />
      {f.bad && (
        <span role="alert" className="text-meta text-crimson">
          {t('badRecord')}
        </span>
      )}
    </div>
  );
}

export function parseHolidays(s: string): string[] | null | undefined {
  const lines = s.split(/[\r\n,;]+/).map((x) => x.trim()).filter(Boolean);
  if (!lines.length) return null;
  if (lines.length > 400 || lines.some((d) => !/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(`${d}T00:00:00Z`)))) return undefined;
  return lines;
}

function HolidaysSetting({ c }: { c: FormCtx }) {
  const t = useTranslations('Quoting.rulesPage');
  const tf = useTranslations('Quoting.rulesPage.f');
  const id = useId();
  const cur = c.get('advanced', 'holidays');
  const f = useTextField((Array.isArray(cur) ? cur : []).join('\n'), parseHolidays, (v) => c.set('advanced', 'holidays', v));
  return (
    <div className="space-y-1 py-1.5">
      <label htmlFor={id} className="text-ui">
        {tf('adv.holidays')}
        <span className="block text-meta text-muted-foreground">{tf('holidaysHint')}</span>
      </label>
      <Textarea id={id} value={f.text} rows={3} disabled={c.disabled} aria-invalid={f.bad || undefined} onChange={(e) => f.onChange(e.target.value)} className={cn('font-mono text-meta', f.bad && 'border-crimson')} />
      {f.bad && (
        <span role="alert" className="text-meta text-crimson">
          {t('badDates')}
        </span>
      )}
    </div>
  );
}

function TermsSetting({ c }: { c: FormCtx }) {
  const tf = useTranslations('Quoting.rulesPage.f');
  const id = useId();
  const v = c.get('document', 'terms');
  return (
    <div className="space-y-1 py-1.5">
      <label htmlFor={id} className="text-ui">
        {tf('terms')}
        <span className="block text-meta text-muted-foreground">{tf('termsHint')}</span>
      </label>
      <Textarea id={id} value={typeof v === 'string' ? v : ''} rows={4} maxLength={5000} disabled={c.disabled} onChange={(e) => c.set('document', 'terms', e.target.value.trim() ? e.target.value : null)} data-testid="rules-terms" />
    </div>
  );
}

/* ------------------------------ retetele firmei ------------------------------ */
function RecipesCard({ canEdit }: { canEdit: boolean }) {
  const t = useTranslations('Quoting.rulesPage.recipes');
  const recipes = useQuotingRecipes();
  const [open, setOpen] = useState<string | null>(null);
  const list = useMemo(() => [...(recipes.data?.recipes ?? [])].sort((a, b) => a.code.localeCompare(b.code)), [recipes.data]);
  return (
    <section className="rounded-xl border border-border bg-surface p-4 lg:col-span-2" data-testid="rules-recipes">
      <h2 className="text-sm font-semibold">{t('title')}</h2>
      <p className="mb-2 text-meta text-muted-foreground">{t('hint')}</p>
      <QueryState pending={recipes.isPending} error={recipes.data ? null : recipes.error} onRetry={() => void recipes.refetch()} skeleton={<SkeletonList rows={3} />}>
        <div className="divide-y divide-border">
          {list.map((r) => (
            <div key={`${r.recipeSet}:${r.code}`} className="py-1.5">
              <div className="flex items-center gap-2">
                <span className="font-mono text-meta">{r.code}</span>
                <span className="text-meta text-muted-foreground">{r.appliesTo}</span>
                {r.overridden && <Badge tone="walnut">{t('overridden')}</Badge>}
                <span className="text-meta text-muted-foreground">{t('lines', { n: r.lines.length })}</span>
                <Button type="button" size="sm" variant="ghost" className="ml-auto h-7 px-2" onClick={() => setOpen(open === r.code ? null : r.code)} data-testid={`recipe-open-${r.code}`}>
                  {open === r.code ? t('close') : canEdit ? t('edit') : t('view')}
                </Button>
              </div>
              {open === r.code && <RecipeEditor recipe={r} canEdit={canEdit} onDone={() => setOpen(null)} />}
            </div>
          ))}
        </div>
      </QueryState>
    </section>
  );
}

function RecipeEditor({ recipe, canEdit, onDone }: { recipe: QuotingRecipeDto; canEdit: boolean; onDone: () => void }) {
  const t = useTranslations('Quoting.rulesPage.recipes');
  const errText = useQuotingErrorText();
  const save = useSaveRecipe();
  const reset = useResetRecipe();
  const [text, setText] = useState(JSON.stringify(recipe.lines, null, 2));
  const [error, setError] = useState<string | null>(null);
  const busy = save.isPending || reset.isPending;
  const onSave = () => {
    let lines: unknown;
    try {
      lines = JSON.parse(text);
    } catch {
      setError(t('badJson'));
      return;
    }
    if (!Array.isArray(lines)) {
      setError(t('badJson'));
      return;
    }
    save.mutate({ code: recipe.code, appliesTo: recipe.appliesTo, recipeSet: recipe.recipeSet, lines, isActive: true }, { onSuccess: onDone, onError: (e) => setError(errText(e)) });
  };
  return (
    <div className="mt-2 space-y-2">
      <Textarea value={text} rows={10} readOnly={!canEdit} onChange={(e) => setText(e.target.value)} className="font-mono text-meta" aria-label={t('linesLabel', { code: recipe.code })} data-testid={`recipe-text-${recipe.code}`} />
      {error && (
        <p role="alert" className="text-meta text-crimson">
          {error}
        </p>
      )}
      {canEdit && (
        <div className="flex justify-end gap-2">
          {recipe.overridden && (
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => reset.mutate({ code: recipe.code, recipeSet: recipe.recipeSet }, { onSuccess: onDone, onError: (e) => setError(errText(e)) })}>
              {t('reset')}
            </Button>
          )}
          <Button type="button" size="sm" variant="walnut" disabled={busy} onClick={onSave} data-testid={`recipe-save-${recipe.code}`}>
            {t('save')}
          </Button>
        </div>
      )}
    </div>
  );
}

// cheile de sectiune folosite de pagina (pentru teste)
export const RULE_SECTIONS = QUOTING_RULE_SECTION_KEYS;
