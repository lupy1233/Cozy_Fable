'use client';

import { useId } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { isPublishedOperator, useLegalOperator } from '@/hooks/use-legal';
import { openCookieSettings, useConsent } from '@/lib/consent';
import {
  MARKETING_ROWS,
  NECESSARY_ROWS,
  STATISTICS_ROWS,
  STORAGE_ROWS,
  type CookieRow,
} from '@/lib/cookie-inventory';
import { configuredCategories, trackingConfigFromEnv, type TrackingConfig } from '@/lib/tracking-config';
import { LEGAL_SUMMARY_ID, LegalBody, LegalLayout, type LegalTocItem } from './legal-layout';
import { COOKIES_SECTIONS, COOKIES_SUMMARY } from './legal-sections';

const ENV_CONFIG = trackingConfigFromEnv();

const BODY_CLS = 'text-lead leading-relaxed text-muted-foreground';
const TABLE_COLUMNS = ['name', 'type', 'provider', 'purpose', 'duration'] as const;

type Section = (typeof COOKIES_SECTIONS)[number];

// 2026-12-04: Politica de cookie-uri. Textul vine din i18n (Legal.cookies), iar tabelele din
// inventarul din cod (lib/cookie-inventory.ts) — aceeasi lista pe care o verifica testele.
// Nu are versiune de acceptat: e o pagina de informare, alegerea se face din „Setari cookie-uri”.
export function CookiesArticle({ config = ENV_CONFIG }: { config?: TrackingConfig }) {
  const t = useTranslations('Legal.cookies');
  const tl = useTranslations('Legal');
  const { data } = useLegalOperator();
  const consent = useConsent();
  const summaryTitleId = useId();
  const categories = configuredCategories(config);

  const operator = isPublishedOperator(data)
    ? tl('operator.identity', { name: data.name, cui: data.cui, regCom: data.regCom, address: data.address })
    : tl('operator.pending');
  // intrebarile despre cookie-uri merg la adresa pentru datele personale, ca in Politica de confidentialitate
  const contactEmail = isPublishedOperator(data)
    ? data.privacyEmail || data.contactEmail
    : tl('operator.contactPending');

  const tables: Partial<Record<Section, { rows: readonly CookieRow[]; inactive: boolean }>> = {
    necessary: { rows: NECESSARY_ROWS, inactive: false },
    storage: { rows: STORAGE_ROWS, inactive: false },
    statistics: { rows: STATISTICS_ROWS, inactive: !categories.statistics },
    marketing: { rows: MARKETING_ROWS, inactive: !categories.marketing },
  };

  // alegerea de acum, afisata langa butonul de setari (dupa hidratare)
  const stateKey =
    consent === undefined
      ? null
      : consent === null
        ? 'undecided'
        : consent.statistics && consent.marketing
          ? 'all'
          : consent.statistics
            ? 'statistics'
            : consent.marketing
              ? 'marketing'
              : 'none';

  const toc: LegalTocItem[] = [
    { id: LEGAL_SUMMARY_ID, label: tl('summary.title') },
    ...COOKIES_SECTIONS.map((key) => ({ id: key, label: t(`sections.${key}.h`) })),
  ];

  return (
    <LegalLayout
      toc={toc}
      header={
        <>
          <h1 className="page-title">{t('title')}</h1>
          <p className="label">{tl('lastUpdated')}</p>
        </>
      }
    >
      <Card
        as="section"
        id={LEGAL_SUMMARY_ID}
        padding="lg"
        aria-labelledby={summaryTitleId}
        className="flex scroll-mt-24 flex-col gap-3.5"
      >
        <h2 id={summaryTitleId} className="heading-section">
          {tl('summary.title')}
        </h2>
        <ul className="flex list-disc flex-col gap-2 pl-5 text-lead leading-relaxed text-ink-2">
          {COOKIES_SUMMARY.map((key) => (
            <li key={key}>{t(`summary.${key}`)}</li>
          ))}
        </ul>
        <p className="text-ui text-muted-foreground">{tl('summary.note')}</p>
      </Card>

      {COOKIES_SECTIONS.map((key) => {
        const table = tables[key];
        return (
          <section key={key} id={key} className="flex scroll-mt-24 flex-col gap-2.5">
            <h2 className="font-serif text-2xl leading-tight">{t(`sections.${key}.h`)}</h2>
            <div className="flex flex-col gap-3">
              <LegalBody text={t(`sections.${key}.b`, { operator, contactEmail })} className={BODY_CLS} />
              {table?.inactive && <p className="text-sm font-medium text-foreground">{t('inactive')}</p>}
              {table && <CookieTable rows={table.rows} />}
              {key === 'manage' && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1">
                  <Button variant="outline" size="lg" className="h-11" onClick={openCookieSettings}>
                    {t('settingsButton')}
                  </Button>
                  {stateKey && (
                    <p className="text-sm text-muted-foreground">
                      {t('settingsHint', { state: t(`settingsStates.${stateKey}`) })}
                    </p>
                  )}
                </div>
              )}
            </div>
          </section>
        );
      })}
    </LegalLayout>
  );
}

function CookieTable({ rows }: { rows: readonly CookieRow[] }) {
  const t = useTranslations('Legal.cookies');
  return (
    // pe ecrane inguste tabelul se deruleaza orizontal in interiorul cardului
    <div className="overflow-x-auto rounded-xl border border-border bg-surface">
      <table className="w-full min-w-[640px] border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-border">
            {TABLE_COLUMNS.map((column) => (
              <th key={column} scope="col" className="label px-4 py-3 font-normal">
                {t(`table.${column}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-b border-border align-top last:border-b-0">
              <th scope="row" className="px-4 py-3 font-mono text-ui font-medium text-foreground">
                {row.names.map((name) => (
                  <span key={name} className="block break-all">
                    {name}
                  </span>
                ))}
              </th>
              <td className="px-4 py-3 text-ink-2">{t(`kinds.${row.kind}`)}</td>
              <td className="px-4 py-3 text-ink-2">{t(`providers.${row.provider}`)}</td>
              <td className="px-4 py-3 text-ink-2">{t(`rows.${row.id}.purpose`)}</td>
              <td className="px-4 py-3 text-ink-2">{t(`rows.${row.id}.duration`)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
