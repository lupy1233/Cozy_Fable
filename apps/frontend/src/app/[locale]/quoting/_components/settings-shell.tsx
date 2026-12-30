'use client';

import { Eye } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { Link } from '@/i18n/routing';
import { Alert } from '@/components/ui/alert';
import { PageHeader } from '@/components/ui/page-header';
import { QueryState } from '@/components/ui/query-state';
import { SkeletonPage } from '@/components/ui/skeleton';
import { useHydrated } from '@/hooks/use-hydrated';
import { useQuotingAccess } from '@/hooks/use-quoting';
import { RoleOnlyScreen, useRequireAuth } from '@/lib/require-auth';
import type { QuotingAccessDto } from '@/lib/quoting/types';
import { cn } from '@/lib/utils';
import { NoAccessScreen, ReadOnlyBanner } from './access-notice';
import { loadErrorFallback } from './notices';

// OR-4 2c — paginile catalogului, regulilor si sabloanelor (docs/20 OR-4, livrabilul 5). Acelasi cadru: contul firmei,
// accesul la unealta (fara unealta: ce include planul; doar citire: bannerul), legaturile intre paginile Ofertare.
// Se editeaza doar cu QUOTING_CATALOG_MANAGE (OWNER, MANAGER) si cu unealta activa (FULL); altfel totul se vede, nimic nu
// se schimba (campurile sunt oprite).
export type QuotingSection = 'projects' | 'catalog' | 'rules' | 'templates' | 'onboarding';

export interface SettingsContext {
  access: QuotingAccessDto;
  canEdit: boolean;
}

// OR-4 2d: „Pornire” (asistentul) doar pentru cine poate schimba catalogul si regulile; se poate relua oricand de aici
export function QuotingNav({ current, showOnboarding = false }: { current: QuotingSection; showOnboarding?: boolean }) {
  const t = useTranslations('Quoting.nav');
  const items: { key: QuotingSection; href: string }[] = [
    { key: 'projects', href: '/quoting' },
    { key: 'catalog', href: '/quoting/catalog' },
    { key: 'rules', href: '/quoting/rules' },
    { key: 'templates', href: '/quoting/templates' },
    ...(showOnboarding ? [{ key: 'onboarding' as const, href: '/quoting/onboarding' }] : []),
  ];
  return (
    <nav aria-label={t('label')} className="flex flex-wrap gap-1 border-b border-border" data-testid="quoting-nav">
      {items.map((it) => (
        <Link
          key={it.key}
          href={it.href}
          aria-current={it.key === current ? 'page' : undefined}
          className={cn(
            '-mb-px border-b-2 px-3 py-2 text-ui transition-colors',
            it.key === current ? 'border-walnut font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
          )}
        >
          {t(it.key)}
        </Link>
      ))}
    </nav>
  );
}

export function SettingsPage({
  section,
  title,
  subtitle,
  back,
  children,
}: {
  section: Exclude<QuotingSection, 'projects'>;
  title: string;
  /** functia = alt text pentru cine doar citeste */
  subtitle: string | ((canEdit: boolean) => string);
  /** o pagina din interiorul sectiunii: drumul inapoi, deasupra titlului */
  back?: { href: string; label: string };
  children: (ctx: SettingsContext) => ReactNode;
}) {
  const hydrated = useHydrated();
  const auth = useRequireAuth('COMPANY_USER');
  const access = useQuotingAccess(auth.status === 'ok');
  /* serverul trimite scheletul. O pagina dintr-un <Suspense> se leaga de el dupa restul consolei, cand contul poate fi deja citit: fara
     asta ar iesi alta pagina decat cea trimisa, iar React ar arunca-o si ar desena-o din nou */
  if (!hydrated || auth.status === 'loading') return <SkeletonPage variant="list" />;
  if (auth.status === 'wrongRole') return <RoleOnlyScreen role="COMPANY_USER" />;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-6xl space-y-4 py-4">
        <QueryState
          pending={access.isPending}
          error={access.data ? null : access.error}
          onRetry={() => void access.refetch()}
          errorFallback={loadErrorFallback(access.error, () => void access.refetch())}
          skeleton={<SkeletonPage variant="list" />}
        >
          {access.data &&
            (access.data.mode === 'NONE' ? (
              <NoAccessScreen />
            ) : (
              <SettingsBody section={section} title={title} subtitle={subtitle} back={back} access={access.data}>
                {children}
              </SettingsBody>
            ))}
        </QueryState>
      </div>
    </div>
  );
}

function SettingsBody({
  section,
  title,
  subtitle,
  back,
  access,
  children,
}: {
  section: Exclude<QuotingSection, 'projects'>;
  title: string;
  subtitle: string | ((canEdit: boolean) => string);
  back?: { href: string; label: string };
  access: QuotingAccessDto;
  children: (ctx: SettingsContext) => ReactNode;
}) {
  const t = useTranslations('Quoting.settings');
  const canEdit = access.mode === 'FULL' && access.permissions.manageCatalog;
  return (
    <>
      <QuotingNav current={section} showOnboarding={access.mode === 'FULL' && access.permissions.manageCatalog} />
      <PageHeader title={title} subtitle={typeof subtitle === 'function' ? subtitle(canEdit) : subtitle} back={back} />
      {access.mode !== 'FULL' && <ReadOnlyBanner access={access} />}
      {/* cine nu vede costurile nu vede nici regulile: pagina spune asta, nu ca le-ar putea vedea */}
      {access.mode === 'FULL' && !access.permissions.manageCatalog && (section !== 'rules' || access.permissions.viewCosts) && (
        <Alert tone="info" icon={<Eye />} className="py-2" data-testid="settings-view-only">
          {t('viewOnly')}
        </Alert>
      )}
      {children({ access, canEdit })}
    </>
  );
}
