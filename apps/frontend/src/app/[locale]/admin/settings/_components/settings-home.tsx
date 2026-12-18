'use client';

import { ArrowRight, Search } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { Link } from '@/i18n/routing';
import { alignedCard, alignedGrid } from '@/components/ui/action-card';
import type { AdminPlan, AdminThreshold } from '@/hooks/use-admin';
import { planDisplayName } from '@/lib/plan-label';
import { cn } from '@/lib/utils';
import { settingDef } from './setting-catalog';
import { useSettingText, type SectionId } from './settings-drafts';
import { SETTINGS_THEMES, foldText, settingAnchor, themeOfSection, type ThemeId } from './settings-themes';

// Prima pagina a Setarilor (design 2026-12-18): cautare peste toate valorile, scurtaturi si cate un
// cartonas pe tema, cu valorile de acum la vedere. Nimic nu se editeaza aici: un clic duce la tema.
export interface SettingsHomeProps {
  listed: { key: string; value: string; section: SectionId }[];
  plans: AdminPlan[] | undefined;
  thresholds: AdminThreshold[] | undefined;
  /** sectiunile care apar (o tema fara nicio sectiune vizibila nu are cartonas) */
  sections: readonly SectionId[];
  pendingIn: (section: SectionId) => number;
  fiscalReady: boolean | null;
}

const SHORTCUTS: { key: string; href: string }[] = [
  { key: 'eur_ron_rate', href: `#${settingAnchor('eur_ron_rate')}` },
  { key: 'plans', href: '#plans' },
  { key: 'credit_value_ron', href: `#${settingAnchor('credit_value_ron')}` },
  { key: 'trial_duration_days', href: `#${settingAnchor('trial_duration_days')}` },
  { key: 'fiscal', href: '#fiscal' },
];

export function SettingsHome({ listed, plans, thresholds, sections, pendingIn, fiscalReady }: SettingsHomeProps) {
  const t = useTranslations('Admin.settings');
  const locale = useLocale();
  const text = useSettingText();
  const [query, setQuery] = useState('');

  const byKey = useMemo(() => new Map(listed.map((s) => [s.key, s.value])), [listed]);
  const themeTitle = (id: ThemeId) => t(`themes.${id}.title`);
  const sectionTitle = (id: SectionId) => t(`sections.${id}.title`);

  // valoarea de acum, cu unitate / eticheta de optiune (aceleasi texte ca pe randul setarii)
  const shownValue = (key: string, value: string): string => {
    const spec = settingDef(key)?.spec;
    if (!spec) return text.shown(value);
    switch (spec.kind) {
      case 'int':
      case 'decimal':
        return value.trim() === '' ? text.shown(value) : `${value} ${text.unit(spec.unit)}`;
      case 'bool':
        return text.onOff(value === 'true');
      case 'enum':
        return text.option(key, value);
      case 'plan': {
        const plan = plans?.find((p) => p.code === value);
        return plan ? planDisplayName(plan, locale) : text.shown(value);
      }
      default:
        return text.shown(value);
    }
  };

  // cautare: setari (nume, explicatie, cheie) + sectiunile fara chei (planuri, pachete, praguri, date fiscale)
  const folded = foldText(query.trim());
  const results = useMemo(() => {
    if (!folded) return [];
    const settingHits = listed
      .filter((s) => foldText(`${text.label(s.key)} ${text.help(s.key) ?? ''} ${s.key}`).includes(folded))
      .map((s) => ({
        id: s.key,
        label: text.label(s.key),
        where: `${themeTitle(themeOfSection(s.section))} · ${sectionTitle(s.section)}`,
        value: shownValue(s.key, s.value),
        href: `#${settingAnchor(s.key)}`,
      }));
    const sectionHits = sections
      .filter((id) => foldText(`${sectionTitle(id)} ${t.has(`sections.${id}.description`) ? t(`sections.${id}.description`) : ''}`).includes(folded))
      .map((id) => ({ id: `section-${id}`, label: sectionTitle(id), where: themeTitle(themeOfSection(id)), value: '', href: `#${id}` }));
    return [...sectionHits, ...settingHits].slice(0, 12);
    // textele (t/text) sunt stabile pentru o limba data
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folded, listed, sections, plans]);

  // cartonasele: cate o tema care are macar o sectiune vizibila
  const themes = SETTINGS_THEMES.filter((th) => th.sections.some((s) => sections.includes(s)));

  const glanceRows = (id: ThemeId): { k: string; v: string }[] => {
    const theme = SETTINGS_THEMES.find((th) => th.id === id);
    const rows = (theme?.glance ?? [])
      .filter((key) => byKey.has(key))
      .map((key) => ({ k: text.label(key), v: shownValue(key, byKey.get(key) ?? '') }));
    if (id === 'subscriptions') {
      // un rand pe plan activ (pret pe luna si credite incluse); un rand lung ar iesi din cartonas
      const active = (plans ?? []).filter((p) => p.isActive);
      return active
        .map((p) => ({
          k: planDisplayName(p, locale),
          v: `${p.priceRon} ${text.unit('ron')} · ${p.includedCredits} ${text.unit('credits')}`,
        }))
        .slice(0, 3);
    }
    if (id === 'sizing') {
      for (const th of [...(thresholds ?? [])].sort((a, b) => a.minScore - b.minScore)) {
        rows.push({
          k: t('home.thresholdsGlance', { size: th.size }),
          v: th.maxScore === null ? `${th.minScore}+` : t('home.thresholdRange', { min: th.minScore, max: th.maxScore }),
        });
      }
    }
    return rows.slice(0, 3);
  };

  const badge = (id: ThemeId): { label: string; tone: 'amber' | 'sage' | 'plain' } => {
    const theme = SETTINGS_THEMES.find((th) => th.id === id);
    const pending = (theme?.sections ?? []).reduce((n, s) => n + pendingIn(s), 0);
    if (pending > 0) return { label: t('home.pending', { count: pending }), tone: 'amber' };
    if (id === 'money' && fiscalReady !== null) {
      return fiscalReady ? { label: t('home.complete'), tone: 'sage' } : { label: t('home.incomplete'), tone: 'amber' };
    }
    if (id === 'tools') return { label: t('home.noEffect'), tone: 'plain' };
    if (id === 'subscriptions' && plans) return { label: t('home.plans', { count: plans.length }), tone: 'plain' };
    // pragurile S / M / L nu sunt chei din system_settings: numaram pragurile
    if (id === 'sizing') return { label: t('home.values', { count: thresholds?.length ?? 0 }), tone: 'plain' };
    const count = listed.filter((s) => theme?.sections.includes(s.section)).length;
    return { label: t('home.values', { count }), tone: 'plain' };
  };

  const TONE = {
    amber: 'bg-amber-soft text-amber',
    sage: 'bg-sage-soft text-sage',
    plain: 'bg-surface-3 text-ink-2',
  } as const;

  return (
    <div className="flex flex-col gap-7">
      <section className="flex flex-col gap-3">
        <label className="flex h-14 items-center gap-3 rounded-xl border border-border-2 bg-surface px-4 text-muted-foreground focus-within:border-foreground focus-within:ring-2 focus-within:ring-foreground/5">
          <Search aria-hidden className="size-5 shrink-0" />
          <span className="sr-only">{t('home.searchLabel')}</span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('home.searchPlaceholder')}
            className="h-12 min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-muted-2"
          />
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-ui text-muted-foreground">{t('home.shortcuts')}:</span>
          {SHORTCUTS.filter((s) => byKey.has(s.key) || sections.includes(s.key as SectionId)).map((s) => (
            <a
              key={s.key}
              href={s.href}
              className="inline-flex min-h-9 items-center rounded-full border border-border bg-surface-2 px-3.5 text-sm text-ink-2 hover:bg-walnut-soft"
            >
              {byKey.has(s.key) ? text.label(s.key) : sectionTitle(s.key as SectionId)}
            </a>
          ))}
        </div>
      </section>

      {folded && (
        <section aria-label={t('home.results')} aria-live="polite" className="flex flex-col overflow-hidden rounded-xl border border-border bg-surface">
          {results.length === 0 ? (
            <p className="px-5 py-4 text-sm text-muted-foreground">{t('home.noResults', { query: query.trim() })}</p>
          ) : (
            results.map((r) => (
              <a key={r.id} href={r.href} className="flex items-center gap-4 border-b border-border px-5 py-3.5 last:border-b-0 hover:bg-surface-2">
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="font-medium">{r.label}</span>
                  <span className="text-ui text-muted-foreground">{r.where}</span>
                </span>
                {r.value && <span className="shrink-0 font-mono text-sm">{r.value}</span>}
                <ArrowRight aria-hidden className="size-4 shrink-0 text-walnut" />
              </a>
            ))
          )}
        </section>
      )}

      <section aria-label={t('home.themesNav')} className={alignedGrid}>
        {themes.map((th) => {
          const b = badge(th.id);
          const rows = glanceRows(th.id);
          return (
            <a
              key={th.id}
              href={`#${th.id}`}
              className={cn(alignedCard[3], 'group rounded-xl border border-border bg-surface p-5 shadow-sm transition-shadow hover:border-border-2 hover:shadow-md')}
            >
              <span className="flex flex-col gap-1">
                <span className="font-serif text-2xl leading-tight">{themeTitle(th.id)}</span>
                <span className="text-ui text-muted-foreground">{t(`themes.${th.id}.description`)}</span>
              </span>
              {/* randul ramane si fara valori: cardul are mereu trei linii, ca vecinii lui */}
              {rows.length === 0 ? (
                <span aria-hidden />
              ) : (
                <dl className="mt-3.5 flex flex-col self-start border-t border-border">
                  {rows.map((r) => (
                    <div key={r.k} className="flex justify-between gap-3 border-b border-border py-2">
                      <dt className="min-w-0 flex-1 text-ui text-ink-2">{r.k}</dt>
                      <dd className="max-w-[65%] text-right font-mono text-ui">{r.v}</dd>
                    </div>
                  ))}
                </dl>
              )}
              <span className="mt-3.5 flex items-center justify-between gap-3 self-end">
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-walnut group-hover:text-walnut-deep">
                  {t('home.open')}
                  <ArrowRight aria-hidden className="size-4" />
                </span>
                <span className={cn('shrink-0 whitespace-nowrap rounded-md px-2 py-1 text-meta font-semibold', TONE[b.tone])}>{b.label}</span>
              </span>
            </a>
          );
        })}
      </section>

      <p className="text-ui text-muted-foreground">
        {t('home.extraPages')}{' '}
        <Link href="/admin/sizing" className="text-walnut underline underline-offset-2 hover:text-walnut-deep">
          {t('weightsLink')}
        </Link>
      </p>
    </div>
  );
}
