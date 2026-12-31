import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { CozyHomeLogo } from '@/components/brand/logo';
import { cn } from '@/lib/utils';
import { CookieSettingsButton } from './cookie-consent';
import { COOKIES_PATH, FIRM_TERMS_PATH } from './legal-sections';
import { OperatorLine } from './operator-line';
import { SectionLink } from './section-link';

// Footerul paginilor publice (design 2026-11): brand + trei coloane de linkuri
// (pentru clienti, pentru firme, legal), apoi randul cu anul si identitatea operatorului.
// 2026-12-04: Termenii pentru firme, Politica de cookie-uri si butonul „Setari cookie-uri”.
// 2026-12-28: pe telefon doua coloane cu randuri de 44 px; „Cum funcționează”, „Întrebări” si randul de reclamatii.
// `slim` = un singur rand cu paginile legale, pentru contul clientului (AppShell).
// Anul e dinamic (audit 2026-08-19); identitatea (E-admin-platform-2) vine din
// Admin → Setari si apare doar dupa legal_identity_published.
const linkCls =
  'inline-flex min-h-11 items-center self-start text-sm leading-snug text-foreground transition-colors hover:text-walnut lg:min-h-0 lg:py-1';

function LegalLinks({ className }: { className: string }) {
  const t = useTranslations('Nav');
  return (
    <>
      <Link href="/terms" className={className}>
        {t('terms')}
      </Link>
      <Link href="/privacy" className={className}>
        {t('privacy')}
      </Link>
      <Link href={COOKIES_PATH} className={className}>
        {t('cookies')}
      </Link>
      {/* retragerea acordului e la un click, de pe orice pagina publica */}
      <CookieSettingsButton className={className}>{t('cookieSettings')}</CookieSettingsButton>
    </>
  );
}

export function SiteFooter({ variant = 'full' }: { variant?: 'full' | 'slim' }) {
  const t = useTranslations('Nav');
  const tl = useTranslations('Landing');
  const year = new Date().getFullYear();

  if (variant === 'slim') {
    return (
      <footer className="border-t border-border bg-surface-2">
        <div className="mx-auto flex max-w-6xl flex-col gap-x-6 gap-y-1 px-4 py-3 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:py-4">
          <nav aria-label={t('footerLegal')} className="grid grid-cols-2 gap-x-4 sm:flex sm:flex-wrap sm:gap-x-6">
            <LegalLinks className={cn(linkCls, 'text-ui text-muted-foreground')} />
          </nav>
          <span className="meta-text py-1.5">© {year} Cozy Home</span>
        </div>
      </footer>
    );
  }

  return (
    <footer className="border-t border-border bg-surface-2">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 pb-6 pt-8 sm:px-6 sm:pt-12 lg:gap-7 lg:pb-7">
        <div className="grid grid-cols-2 gap-x-4 gap-y-6 lg:grid-cols-[1.25fr_1fr_1fr_1.15fr] lg:gap-8">
          <div className="col-span-2 flex flex-col gap-1 lg:col-span-1 lg:gap-3">
            <Link href="/" className="inline-flex min-h-11 items-center self-start lg:min-h-0">
              <CozyHomeLogo />
            </Link>
            <p className="text-balance text-sm text-muted-foreground">{tl('footerTagline')}</p>
          </div>
          <nav aria-label={t('footerClients')} className="flex flex-col lg:gap-1">
            <div className="label mb-1 lg:mb-1.5">{t('footerClients')}</div>
            <Link href="/requests/new" className={linkCls}>
              {t('createRequest')}
            </Link>
            <SectionLink id="proces" className={linkCls}>
              {t('howItWorks')}
            </SectionLink>
            <Link href="/inspiration" className={linkCls}>
              {t('inspiration')}
            </Link>
            <Link href="/studio" className={linkCls}>
              {t('studio')}
            </Link>
            <Link href="/sketch-guide" className={linkCls}>
              {t('sketchGuide')}
            </Link>
            <SectionLink id="intrebari" className={linkCls}>
              {t('questions')}
            </SectionLink>
          </nav>
          <nav aria-label={t('forCompanies')} className="flex flex-col lg:gap-1">
            <div className="label mb-1 lg:mb-1.5">{t('forCompanies')}</div>
            <Link href="/register?role=company" className={linkCls}>
              {t('registerCompany')}
            </Link>
            <Link href={FIRM_TERMS_PATH} className={linkCls}>
              {t('firmTerms')}
            </Link>
            <Link href="/firm-rules" className={linkCls}>
              {t('firmRules')}
            </Link>
            <Link href="/partners" className={linkCls}>
              {t('partners')}
            </Link>
          </nav>
          <nav aria-label={t('footerLegal')} className="col-span-2 lg:col-span-1">
            <div className="label mb-1 lg:mb-2.5">{t('footerLegal')}</div>
            <div className="grid grid-cols-2 gap-x-4 lg:flex lg:flex-col lg:gap-1">
              <LegalLinks className={linkCls} />
              <Link href="/terms" className={cn(linkCls, 'col-span-2 text-balance text-muted-foreground')}>
                {t('complaints')}
              </Link>
            </div>
          </nav>
        </div>
        <div className="flex flex-wrap justify-between gap-x-6 gap-y-2 border-t border-border pt-5">
          <span className="meta-text">© {year} Cozy Home</span>
          <OperatorLine />
        </div>
      </div>
    </footer>
  );
}
