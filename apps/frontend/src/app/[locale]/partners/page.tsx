'use client';

import { useFormatter, useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useState } from 'react';
import { PictureHeader } from '@/components/media/picture-header';
import { SafeRender } from '@/components/media/render-picture';
import { PictureChip, RoomCover } from '@/components/media/room-cover';
import { ThumbGrid } from '@/components/media/thumb-grid';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { LoadError, QueryState } from '@/components/ui/query-state';
import { Select } from '@/components/ui/select';
import { LoadingRegion, Skeleton } from '@/components/ui/skeleton';
import { StatusPill } from '@/components/ui/status-pill';
import { useSessionRole } from '@/hooks/use-auth';
import { usePartners } from '@/hooks/use-company';
import { Link } from '@/i18n/routing';
import { CtaBand } from '../_components/cta-band';
import { PublicShell } from '../_components/public-shell';
import { PartnerCard, placeOf, worksOf } from './_components/partner-card';
import { TRUST_ID, TrustNotes } from './_components/trust-notes';

const loadViewer = () => import('@/components/media/idea-viewer').then((m) => m.IdeaViewer);
const IdeaViewer = dynamic(loadViewer, { ssr: false });

const GRID = 'grid gap-5 sm:grid-cols-2 lg:grid-cols-3';

// Firmele partenere (APPROVED), pentru oricine: fotografiile lucrarilor intai, apoi numele si locul. Nota medie nu apare:
// serverul nu are inca una (PartnerDto.rating e mereu null). Filtrul pe judet lucreaza pe lista deja adusa si nu ajunge in
// adresa. Ordinea e a serverului: cea a inscrierii (Termeni). Titlul paginii vine din layout.tsx.
export default function PartnersPage() {
  const t = useTranslations('Partners');
  const tn = useTranslations('Nav');
  const format = useFormatter();
  const partners = usePartners();
  const { role } = useSessionRole();
  const [county, setCounty] = useState('');
  const [open, setOpen] = useState<{ id: string; index: number } | null>(null);

  const all = partners.data ?? [];
  const counties = [...new Set(all.map((p) => p.county))].sort((a, b) => a.localeCompare(b, 'ro'));
  // judetul ales poate disparea dupa o reincarcare a listei → inapoi la "toate"
  const activeCounty = counties.includes(county) ? county : '';
  const shown = activeCounty ? all.filter((p) => p.county === activeCounty) : all;
  // firma se ia din lista de acum: linkurile pozelor se innoiesc la cateva minute (usePartners), iar fereastra le urmeaza
  const openPartner = open && all.find((p) => p.id === open.id);
  const works = openPartner ? worksOf(openPartner) : [];

  // cererea e pentru vizitatori si clienti, inscrierea firmei doar pentru cine nu are inca un cont deschis
  const mayRequest = !role || role === 'CLIENT';
  const mayJoin = !role;

  return (
    <PublicShell>
      <div className="flex flex-col gap-12 sm:gap-16">
        <div className="flex flex-col gap-6 sm:gap-8">
          <PageHeader
            title={t('title')}
            subtitle={
              <>
                {t('subtitle')}{' '}
                <a href={`#${TRUST_ID}`} className="-my-3 inline-block whitespace-nowrap py-3 font-medium text-walnut underline-offset-4 hover:underline">
                  {t('whatVerified')}
                </a>
              </>
            }
            actions={
              counties.length > 1 && (
                <div className="flex items-center gap-4">
                  <Select aria-label={t('county')} value={activeCounty} onChange={(e) => setCounty(e.target.value)} className="h-12 min-w-[210px] sm:h-11">
                    <option value="">{t('allCounties')}</option>
                    {counties.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </Select>
                  <span role="status" className="text-sm tabular-nums text-muted-foreground">
                    {t('count', { count: shown.length })}
                  </span>
                </div>
              )
            }
          />

          <QueryState
            pending={partners.isPending}
            // lista se reimprospateaza singura; o incercare nereusita nu o ia de pe ecran
            error={!partners.data}
            onRetry={() => partners.refetch()}
            skeleton={<PartnersSkeleton label={t('loading')} />}
            errorFallback={<LoadError title={t('loadError')} onRetry={() => partners.refetch()} className="mx-auto w-full max-w-xl" />}
          >
            {all.length === 0 ? (
              <NoPartners mayRequest={mayRequest} />
            ) : (
              <ul className={GRID} onPointerDownCapture={() => void loadViewer()}>
                {shown.map((p) => (
                  <PartnerCard key={p.id} partner={p} onOpen={() => setOpen({ id: p.id, index: 0 })} />
                ))}
              </ul>
            )}
          </QueryState>
        </div>

        <TrustNotes />

        {(mayRequest || mayJoin) && (
          <div className="flex flex-col gap-5">
            {/* „ca acestea” are nevoie de firme deasupra; pagina goala isi are butonul ei */}
            {mayRequest && all.length > 0 && (
              <CtaBand title={t('clientCta.title')} body={t('clientCta.body')} href="/requests/new" label={tn('createRequest')} />
            )}
            {mayJoin && (
              <section className="flex flex-col gap-4 rounded-xl border border-border bg-surface-2 px-6 py-6 sm:flex-row sm:items-center sm:justify-between sm:gap-10 sm:px-10">
                <div className="min-w-0">
                  <h2 className="heading-section">{t('firmCta.title')}</h2>
                  <p className="mt-1 max-w-[60ch] text-pretty text-sm text-ink-2">{t('firmCta.body')}</p>
                </div>
                <Button asChild variant="outline" size="lg" className="shrink-0">
                  <Link href="/register?role=company">{t('firmCta.action')}</Link>
                </Button>
              </section>
            )}
          </div>
        )}
      </div>

      {open && openPartner && (
        <IdeaViewer
          photos={works}
          index={open.index}
          onNavigate={(index) => setOpen({ ...open, index })}
          onClose={() => setOpen(null)}
          byline={() => <span className="font-medium text-ink-2">{openPartner.name}</span>}
          facts={() => (
            <div className="flex w-full flex-col gap-1.5 border-t border-border pt-4 text-sm">
              <StatusPill tone="good" className="self-start">
                {t('verifiedPill')}
              </StatusPill>
              <p className="mt-1 text-ink-2">{placeOf(openPartner)}</p>
              <p className="text-muted-foreground">
                {t('memberSince', { date: format.dateTime(new Date(openPartner.memberSince), { year: 'numeric', month: 'long' }) })}
              </p>
            </div>
          )}
          more={() => (
            <ThumbGrid
              title={t('moreWork')}
              photos={works.flatMap((w, index) => (index === open.index ? [] : [{ key: w.id, ...w, onOpen: () => setOpen({ ...open, index }) }]))}
            />
          )}
        />
      )}
    </PublicShell>
  );
}

// Fara nicio firma aprobata (asa e la inceput): o spune, iar clientul stie ce se intampla cu cererea lui.
function NoPartners({ mayRequest }: { mayRequest: boolean }) {
  const t = useTranslations('Partners.none');
  const tn = useTranslations('Nav');
  const tx = useTranslations('Requests.cover');
  return (
    <PictureHeader
      variant="card"
      titleAs="h2"
      pictureClassName="h-[184px]"
      picture={
        <span>
          <SafeRender
            name={['kitchen-exploded', 'cabinet-exploded']}
            alt=""
            eager
            sizes="(min-width: 1024px) 640px, 100vw"
            className="absolute inset-0 h-full object-cover"
            fallback={<RoomCover roomTypes={['KITCHEN']} size="hero" ratio="fill" single className="rounded-none" />}
          />
          <PictureChip className="absolute bottom-3 left-3">{tx('example')}</PictureChip>
        </span>
      }
      title={t('title')}
      subtitle={t(mayRequest ? 'body' : 'bodyShort')}
      actions={
        mayRequest && (
          <Button asChild variant="walnut" size="xl" className="w-full sm:w-auto">
            <Link href="/requests/new">{tn('createRequest')}</Link>
          </Button>
        )
      }
    />
  );
}

// schelet in forma cardului; textul "Se incarca…" ramane doar pentru cititoarele de ecran
function PartnersSkeleton({ label }: { label: string }) {
  return (
    <LoadingRegion label={label} className={GRID}>
      {[0, 1, 2].map((i) => (
        <div key={i} className="overflow-hidden rounded-xl bg-surface shadow">
          <Skeleton className="aspect-[3/2] rounded-none" />
          <div className="flex flex-col gap-2.5 p-5">
            <Skeleton className="h-5 w-2/3" />
            <Skeleton className="h-3.5 w-1/2" />
            <Skeleton className="h-3 w-1/3" />
            <Skeleton className="mt-3 h-11 w-full" />
          </div>
        </div>
      ))}
    </LoadingRegion>
  );
}
