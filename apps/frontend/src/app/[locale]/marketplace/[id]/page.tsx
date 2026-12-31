'use client';

import type { MarketplaceDetailDto } from '@marketplace/shared';
import { ArrowRight, Check, TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useParams } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { useRouter } from '@/i18n/routing';
import { ApiError, errorCodeOf, isUnauthorizedError } from '@/lib/api';
import { plainContactText } from '@/lib/contact-mask';
import { RoleOnlyScreen } from '@/lib/require-auth';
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
import { ContactSafeText } from '@/components/ui/contact-safe-text';
import { FirmRulesLink } from '../../_components/firm-rules-link';
import { Trail } from '../../_console/trail';
import { BackLink } from '../../_firm/back-link';
import { FirmConfirm } from '../../_firm/firm-confirm';
import { FirmLoading } from '../../_firm/firm-loading';
import { Badge, Btn, BtnLink, Card, Empty, LoadFailed, Notice, PageHead, Pair } from '../../admin/_ui';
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
    return <FirmLoading />;
  }
  if (detail.isError || !detail.data) {
    // firma neverificata / suspendata / fara abonament → acelasi ecran de blocaj ca in lista
    // h2: fara abonament — acelasi mesaj comun ca in lista (cu data expirarii si creditele)
    if (isSubscriptionInactive(detail.error)) {
      return (
        <div className="adm-stack">
          <BackLink href="/marketplace">{t('back')}</BackLink>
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
      return <LoadFailed onRetry={() => void detail.refetch()} />;
    }
    return (
      <Empty title={t('empty')}>
        <BackLink href="/marketplace">{t('back')}</BackLink>
      </Empty>
    );
  }

  const r = detail.data;
  const hasNotes = r.includesPaidDesign || r.hasOwnProject;

  return (
    <>
      <Trail>{plainContactText(r.title)}</Trail>
      <BackLink href="/marketplace">{t('back')}</BackLink>
      {/* a7: dupa preluare datele clientului sunt deja in fisa — fara „apar dupa preluare” */}
      <PageHead
        title={<ContactSafeText text={r.title} />}
        note={t(r.alreadyClaimedByMyCompany ? 'detailMetaClaimed' : 'detailMeta', { when: relTime(r.publishedAt) })}
      />

      <div className="adm-withside adm-requestdetail">
        <div className="adm-col">
          {/* rezumat: mesajul clientului + cele patru repere ale cererii */}
          <Card aria-label={t('summaryLabel')}>
            {(r.description || hasNotes) && (
              <div className="adm-padded adm-stack">
                {r.description && (
                  <p className="adm-quote">
                    <q>
                      <ContactSafeText text={r.description} />
                    </q>
                  </p>
                )}
                {hasNotes && (
                  <div className="adm-flex adm-wrap adm-facts">
                    {r.includesPaidDesign && <RequestTag tone="sage">{t('includesPaidDesign')}</RequestTag>}
                    {r.hasOwnProject && <RequestTag tone="info">{t('hasOwnProject')}</RequestTag>}
                  </div>
                )}
              </div>
            )}
            <dl className={cn('adm-factgrid', (r.description || hasNotes) && 'adm-foottop')}>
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
          {r.hasOwnProject && (
            <div className="adm-shared">
              <RequestGeneralFiles rooms={r.rooms} attachments={r.attachments} />
            </div>
          )}

          {/* Camere (fara date de contact pre-claim, invarianta 4.2) — prezentare
              structurata per camera, cu navigare cand sunt multe (item 6).
              Atasamentele (PO r6) aduc schitele + snapshotul PNG al pieselor 3D. */}
          <section className="adm-stack adm-shared">
            <div className="adm-between adm-wrap">
              <h2 className="adm-sectiontitle">{t('sectionRooms')}</h2>
              {/* camera 3D din Studio (feedback PO r3): amplasarea exacta, read-only */}
              <StudioScenesButton scenes={r.studioScenes} />
            </div>
            <RoomSpecNav rooms={r.rooms} />
            {r.rooms.map((room, i) => (
              <RoomSpecCard key={room.id} room={room} index={i + 1} attachments={r.attachments} />
            ))}
            {/* a2: fisierele cererii care nu tin de nicio camera (poze, planuri) — o singura data:
                schitele de camera si imaginea 3D raman in cardurile camerelor */}
            {!r.hasOwnProject && <RequestGeneralFiles rooms={r.rooms} attachments={r.attachments} />}
            {/* inspiratia aleasa de client din galerie (F6), grupata pe camere; notitele sunt mascate pre-claim */}
            <RequestInspirationByRoom photos={r.inspirationPhotos} rooms={r.rooms} />
          </section>
        </div>

        <ClaimPanel request={r} />
      </div>
    </>
  );
}

function Fact({ label, title, children }: { label: string; title?: string; children: ReactNode }) {
  return (
    <div title={title}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

// Un rand din regulile preluarii: bifa = ce primesti, triunghiul = ce risti.
function RuleRow({ tone, children }: { tone: 'ok' | 'warn'; children: ReactNode }) {
  return (
    <li className={tone === 'warn' ? 'adm-caution' : undefined}>
      {tone === 'ok' ? <Check size={16} /> : <TriangleAlert size={16} />}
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
  const apiErr = errorCodeOf(claim.error);
  const apiErrText = apiErr
    ? t.has(`apiErrors.${apiErr}`)
      ? t(`apiErrors.${apiErr}`)
      : t('apiErrors.INTERNAL_ERROR')
    : null;

  // deja preluata de firma: pasul urmator e fisa de lucru (oferta, chat, termen)
  if (request.alreadyClaimedByMyCompany) {
    return (
      <aside aria-label={t('claimPanel.label')} className="adm-card adm-padded adm-stack adm-side-panel">
        <div>
          <Badge tone="green" dot>
            {t('alreadyClaimed')}
          </Badge>
        </div>
        <p>{t('claimPanel.mineHint')}</p>
        <WorksheetButton requestId={request.id} variant="primary" className="adm-full" />
      </aside>
    );
  }

  return (
    <aside aria-label={t('claimPanel.label')} className="adm-card adm-padded adm-stack adm-side-panel">
      <h2 className="adm-sectiontitle">{t('claimPanel.title')}</h2>

      <div className="adm-pairs">
        <Pair name={t('claimPanel.cost')}>{request.creditCost != null ? t('availableCredits', { n: request.creditCost }) : '—'}</Pair>
        {wallet.data && request.creditCost != null && (
          <Pair name={insufficient ? t('balanceLabel') : t('claimPanel.remaining')}>
            <span className={insufficient ? 'adm-error' : undefined}>
              {t('availableCredits', {
                n: insufficient ? wallet.data.available : wallet.data.available - request.creditCost,
              })}
            </span>
          </Pair>
        )}
        <Pair name={t('slots', { active: request.activeClaims, max: request.maxClaims })}>
          <SlotBars filled={request.activeClaims} total={request.maxClaims} />
        </Pair>
        {/* a5: termenul de raspuns se stie inainte de preluare */}
        {request.estimatedSlaDeadlineAt && <Pair name={t('claimPanel.deadline')}>{fmtSla(request.estimatedSlaDeadlineAt)}</Pair>}
      </div>
      {/* PL-3: cererea a venit prin formularul firmei — doar ea o vede, preluarea nu costa credite */}
      {request.direct && <Notice tone="green">{t('directHint')}</Notice>}
      <ClaimCostSource estimateMinRon={request.budgetEstimateMinRon} creditValueRon={creditValueRon} direct={request.direct} />

      <Btn
        variant="primary"
        className="adm-full adm-bigbtn"
        onClick={() => {
          claim.reset();
          setConfirmOpen(true);
        }}
        disabled={claim.isPending || full || insufficient || roleBlocked}
        aria-describedby={roleBlocked ? 'claim-role-blocked' : undefined}
      >
        {claim.isPending ? t('claiming') : full ? t('full') : t('claimPanel.cta')}
      </Btn>
      {roleBlocked && <p id="claim-role-blocked">{t('claimPanel.roleBlocked')}</p>}

      <FirmConfirm
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={t('claimConfirmTitle', { title: plainContactText(request.title) })}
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
          <p className="adm-strong">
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
      </FirmConfirm>

      {/* credite insuficiente: pasul urmator e portofelul, nu butonul de preluare */}
      {insufficient && !apiErr && (
        <Notice tone="red" action={<BtnLink href="/marketplace/wallet">{t('buyCredits')}</BtnLink>}>
          {t('apiErrors.INSUFFICIENT_CREDITS')}
        </Notice>
      )}
      {apiErrText && !confirmOpen && (
        <Notice tone="red" role="alert">
          {apiErrText}
        </Notice>
      )}
      {claim.isSuccess && <Notice tone="green">{t('claimSuccess')}</Notice>}

      {/* E-company-9: ce se intampla cu creditele, pe trei randuri (cost, termen, ce urmeaza),
          fara numere fixe: minutele de retragere gratuita vin din regulile in vigoare */}
      <ul className="adm-checklist">
        <RuleRow tone="ok">
          {t.rich('claimPanel.ruleReserve', {
            b: (chunks) => <b>{chunks}</b>,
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
      <div>
        <FirmRulesLink anchor="sla" className="adm-link">
          {t('claimPanel.rulesLink')} <ArrowRight size={16} />
        </FirmRulesLink>
      </div>
    </aside>
  );
}
