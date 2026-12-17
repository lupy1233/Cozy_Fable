'use client';

import type { MarketplaceDetailDto } from '@marketplace/shared';
import { ArrowRight, Check } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useParams } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useRouter } from '@/i18n/routing';
import { ApiError, isUnauthorizedError } from '@/lib/api';
import { RoleOnlyScreen } from '@/lib/require-auth';
import { LoadError } from '@/components/ui/query-state';
import { useLoginRedirect } from '@/lib/use-login-redirect';
import { useClaim, useMarketplaceDetail, useWallet } from '@/hooks/use-marketplace';
import { useBudgetFormat } from '@/hooks/use-budget-format';
import { isFirmRules, useFirmRules } from '@/hooks/use-legal';
import { useMe } from '@/hooks/use-auth';
import { useMyCompany } from '@/hooks/use-company';
import { companyCan } from '@/lib/company-permissions';
import { useSlaDateFormat } from '@/lib/sla-deadline';
import { RequestGeneralFiles } from '@/components/configurator/request-general-files';
import { ClosedRequestNotice, closedDetails } from './closed-request-notice';
import { ClaimCostSource, claimBlockedByRole } from './claim-panel-notes';
import { ClaimDialogGraceLine, ClaimDialogRulesNote, ClaimPanelSlaRule } from './claim-penalty-text';
import { toast } from '@/components/ui/toaster';
import {
  ClaimDialogDetails,
  assigneeToPayload,
  defaultAssignee,
  type AssigneeChoice,
} from './claim-dialog-details';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { SkeletonPage } from '@/components/ui/skeleton';
import { ContactSafeText } from '@/components/ui/contact-safe-text';
import { FirmRulesLink } from '../../_components/firm-rules-link';
import { ActionConfirmDialog } from '../../_components/action-confirm-dialog';
import { RoomSpecCard, RoomSpecNav } from '@/components/configurator/room-spec-card';
import { useDisplayAddress } from '@/components/configurator/use-display-address';
import { RequestInspirationByRoom } from '@/components/configurator/request-inspiration-by-room';
import { StudioScenesButton } from '@/components/studio/scene-button';
import { useRelativeTime } from '@/lib/relative-time';
import { distanceLabel } from '@/lib/marketplace-distance';
import { cn } from '@/lib/utils';
import { AccessBlocked, isAccessBlocked, isSubscriptionInactive } from '../_components/access-blocked';
import { SubscriptionStatusNotice } from '../_components/subscription-status-notice';
import { FirmBudgetValue } from '../firm-budget';
import { EstimateVolumeText, hasEstimateVolume } from '../_components/estimate-volume';
import { RequestTag } from '../_components/request-tag';
import { SlotBars } from '../_components/slot-bars';
import { WorksheetButton } from '../_components/worksheet-button';

// Design 2026-11 (canvas): continutul cererii in stanga, preluarea intr-un panou alaturat
// (coloana din dreapta pe desktop, sub continut pe ecrane inguste), cu regulile pe trei
// randuri scurte. Confirmarea ramane dialogul cu costul si regulile de retragere.
export default function MarketplaceDetailPage() {
  const t = useTranslations('Marketplace');
  const tr = useTranslations('Requests');
  const params = useParams<{ id: string }>();
  const id = params.id;
  const detail = useMarketplaceDetail(id);
  const relTime = useRelativeTime();
  const budgetFormat = useBudgetFormat();
  // b12: oras + judet fara dubluri ("Bucuresti, Bucuresti")
  const displayAddress = useDisplayAddress();
  // f3 (review M1): plasa de siguranta — 401 pe cerere SI „cine sunt eu” a esuat → login cu
  // intoarcere, chiar daca semnalul global n-a dus acolo (pagina nu ramane pe schelet)
  const me = useMe();
  const toLogin = useLoginRedirect();
  const unauthorized = isUnauthorizedError(detail.error);
  useEffect(() => {
    if (unauthorized && me.isError) toLogin();
  }, [unauthorized, me.isError, toLogin]);
  // f4: alt rol (ex. clientul pe un link de firma) → ecranul de acces, nu „Nicio cerere”
  if (me.data && me.data.role !== 'COMPANY_USER') return <RoleOnlyScreen role="COMPANY_USER" />;

  // f3: 401 = sesiune pierduta, nu „nicio cerere”: incarcare, ascultatorul global duce la login
  if (detail.isPending || unauthorized) {
    return <SkeletonPage variant="detail" />;
  }
  if (detail.isError || !detail.data) {
    // firma neverificata / suspendata / fara abonament → acelasi ecran de blocaj ca in lista
    // h2: fara abonament — acelasi mesaj comun ca in lista (cu data expirarii si creditele)
    if (isSubscriptionInactive(detail.error)) {
      return (
        <div className="flex flex-col gap-4">
          <Link href="/marketplace" className="self-start text-sm text-walnut hover:underline">
            ← {t('back')}
          </Link>
          <SubscriptionStatusNotice />
        </div>
      );
    }
    if (isAccessBlocked(detail.error)) {
      return <AccessBlocked error={detail.error} onRetry={() => void detail.refetch()} />;
    }
    // a1: cererea s-a inchis (locuri ocupate / clientul a ales) — motivul, nu "Nicio cerere"
    if (detail.error instanceof ApiError && detail.error.code === 'REQUEST_NO_LONGER_CLAIMABLE') {
      return <ClosedRequestNotice details={closedDetails(detail.error.details)} />;
    }
    // f4: doar 403/404 inseamna „cererea nu mai e disponibila”; orice alta eroare se poate reincerca
    if (detail.isError && !(detail.error instanceof ApiError && [403, 404].includes(detail.error.status))) {
      return <LoadError onRetry={() => void detail.refetch()} />;
    }
    return (
      <EmptyState
        tone="error"
        variant="card"
        title={t('empty')}
        action={
          <Link href="/marketplace" className="text-sm text-walnut hover:underline">
            ← {t('back')}
          </Link>
        }
      />
    );
  }

  const r = detail.data;
  const hasNotes = r.includesPaidDesign || r.hasOwnProject;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{ href: '/marketplace', label: t('back') }}
        title={<ContactSafeText text={r.title} />}
        subtitle={
          <span className="data-mono">
            {/* a7: dupa preluare datele clientului sunt deja in fisa — fara „apar dupa preluare” */}
            {t(r.alreadyClaimedByMyCompany ? 'detailMetaClaimed' : 'detailMeta', { when: relTime(r.publishedAt) })}
          </span>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
        <div className="flex min-w-0 flex-col gap-6">
          {/* rezumat: mesajul clientului + cele patru repere ale cererii */}
          <Card as="section" padding="none" aria-label={t('summaryLabel')}>
            {r.description && (
              <p className="px-6 py-5 font-serif text-lg italic leading-relaxed text-ink-2">
                <q>
                  <ContactSafeText text={r.description} />
                </q>
              </p>
            )}
            {hasNotes && (
              <div className={cn('flex flex-wrap gap-2 px-6', r.description ? 'pb-5' : 'py-5')}>
                {r.includesPaidDesign && <RequestTag tone="sage">{t('includesPaidDesign')}</RequestTag>}
                {r.hasOwnProject && <RequestTag tone="info">{t('hasOwnProject')}</RequestTag>}
              </div>
            )}
            <dl
              className={cn(
                'grid grid-cols-[repeat(auto-fit,minmax(min(150px,100%),1fr))]',
                (r.description || hasNotes) && 'border-t border-border',
              )}
            >
              {r.size && <Fact label={t('size')}>{tr(`sizeValue.${r.size}`)}</Fact>}
              {/* OR-8b: volumul estimat, fara lei */}
              {hasEstimateVolume(r.volume) && (
                <Fact label={t('volumeLabel')}>
                  <EstimateVolumeText volume={r.volume} />
                </Fact>
              )}
              {/* b11: suma in lei; 'declarat de client' doar cand a ales-o clientul; estimarea = reper */}
              <Fact label={budgetFormat.firmLabel(r)}>
                <FirmBudgetValue budget={r} estimateMinRon={r.budgetEstimateMinRon} />
              </Fact>
              <Fact label={t('desiredDeadline')}>
                {r.deadlineBucket ? tr(`deadline.${r.deadlineBucket}`) : tr('deadline.none')}
              </Fact>
              <Fact label={t('location')} title={t('distanceHint')}>
                {displayAddress({ city: r.city, county: r.county })} · {distanceLabel(r, t)}
              </Fact>
            </dl>
          </Card>

          {/* a2: "Am deja un proiect" → proiectul (PDF, planuri) imediat sub rezumat */}
          {r.hasOwnProject && <RequestGeneralFiles rooms={r.rooms} attachments={r.attachments} />}

          {/* Camere (fara date de contact pre-claim, invarianta 4.2) — prezentare
              structurata per camera, cu navigare cand sunt multe (item 6).
              Atasamentele (PO r6) aduc schitele + snapshotul PNG al pieselor 3D. */}
          <section className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <h2 className="font-serif text-2xl">{t('sectionRooms')}</h2>
              {/* camera 3D din Studio (feedback PO r3): amplasarea exacta, read-only */}
              <StudioScenesButton scenes={r.studioScenes} />
            </div>
            <RoomSpecNav rooms={r.rooms} />
            {r.rooms.map((room, i) => (
              <RoomSpecCard key={room.id} room={room} index={i + 1} attachments={r.attachments} />
            ))}
          </section>

          {/* a2: fisierele cererii care nu tin de nicio camera (poze, planuri) — o singura data:
              schitele de camera si imaginea 3D raman in cardurile camerelor */}
          {!r.hasOwnProject && <RequestGeneralFiles rooms={r.rooms} attachments={r.attachments} />}

          {/* inspiratia aleasa de client din galerie (F6), grupata pe camere; notitele sunt mascate pre-claim */}
          <RequestInspirationByRoom photos={r.inspirationPhotos} rooms={r.rooms} />
        </div>

        <ClaimPanel request={r} />
      </div>
    </div>
  );
}

function Fact({ label, title, children }: { label: string; title?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 px-6 py-4" title={title}>
      <dt className="label">{label}</dt>
      <dd className="text-sm font-medium">{children}</dd>
    </div>
  );
}

// Un rand din regulile preluarii: bifa = ce primesti, semnul exclamarii = ce risti.
function RuleRow({ tone, children }: { tone: 'ok' | 'warn'; children: ReactNode }) {
  return (
    <li className="flex gap-2.5">
      <span
        aria-hidden
        className={cn(
          'mt-px grid size-5 shrink-0 place-items-center rounded-full text-xs font-semibold leading-none',
          tone === 'ok' ? 'bg-sage-soft text-sage' : 'bg-amber-soft text-amber',
        )}
      >
        {tone === 'ok' ? <Check className="size-3" strokeWidth={3} /> : '!'}
      </span>
      <span>{children}</span>
    </li>
  );
}

function ClaimPanel({ request }: { request: MarketplaceDetailDto }) {
  const t = useTranslations('Marketplace');
  const router = useRouter();
  const claim = useClaim();
  const wallet = useWallet();
  const tu = useTranslations('Legal.firmRules.units');
  // E-company-6: preluarea rezerva credite → dialog cu costul, soldul ramas si regulile de retragere
  const [confirmOpen, setConfirmOpen] = useState(false);
  const firmRules = useFirmRules();
  const rules = isFirmRules(firmRules.data) ? firmRules.data : null;
  // a5: cine preia devine responsabil; conducerea poate alege un coleg sau "Atribui mai tarziu"
  const me = useMe();
  const company = useMyCompany();
  const fmtSla = useSlaDateFormat();
  const meId = me.data?.id ?? null;
  const canAssign = companyCan(company.data, 'CLAIMS_ASSIGN');
  const selfBusy = request.viewerHasActiveClaimWithoutOffer === true;
  const [assignee, setAssignee] = useState<AssigneeChoice | null>(null);
  const chosen = assignee ?? defaultAssignee({ canAssign, meId, selfBusy });
  // angajatul cu acces complet preia doar pentru el: ocupat → nu poate confirma
  const selfBlocked = !canAssign && selfBusy;
  // a7: angajatul fara acces complet nu preia — buton dezactivat, cu explicatia
  const roleBlocked = claimBlockedByRole(company.data);
  // a7: valoarea unui credit (optionala: un slot vechi nu o trimite)
  const creditValueRon = rules?.claims.claimCost.creditValueRon;

  const full = request.activeClaims >= request.maxClaims;
  const insufficient =
    wallet.data != null &&
    request.creditCost != null &&
    wallet.data.available < request.creditCost;
  const apiErr = claim.error instanceof ApiError ? claim.error.code : null;
  const apiErrText = apiErr
    ? t.has(`apiErrors.${apiErr}`)
      ? t(`apiErrors.${apiErr}`)
      : t('apiErrors.INTERNAL_ERROR')
    : null;

  // deja preluata de firma: pasul urmator e fisa de lucru (oferta, chat, termen)
  if (request.alreadyClaimedByMyCompany) {
    return (
      <Card
        as="aside"
        padding="lg"
        aria-label={t('claimPanel.label')}
        className="flex flex-col gap-4 lg:sticky lg:top-24"
      >
        <Badge tone="sage" dot className="self-start">
          {t('alreadyClaimed')}
        </Badge>
        <p className="text-sm text-muted-foreground">{t('claimPanel.mineHint')}</p>
        <WorksheetButton requestId={request.id} variant="default" className="w-full" />
      </Card>
    );
  }

  return (
    <Card
      as="aside"
      padding="lg"
      aria-label={t('claimPanel.label')}
      className="flex flex-col gap-4 border-brass shadow lg:sticky lg:top-24"
    >
      <h2 className="font-serif text-2xl leading-tight">{t('claimPanel.title')}</h2>

      <div className="flex flex-col gap-2 text-sm">
        <dl className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-muted-foreground">{t('claimPanel.cost')}</dt>
            <dd className="font-mono text-xl font-medium">
              {request.creditCost != null ? t('availableCredits', { n: request.creditCost }) : '—'}
            </dd>
          </div>
          {/* PL-3: cererea a venit prin formularul firmei — doar ea o vede, preluarea nu costa credite */}
          {request.direct && <p className="rounded-md bg-sage-soft px-3 py-2 text-ui text-sage">{t('directHint')}</p>}
          {wallet.data && request.creditCost != null && (
            <div className="flex items-baseline justify-between gap-3 text-ui">
              <dt className="text-muted-foreground">
                {insufficient ? t('balanceLabel') : t('claimPanel.remaining')}
              </dt>
              <dd className={cn('font-mono', insufficient && 'text-crimson')}>
                {t('availableCredits', {
                  n: insufficient ? wallet.data.available : wallet.data.available - request.creditCost,
                })}
              </dd>
            </div>
          )}
        </dl>
        <ClaimCostSource estimateMinRon={request.budgetEstimateMinRon} creditValueRon={creditValueRon} direct={request.direct} />
        <div className="flex items-center justify-between gap-3 text-ui">
          <span className="text-muted-foreground">
            {t('slots', { active: request.activeClaims, max: request.maxClaims })}
          </span>
          <SlotBars filled={request.activeClaims} total={request.maxClaims} />
        </div>
        {/* a5: termenul de raspuns se stie inainte de preluare */}
        {request.estimatedSlaDeadlineAt && (
          <div className="flex items-baseline justify-between gap-3 text-ui">
            <span className="text-muted-foreground">{t('claimPanel.deadline')}</span>
            <span className="text-right font-mono">{fmtSla(request.estimatedSlaDeadlineAt)}</span>
          </div>
        )}
      </div>

      <Button
        variant="walnut"
        size="xl"
        className="h-[52px] w-full"
        onClick={() => {
          claim.reset();
          setConfirmOpen(true);
        }}
        disabled={claim.isPending || full || insufficient || roleBlocked}
        aria-describedby={roleBlocked ? 'claim-role-blocked' : undefined}
      >
        {claim.isPending ? t('claiming') : full ? t('full') : t('claimPanel.cta')}
      </Button>
      {roleBlocked && (
        <p id="claim-role-blocked" className="text-sm text-muted-foreground">
          {t('claimPanel.roleBlocked')}
        </p>
      )}

      <ActionConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={t('claimConfirmTitle', { title: request.title })}
        confirmLabel={t('claimConfirmCta')}
        cancelLabel={t('claimConfirmCancel')}
        pendingLabel={t('claiming')}
        pending={claim.isPending}
        error={apiErrText}
        confirmDisabled={full || insufficient || selfBlocked || roleBlocked}
        onConfirm={() =>
          claim.mutate(
            { requestId: request.id, assignToUserId: assigneeToPayload(chosen) },
            // dupa preluare aterizezi direct in fisa de lucru (PO r6):
            // acolo atribui cererea unui angajat si vezi contactul clientului
            {
              onSuccess: (slot) => {
                setConfirmOpen(false);
                // a7: confirmarea o data, vizibila pe fisa (toaster-ul global supravietuieste navigarii)
                toast.success(t('claimSuccessToast'));
                router.push(`/marketplace/claims/${slot.id}`);
              },
            },
          )
        }
      >
        {request.creditCost != null && (
          <p className="font-medium">
            {wallet.data
              ? t('claimConfirmCost', {
                  credits: tu('credit', { n: request.creditCost }),
                  after: tu('credit', { n: wallet.data.available - request.creditCost }),
                })
              : t('claimConfirmCostNoWallet', { credits: tu('credit', { n: request.creditCost }) })}
          </p>
        )}
        <ClaimDialogDetails
          deadlineIso={request.estimatedSlaDeadlineAt}
          canAssign={canAssign}
          meId={meId}
          members={company.data?.members ?? []}
          selfBusy={selfBusy}
          value={chosen}
          onChange={setAssignee}
          assignMinutesLabel={tu('minute', { n: rules?.claims.assignDeadlineMinutes ?? 60 })}
          disabled={claim.isPending}
        />
        {/* i3 (etapa 12): aceleasi valori ca Regulile pentru firme; o regula cu 0 puncte nu pomeneste puncte */}
        <ClaimDialogGraceLine rules={rules} />
        <p>{t('claimConfirmPayToPlay')}</p>
        <ClaimDialogRulesNote rules={rules} />
      </ActionConfirmDialog>

      {/* credite insuficiente: pasul urmator e portofelul, nu butonul de preluare */}
      {insufficient && !apiErr && (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-crimson">{t('apiErrors.INSUFFICIENT_CREDITS')}</p>
          <Button asChild variant="outline" size="lg">
            <Link href="/marketplace/wallet">{t('buyCredits')}</Link>
          </Button>
        </div>
      )}
      {apiErrText && !confirmOpen && (
        <p role="alert" className="text-sm text-crimson">
          {apiErrText}
        </p>
      )}
      {claim.isSuccess && <p className="text-sm text-sage">{t('claimSuccess')}</p>}

      {/* E-company-9: ce se intampla cu creditele, pe trei randuri (cost, termen, ce urmeaza),
          fara numere fixe: minutele de retragere gratuita vin din regulile in vigoare */}
      <ul className="flex flex-col gap-2.5 border-t border-border pt-4 text-ui">
        <RuleRow tone="ok">
          {t.rich('claimPanel.ruleReserve', {
            b: (chunks) => <strong className="font-semibold">{chunks}</strong>,
          })}
          {rules && (
            <>
              {' '}
              {t('claimPanel.ruleGrace', {
                minutes: tu('minute', { n: rules.withdrawals.voluntaryGraceMinutes }),
              })}
            </>
          )}
        </RuleRow>
        <RuleRow tone="warn">
          <ClaimPanelSlaRule rules={rules} />
        </RuleRow>
        <RuleRow tone="warn">{t('claimConfirmPayToPlay')}</RuleRow>
      </ul>
      <FirmRulesLink
        anchor="sla"
        className="inline-flex min-h-10 items-center gap-1 self-start text-sm font-medium text-walnut hover:text-walnut-deep hover:underline"
      >
        {t('claimPanel.rulesLink')}
        <ArrowRight className="size-3.5" aria-hidden />
      </FirmRulesLink>
    </Card>
  );
}
