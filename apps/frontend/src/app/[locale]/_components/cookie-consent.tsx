'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Link, usePathname } from '@/i18n/routing';
import {
  NO_CONSENT,
  onOpenCookieSettings,
  openCookieSettings,
  readConsent,
  useConsent,
  writeConsent,
  type ConsentChoice,
} from '@/lib/consent';
import { leavingTrackedArea, syncTracking, trackersLoaded } from '@/lib/tracking';
import {
  configuredCategories,
  hasTracking,
  isTrackedPath,
  trackingConfigFromEnv,
  type TrackingConfig,
} from '@/lib/tracking-config';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { COOKIES_PATH } from './legal-sections';

const ENV_CONFIG = trackingConfigFromEnv();
// refuzul si acceptarea folosesc exact aceeasi clasa (cookie-consent.test.tsx)
const CHOICE_CLS = 'h-11 flex-1 px-2 sm:flex-none sm:px-5';

// Consimtamantul pentru cookie-uri (hotarare PO 2026-12-04: statistici + publicitate, doar cu acord).
//  - Bannerul apare doar daca exista macar o unealta configurata (NEXT_PUBLIC_GA_MEASUREMENT_ID,
//    NEXT_PUBLIC_GOOGLE_ADS_ID, NEXT_PUBLIC_META_PIXEL_ID), doar pe paginile publice si doar pana
//    alege vizitatorul. „Accept toate” si „Doar cele necesare” au aceeasi greutate vizuala.
//  - Dialogul „Setari cookie-uri” se deschide oricand din subsol si din Politica de cookie-uri.
//  - Uneltele pornesc / se opresc din lib/tracking.ts, dupa alegere si dupa pagina.
// Alegerea este stare locala de interfata (localStorage), nu o data din API.
export function CookieConsent({ config = ENV_CONFIG }: { config?: TrackingConfig }) {
  const t = useTranslations('CookieConsent');
  const tc = useTranslations('Legal.cookies');
  const pathname = usePathname();
  const consent = useConsent();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<ConsentChoice>(NO_CONSENT);

  const active = hasTracking(config);
  const categories = configuredCategories(config);

  useEffect(
    () =>
      onOpenCookieSettings(() => {
        const current = readConsent();
        setDraft({ statistics: Boolean(current?.statistics), marketing: Boolean(current?.marketing) });
        setOpen(true);
      }),
    [],
  );

  // porneste / opreste uneltele dupa alegere si dupa pagina; `undefined` = inca nu am citit alegerea
  useEffect(() => {
    if (!active || consent === undefined) return;
    if (syncTracking(config, consent, pathname) === 'reload') window.location.reload();
  }, [active, config, consent, pathname]);

  // cu uneltele incarcate, un link spre o pagina din afara celor publice face o navigare completa:
  // pagina de destinatie porneste fara scripturile tertilor (si fara o reincarcare vizibila dupa)
  useEffect(() => {
    if (!active) return;
    const onClick = (event: MouseEvent) => {
      if (!trackersLoaded()) return;
      const href = leavingTrackedArea(event);
      if (!href) return;
      event.preventDefault();
      window.location.assign(href);
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [active]);

  const choose = (choice: ConsentChoice) => {
    // o categorie fara unealta configurata ramane oprita
    writeConsent({
      statistics: choice.statistics && categories.statistics,
      marketing: choice.marketing && categories.marketing,
    });
    setOpen(false);
  };

  const showBanner = active && consent === null && !open && isTrackedPath(pathname);
  const marketingProviders = [config.adsId ? tc('providers.google') : null, config.pixelId ? tc('providers.meta') : null]
    .filter(Boolean)
    .join(', ');

  return (
    <>
      {showBanner && (
        <section aria-label={t('title')} className="fixed inset-x-0 bottom-0 z-40 p-3 sm:p-4">
          <div className="mx-auto flex max-w-4xl flex-col gap-3 rounded-xl border border-border-2 bg-surface px-4 pb-1.5 pt-4 shadow-lg sm:gap-4 sm:p-5 lg:flex-row lg:items-center lg:gap-6">
            <div className="min-w-0 flex-1">
              <h2 className="heading-card">{t('title')}</h2>
              <p className="mt-1 text-ui text-ink-2 sm:text-sm sm:leading-relaxed">
                {t.rich('body', {
                  policy: (chunks) => (
                    <Link href={COOKIES_PATH} className="whitespace-nowrap text-walnut underline underline-offset-2">
                      {chunks}
                    </Link>
                  ),
                })}
              </p>
            </div>
            {/* pe telefon: refuzul si acceptarea alaturi, la fel de late, iar „Aleg eu” sub ele, cat un deget
                (229 px in loc de 304, adica sub o treime din ecran) */}
            <div className="flex flex-wrap items-center gap-x-2 sm:flex-nowrap">
              <Button variant="ghost" onClick={openCookieSettings} className="order-last h-11 w-full px-2 text-ui text-ink-2 underline underline-offset-4 sm:order-none sm:w-auto sm:px-5 sm:text-sm sm:no-underline">
                {t('customize')}
              </Button>
              {/* aceeasi varianta de buton: refuzul e la fel de usor ca acceptarea */}
              <Button onClick={() => choose(NO_CONSENT)} className={CHOICE_CLS}>
                {t('rejectAll')}
              </Button>
              <Button onClick={() => choose({ statistics: true, marketing: true })} className={CHOICE_CLS}>
                {t('acceptAll')}
              </Button>
            </div>
          </div>
        </section>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] w-[calc(100%-2rem)] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t('dialogTitle')}</DialogTitle>
            <DialogDescription>{t('dialogBody')}</DialogDescription>
          </DialogHeader>
          <ul className="flex flex-col gap-2.5">
            <CategoryRow title={t('categories.necessary.title')} body={t('categories.necessary.body')}>
              <span className="label shrink-0 pt-0.5">{t('alwaysOn')}</span>
            </CategoryRow>
            <CategoryRow
              title={t('categories.statistics.title')}
              body={t('categories.statistics.body')}
              note={
                categories.statistics ? t('providers', { list: tc('providers.google') }) : tc('inactive')
              }
            >
              <Switch
                aria-label={t('categories.statistics.title')}
                checked={draft.statistics && categories.statistics}
                disabled={!categories.statistics}
                onCheckedChange={(value) => setDraft((d) => ({ ...d, statistics: value }))}
              />
            </CategoryRow>
            <CategoryRow
              title={t('categories.marketing.title')}
              body={t('categories.marketing.body')}
              note={categories.marketing ? t('providers', { list: marketingProviders }) : tc('inactive')}
            >
              <Switch
                aria-label={t('categories.marketing.title')}
                checked={draft.marketing && categories.marketing}
                disabled={!categories.marketing}
                onCheckedChange={(value) => setDraft((d) => ({ ...d, marketing: value }))}
              />
            </CategoryRow>
          </ul>
          <DialogFooter>
            <Button size="lg" onClick={() => choose(draft)}>
              {t('save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function CategoryRow({
  title,
  body,
  note,
  children,
}: {
  title: string;
  body: string;
  note?: string;
  children: ReactNode;
}) {
  return (
    <li className="flex items-start justify-between gap-4 rounded-lg border border-border bg-surface-2 px-4 py-3">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-foreground">{title}</p>
        <p className="mt-0.5 text-sm text-ink-2">{body}</p>
        {note && <p className="mt-1 text-ui text-muted-foreground">{note}</p>}
      </div>
      {children}
    </li>
  );
}

// Butonul „Setari cookie-uri” din subsol (arata ca linkurile de langa el).
export function CookieSettingsButton({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <button type="button" onClick={openCookieSettings} className={cn('text-left', className)}>
      {children}
    </button>
  );
}
