'use client';

import { ArrowRight, Building2, ChevronRight, ClipboardList, FileCheck2, Gem, Ruler, Scale, Wallet, Wrench, type LucideIcon } from 'lucide-react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import type { AdminAiPackage, AdminPlan, AdminThreshold } from '@/hooks/use-admin';
import { planDisplayName } from '@/lib/plan-label';
import { Badge, Card, Pair, SearchInput, Tile, type Tone } from '../../_ui';
import { packsOnSale } from './ai-packs';
import { useSettingValue } from './setting-value';
import type { SectionId } from './settings-drafts';
import { SETTINGS_THEMES, foldText, settingAnchor, themeOfSection, type ThemeId } from './settings-themes';

// Prima pagina a Setarilor: cautare peste toate valorile, scurtaturi si cate un card pe tema, cu
// valorile de acum la vedere. Nimic nu se editeaza aici: un clic duce la tema.
export interface SettingsHomeProps {
  listed: { key: string; value: string; section: SectionId }[];
  plans: AdminPlan[] | undefined;
  aiPackages: AdminAiPackage[] | undefined;
  thresholds: AdminThreshold[] | undefined;
  /** sectiunile care apar (o tema fara nicio sectiune vizibila nu are card) */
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

const LOOK: Record<ThemeId, { icon: LucideIcon; tone: Tone }> = {
  money: { icon: Wallet, tone: 'green' },
  requests: { icon: ClipboardList, tone: 'blue' },
  offers: { icon: FileCheck2, tone: 'orange' },
  subscriptions: { icon: Gem, tone: 'purple' },
  firms: { icon: Building2, tone: 'green' },
  sizing: { icon: Ruler, tone: 'orange' },
  legal: { icon: Scale, tone: 'blue' },
  tools: { icon: Wrench, tone: '' },
};

// cautarea nu tine cont de diacritice, majuscule, puncte si spatii („1000” gaseste „1.000 lei”)
const squash = (s: string) => foldText(s).replace(/[. ]/g, '');

export function SettingsHome({ listed, plans, aiPackages, thresholds, sections, pendingIn, fiscalReady }: SettingsHomeProps) {
  const t = useTranslations('Admin.settings');
  const locale = useLocale();
  const format = useFormatter();
  const { text, shown, short, shortShown } = useSettingValue(plans);
  const [query, setQuery] = useState('');

  const byKey = useMemo(() => new Map(listed.map((s) => [s.key, s.value])), [listed]);
  const themeTitle = (id: ThemeId) => t(`themes.${id}.title`);
  const sectionTitle = (id: SectionId) => t(`sections.${id}.title`);
  // temele care au macar o sectiune vizibila
  const themes = SETTINGS_THEMES.filter((th) => th.sections.some((s) => sections.includes(s)));

  // mesajele AI: cate pachete sunt in vanzare sau „Oprite”
  const aiState = aiPackages && t('home.aiPacks.onSale', { count: packsOnSale(aiPackages) });

  // cel mult trei randuri pe card, valorile de acum; la abonamente, sub planuri, inca unul: mesajele AI
  const rowsOf = (id: ThemeId): [string, string][] => {
    if (id === 'subscriptions') {
      const own = (plans ?? [])
        .filter((p) => p.isActive)
        .slice(0, 3)
        .map((p): [string, string] => [
          planDisplayName(p, locale),
          `${format.number(p.priceRon)} ${text.unit('ron')} · ${format.number(p.includedCredits)} ${text.unit('credits')}`,
        ]);
      return aiState ? [...own, [t('home.aiPacks.name'), aiState]] : own;
    }
    if (id === 'sizing')
      return [...(thresholds ?? [])]
        .sort((a, b) => a.minScore - b.minScore)
        .map((th) => [
          t.has(`home.size.${th.size}`) ? t(`home.size.${th.size}`) : th.size,
          th.maxScore === null ? t('home.thresholdFrom', { min: th.minScore }) : t('home.thresholdRange', { min: th.minScore, max: th.maxScore }),
        ]);
    if (id === 'tools')
      return (['mail', 'errors'] as const).map((k) => [t(`home.tools.${k}`), t(`home.tools.${k}Note`)]);
    return (SETTINGS_THEMES.find((th) => th.id === id)?.glance ?? [])
      .filter((key) => byKey.has(key))
      .slice(0, 3)
      .map((key) => [short(key), shortShown(key, byKey.get(key) ?? '')]);
  };

  const badgeOf = (id: ThemeId, own: readonly SectionId[]): { label: string; tone: Tone; dot?: boolean } => {
    const pending = own.reduce((n, s) => n + pendingIn(s), 0);
    if (pending > 0) return { label: t('home.pending', { count: pending }), tone: 'orange' };
    if (id === 'money' && fiscalReady !== null)
      return fiscalReady ? { label: t('home.complete'), tone: 'green', dot: true } : { label: t('home.incomplete'), tone: 'orange', dot: true };
    if (id === 'tools') return { label: t('home.test'), tone: '' };
    if (id === 'subscriptions' && plans) return { label: t('home.plans', { count: plans.length }), tone: '' };
    // pragurile S / M / L nu sunt chei din system_settings: numaram pragurile
    const count = id === 'sizing' ? (thresholds?.length ?? 0) : listed.filter((s) => own.includes(s.section)).length;
    return { label: t('home.values', { count }), tone: '' };
  };

  // cautare: setari (nume, explicatie, valoare, cheie) + sectiunile fara chei (planuri, pachete, praguri, date fiscale)
  const wanted = squash(query);
  const sectionValue = (id: SectionId) => (id === 'aiPackages' ? (aiState ?? '') : '');
  const sectionWords = (id: SectionId) =>
    [sectionTitle(id), t.has(`sections.${id}.description`) ? t(`sections.${id}.description`) : '', id === 'fiscal' ? t('fiscal.summary') : '', sectionValue(id)].join(' ');
  const results = wanted
    ? [
        ...sections
          .filter((id) => squash(sectionWords(id)).includes(wanted))
          .map((id) => ({
            id: `section-${id}`,
            theme: themeOfSection(id),
            label: sectionTitle(id),
            where: themeTitle(themeOfSection(id)),
            value: sectionValue(id),
            href: `#${id}`,
          })),
        ...listed
          .filter((s) => squash(`${text.label(s.key)} ${text.help(s.key) ?? ''} ${shown(s.key, s.value)} ${s.key}`).includes(wanted))
          .map((s) => ({
            id: s.key,
            theme: themeOfSection(s.section),
            label: text.label(s.key),
            where: `${themeTitle(themeOfSection(s.section))} · ${sectionTitle(s.section)}`,
            value: shown(s.key, s.value),
            href: `#${settingAnchor(s.key)}`,
          })),
      ]
    : [];
  const visible = themes.filter(
    (th) =>
      !wanted ||
      results.some((r) => r.theme === th.id) ||
      squash([themeTitle(th.id), t(`themes.${th.id}.description`), ...rowsOf(th.id).flat()].join(' ')).includes(wanted),
  );

  return (
    <>
      <SearchInput label={t('home.searchPlaceholder')} value={query} onChange={(e) => setQuery(e.target.value)} />
      <div className="adm-flex adm-quick">
        <small>{t('home.shortcuts')}</small>
        {SHORTCUTS.filter((s) => byKey.has(s.key) || sections.includes(s.key as SectionId)).map((s) => (
          <a key={s.key} href={s.href} className="adm-tag">
            {t(`home.quick.${s.key}`)}
          </a>
        ))}
      </div>

      {results.length > 0 && (
        <Card aria-label={t('home.results')} aria-live="polite" className="adm-results">
          {results.slice(0, 12).map((r) => (
            <a key={r.id} href={r.href} className="adm-row">
              <div className="adm-grow">
                <b>{r.label}</b>
                <small>{r.where}</small>
              </div>
              {r.value && <span>{r.value}</span>}
              <span className="adm-arrow">
                <ChevronRight size={18} />
              </span>
            </a>
          ))}
        </Card>
      )}

      <div className="adm-topics">
        {visible.map((th) => {
          const badge = badgeOf(th.id, th.sections);
          return (
            <a key={th.id} href={`#${th.id}`} className="adm-card adm-padded adm-topic">
              <div className="adm-between">
                <Tile {...LOOK[th.id]} />
                <Badge tone={badge.tone} dot={badge.dot}>
                  {badge.label}
                </Badge>
              </div>
              <div>
                <h2>{themeTitle(th.id)}</h2>
                <p>{t(`themes.${th.id}.description`)}</p>
              </div>
              <div className="adm-bottom">
                {rowsOf(th.id).map(([name, value]) => (
                  <Pair key={name} name={name}>
                    {value}
                  </Pair>
                ))}
              </div>
              <span className="adm-link">
                {t('home.open')} <ArrowRight size={16} />
              </span>
            </a>
          );
        })}
      </div>
      {wanted && visible.length === 0 && results.length === 0 && (
        <p className="adm-empty" role="status">
          {t('home.noResults')}
        </p>
      )}
    </>
  );
}
