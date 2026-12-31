'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { quotingProjectCreateSchema, type QuotingProjectCreateInput } from '@marketplace/shared';
import { Plus, Sparkles } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useRouter } from '@/i18n/routing';
import { plainContactText } from '@/lib/contact-mask';
import { RoleOnlyScreen, useRequireAuth } from '@/lib/require-auth';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { QueryState } from '@/components/ui/query-state';
import { SkeletonList, SkeletonPage } from '@/components/ui/skeleton';
import { useCreateQuotingProject, useQuotingAccess, useQuotingProjects } from '@/hooks/use-quoting';
import { useOnboardingStatus } from '@/hooks/use-quoting-onboarding';
import { NoAccessScreen, ReadOnlyBanner } from './_components/access-notice';
import { useQuotingErrorText } from './_components/error-text';
import { loadErrorFallback } from './_components/notices';
import { QuotingNav } from './_components/settings-shell';
import { useQuotingFormat } from './_components/format';

// OR-4 — proiectele de ofertare ale firmei (lista + proiect nou). OR-4 2c: legaturile spre catalog, reguli si sabloane.
// proiectul nou: doar titlul, validat cu aceeasi schema ca pe server
const newProjectSchema = quotingProjectCreateSchema.pick({ title: true });
type NewProjectInput = Pick<QuotingProjectCreateInput, 'title'>;

export default function QuotingProjectsPage() {
  const auth = useRequireAuth('COMPANY_USER');
  const access = useQuotingAccess(auth.status === 'ok');
  if (auth.status === 'loading') return <SkeletonPage variant="list" />;
  if (auth.status === 'wrongRole') return <RoleOnlyScreen role="COMPANY_USER" />;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-5xl space-y-4 py-4">
        <QueryState
          pending={access.isPending}
          error={access.data ? null : access.error}
          onRetry={() => void access.refetch()}
          errorFallback={loadErrorFallback(access.error, () => void access.refetch())}
          skeleton={<SkeletonPage variant="list" />}
        >
          {access.data && (access.data.mode === 'NONE' ? <NoAccessScreen /> : <ProjectList readOnly={access.data.mode !== 'FULL'} canSetUp={access.data.mode === 'FULL' && access.data.permissions.manageCatalog} accessBanner={access.data.mode !== 'FULL' ? <ReadOnlyBanner access={access.data} /> : null} />)}
        </QueryState>
      </div>
    </div>
  );
}

function ProjectList({ readOnly, canSetUp, accessBanner }: { readOnly: boolean; canSetUp: boolean; accessBanner: React.ReactNode }) {
  const t = useTranslations('Quoting.projects');
  const f = useQuotingFormat();
  const router = useRouter();
  const [page, setPage] = useState(1);
  const list = useQuotingProjects(page);
  const create = useCreateQuotingProject();
  const errText = useQuotingErrorText();
  const {
    register,
    handleSubmit,
    formState: { isValid },
  } = useForm<NewProjectInput>({ resolver: zodResolver(newProjectSchema), mode: 'onChange', defaultValues: { title: '' } });
  const submit = handleSubmit((v) => create.mutate({ title: v.title }, { onSuccess: (p) => router.push(`/quoting/${p.id}`) }));

  return (
    <>
      <QuotingNav current="projects" showOnboarding={canSetUp} />
      <PageHeader title={t('title')} subtitle={t('subtitle')} />
      {accessBanner}
      {canSetUp && <OnboardingCard />}
      {!readOnly && (
        <form onSubmit={submit} className="flex flex-col gap-1" data-testid="new-project">
          <div className="flex flex-wrap items-center gap-2">
            <Input {...register('title')} placeholder={t('newPlaceholder')} aria-label={t('newPlaceholder')} aria-describedby="new-project-no-client-data" maxLength={200} className="max-w-sm" />
            <Button type="submit" variant="walnut" disabled={!isValid || create.isPending}>
              <Plus className="h-4 w-4" />
              {t('create')}
            </Button>
          </div>
          {/* D-OR-37: pe platforma nu stau date despre clientii din afara platformei */}
          <p id="new-project-no-client-data" className="text-meta text-muted-foreground" data-testid="no-client-data">
            {t('noClientData')}
          </p>
        </form>
      )}
      {create.error ? <Alert tone="crimson">{errText(create.error)}</Alert> : null}
      <QueryState pending={list.isPending} error={list.data ? null : list.error} onRetry={() => void list.refetch()} skeleton={<SkeletonList />}>
        {list.data && (
          <div className="overflow-hidden rounded-xl border border-border bg-surface">
            {list.data.items.length === 0 && <p className="p-6 text-center text-ui text-muted-foreground">{t('empty')}</p>}
            <ul>
              {list.data.items.map((p) => (
                <li key={p.id} className="border-b border-border last:border-b-0">
                  {/* pe telefon numele sta singur pe primul rand: pe un rand cu numarul, starea si data se vedeau trei litere din el */}
                  <Link href={`/quoting/${p.id}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-3 hover:bg-surface-2 sm:flex" data-testid="project-row">
                    <span className="font-mono text-meta text-muted-foreground max-sm:order-3 sm:w-24 sm:shrink-0">{p.number}</span>
                    <span className="min-w-0 text-ui font-medium max-sm:order-1 max-sm:line-clamp-2 sm:flex-1 sm:truncate">{plainContactText(p.title)}</span>
                    <Badge className="max-sm:order-2" tone={p.status === 'SENT' ? 'info' : p.status === 'ARCHIVED' ? 'outline' : 'muted'}>{t(`status_${p.status}`)}</Badge>
                    <span className="text-right text-meta text-muted-foreground max-sm:order-4 sm:w-28 sm:shrink-0">{f.date(p.updatedAt)}</span>
                  </Link>
                </li>
              ))}
            </ul>
            {list.data.total > list.data.pageSize && (
              <div className="flex items-center justify-end gap-2 border-t border-border px-4 py-2">
                <Button type="button" size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((n) => n - 1)}>
                  {t('prev')}
                </Button>
                <span className="font-mono text-meta">{page}</span>
                <Button type="button" size="sm" variant="outline" disabled={page * list.data.pageSize >= list.data.total} onClick={() => setPage((n) => n + 1)}>
                  {t('next')}
                </Button>
              </div>
            )}
          </div>
        )}
      </QueryState>
    </>
  );
}

// OR-4 2d: firma fara niciun articol in catalog vede de unde sa inceapa (fara redirectionare automata)
function OnboardingCard() {
  const t = useTranslations('QuotingOnboarding.card');
  const status = useOnboardingStatus(true);
  const c = status.data?.catalog;
  if (!c || c.selected + c.ownItems > 0) return null;
  return (
    <Alert
      tone="info"
      icon={<Sparkles />}
      title={t('title')}
      className="max-sm:flex-wrap"
      action={
        <Button asChild variant="walnut" className="h-11 max-sm:w-full">
          <Link href="/quoting/onboarding">{t('action')}</Link>
        </Button>
      }
      data-testid="onboarding-card"
    >
      {t('body')}
    </Alert>
  );
}
