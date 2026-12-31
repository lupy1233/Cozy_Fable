'use client';

import type { ClaimQuoteContextDto } from '@marketplace/shared';
import { Mail, Phone } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useParams } from 'next/navigation';
import { useId, useRef, useState, type ReactNode } from 'react';
import { ApiError, errorCodeOf } from '@/lib/api';
import { companyCan } from '@/lib/company-permissions';
import { plainContactText } from '@/lib/contact-mask';
import { latestVersion } from '@/lib/quote-version';
import { telHref } from '@/lib/tel';
import { cn } from '@/lib/utils';
import { RoleOnlyScreen, useRequireAuth } from '@/lib/require-auth';
import { useMessages, useThreads } from '@/hooks/use-chat';
import { useMyCompany } from '@/hooks/use-company';
import { useAssignClaim } from '@/hooks/use-marketplace';
import { useClaimContext } from '@/hooks/use-quotes';
import { useRealtimeSync } from '@/hooks/use-socket';
import { useNow } from '@/hooks/use-now';
import { useRelativeTime } from '@/lib/relative-time';
import { slaPhase, useDurationLeft, useSlaDateFormat } from '@/lib/sla-deadline';
import { RequestGeneralFiles } from '@/components/configurator/request-general-files';
import { RequestInspirationByRoom } from '@/components/configurator/request-inspiration-by-room';
import { RoomSpecCard, RoomSpecNav } from '@/components/configurator/room-spec-card';
import { useDisplayAddress } from '@/components/configurator/use-display-address';
import { StudioScenesButton } from '@/components/studio/scene-button';
import { ImportFromRequestButton } from '@/components/quoting/import-from-request';
import { ClaimEstimateCard } from '@/components/quoting/claim-estimate';
import { ContactSafeText } from '@/components/ui/contact-safe-text';
import { Tabs } from '@/components/ui/tabs';
import { ChatPanel } from '../../../_components/chat-panel';
import { AgreementCard } from '../../../_components/agreement-card';
import { ClaimLifecyclePanel } from '../../../_components/claim-lifecycle-panel';
import { FirmRulesLink } from '../../../_components/firm-rules-link';
import { ProjectCasePanel } from '../../../_components/project-case-panel';
import {
  canEditExecutionStages,
  ClaimCompletionCard,
  DeliverProjectButton,
  ExecutionStagesPanel,
  FirmProjectBadge,
  FirmProjectStatus,
  firmProjectState,
} from '../../../_components/claim-completion-card';
import { NavCount } from '../../../_console/sidebar';
import { Trail } from '../../../_console/trail';
import { BackLink } from '../../../_firm/back-link';
import { FirmLoading } from '../../../_firm/firm-loading';
import { Badge, Btn, Card, Empty, FormField, LoadFailed, Loading, Notice, PageHead, SelectInput } from '../../../admin/_ui';
import { claimTone } from '../../_components/claim-tone';
import { SubscriptionStatusNotice } from '../../_components/subscription-status-notice';
import { OfferBuilder } from '../../../_components/offer-builder';
import { OfferCard } from '../../../_components/offer-card';
import { useBudgetFormat } from '@/hooks/use-budget-format';
import { RequestChangesNotice } from './request-changes-notice';
import { ClientDataRevealButton } from './client-data-reveal-button';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

// Taburile fisei (design 2026-11). Valorile apar si in URL (?tab=), deci raman stabile.
const TAB_IDS = ['offer', 'chat', 'project', 'lifecycle'] as const;
type TabId = (typeof TAB_IDS)[number];

// Tabul deschis implicit = cel cu pasul urmator al firmei: fara oferta, cu o modificare ceruta,
// cu oferta expirata sau acceptata (livrare / caz raportat) → "Oferta"; oferta trimisa si nimic
// de facut pe ea → "Conversatie" (se asteapta clientul, discutia e pasul urmator).
function nextStepTab(c: ClaimQuoteContextDto): TabId {
  const q = c.quote;
  if (!q || !c.threadId || q.status !== 'SENT') return 'offer';
  const pendingChange = q.versions.some((v) => v.changeRequest?.status === 'PENDING');
  return pendingChange || latestVersion(q)?.isExpired ? 'offer' : 'chat';
}

// ?tab= din URL (linkurile fara parametru cad pe tabul implicit). Citit o singura data, la
// montarea fisei — fisa se monteaza doar in browser, dupa ce contextul a fost incarcat.
function readUrlTab(): TabId | null {
  if (typeof window === 'undefined') return null;
  const raw = new URLSearchParams(window.location.search).get('tab');
  return TAB_IDS.find((id) => id === raw) ?? null;
}

// Fisa de lucru a firmei pe o preluare (design 2026-11): antet cu starea preluarii, bara de
// lucru (atribuire + termen SLA + buget), apoi taburi — oferta, conversatia, proiectul
// clientului, clarificari si retragere — cu clientul si ultimele mesaje mereu alaturi.
export default function CompanyClaimPage() {
  const t = useTranslations('Quotes');
  const params = useParams<{ claimSlotId: string }>();
  const claimSlotId = params.claimSlotId;
  const ta = useTranslations('Access');
  // f4: fara sesiune → login cu intoarcere („Deschide lucrarea” din e-mail); alt rol → ecranul de acces
  const auth = useRequireAuth('COMPANY_USER');
  const ctx = useClaimContext(claimSlotId);
  const company = useMyCompany();
  useRealtimeSync();

  if (auth.status === 'wrongRole') return <RoleOnlyScreen role="COMPANY_USER" />;
  // e1 / f3: sesiunea a expirat (401) → ramanem pe incarcare; garda / ascultatorul duc la login.
  // f4: o eroare inainte sa stim cine e omul tot incarcare (vizitatorul nu vede „nu exista”)
  if (
    ctx.isPending ||
    (ctx.error instanceof ApiError && ctx.error.status === 401) ||
    (ctx.isError && auth.status === 'loading')
  ) {
    return <FirmLoading />;
  }
  if (ctx.isError || !ctx.data) {
    // f4: 403/404 = preluarea nu exista sau e a altei firme; orice alta eroare se poate reincerca
    const missing = !ctx.isError || (ctx.error instanceof ApiError && [403, 404].includes(ctx.error.status));
    if (!missing) return <LoadFailed onRetry={() => void ctx.refetch()} />;
    return (
      <Empty title={ta('claimNotYours')}>
        <p>{ta('claimNotYoursHint')}</p>
        <BackLink href="/marketplace/claims">{t('backToClaims')}</BackLink>
      </Empty>
    );
  }

  const c = ctx.data;
  const isManager = company.data?.myRole === 'OWNER' || company.data?.myRole === 'MANAGER';
  // E-company-3: preluare inchisa sau cerere stearsa → doar rezumatul (lipsa = FULL, imagine veche)
  if (c.visibility === 'REDACTED' || c.visibility === 'TOMBSTONE') {
    return <ClosedClaimSummary ctx={c} />;
  }
  // e1-2: aceeasi regula ca serverul (setExecutionStage = accesul la fisa de lucru): fisa completa
  // (aici visibility e FULL) si nu „angajat limitat pe preluarea altcuiva” (NOT_ASSIGNED_TO_YOU).
  // Restul cazurilor le prinde mesajul de la 403.
  const canEditStages = canEditExecutionStages(c);
  return <ClaimWorkspace ctx={c} isManager={isManager} canEditStages={canEditStages} />;
}

function ClaimWorkspace({
  ctx: c,
  isManager,
  canEditStages,
}: {
  ctx: ClaimQuoteContextDto;
  isManager: boolean;
  canEditStages: boolean;
}) {
  const t = useTranslations('Quotes');
  const tm = useTranslations('Marketplace');
  const threads = useThreads('company');
  const panelId = useId();
  const tabsRef = useRef<HTMLDivElement>(null);
  // tabul se fixeaza la montare: nu sare singur cand contextul se reimprospateaza (ex. dupa trimiterea ofertei)
  const [tab, setTab] = useState<TabId>(() => readUrlTab() ?? nextStepTab(c));
  const hasChat = !!c.threadId;
  const current: TabId = tab === 'chat' && !hasChat ? 'offer' : tab;
  // mesaje necitite pe conversatia acestei preluari (acelasi contor ca in lista de preluari)
  const thread = threads.data?.find((th) => th.claimSlotId === c.claimSlotId), unread = thread?.unreadCount ?? 0;

  // E-admin-platform-3: castigatorul vede acordul si poate raporta un proiect blocat
  const isWinner = c.quote?.status === 'ACCEPTED';
  const projectActive = c.requestStatus === 'ACCEPTED' || c.requestStatus === 'IN_EXECUTION';
  // OR-5: camerele cererii pentru propunerea AI (cele cu piesa 3D intra de obicei prin „piesele clientului”)
  const aiRooms = c.detail.rooms.map((r) => ({ id: r.id, roomType: r.roomType, has3d: !!((r.answers as Record<string, unknown> | null)?.config3d || (r.answers as Record<string, unknown> | null)?.kitchen3d) }));

  const selectTab = (next: TabId) => {
    setTab(next);
    // tabul ramane in URL fara navigare (reincarcarea si linkul copiat pastreaza tabul)
    const url = new URL(window.location.href);
    url.searchParams.set('tab', next);
    window.history.replaceState(null, '', url);
  };
  const openChat = () => {
    selectTab('chat');
    // pe mobil cardul "Ultimele mesaje" e sub panou: readucem taburile in ecran
    tabsRef.current?.scrollIntoView({ block: 'nearest' });
  };

  const tabs: { value: TabId; label: ReactNode }[] = [
    { value: 'offer', label: t('offerSection') },
    ...(hasChat
      ? [
          {
            value: 'chat' as const,
            label: (
              <span className="adm-flex">
                {t('workspace.tabChat')}
                <NavCount count={unread} label={tm('myClaims.newMessages', { n: unread })} />
              </span>
            ),
          },
        ]
      : []),
    { value: 'project', label: t('workspace.tabProject') },
    { value: 'lifecycle', label: t('workspace.tabLifecycle') },
  ];

  return (
    <div className="adm-col">
      <ClaimHeader ctx={c} />
      {/* h2: fara abonament preluarea in curs se poate termina; mesajul spune ce s-a schimbat */}
      <SubscriptionStatusNotice />

      <WorkBar ctx={c} />

      {/* e3: clientul a editat cererea dupa preluare — ce s-a schimbat (doar daca e cazul) */}
      <RequestChangesNotice claimSlotId={c.claimSlotId} />

      <div ref={tabsRef} className="adm-tabs">
        <Tabs
          tabs={tabs}
          current={current}
          onChange={(value) => {
            const next = TAB_IDS.find((id) => id === value);
            if (next) selectTab(next);
          }}
          panelId={panelId}
          label={t('workspace.tabsLabel')}
          className="mb-0"
          scrollable
        />
      </div>

      <div className="adm-withside adm-worksheet">
        {/* Toate panourile raman montate (cele inactive sunt doar ascunse): oferta inceputa,
            intrebarea scrisa sau mesajul neterminat nu se pierd cand firma schimba tabul. */}
        <div
          id={panelId}
          role="tabpanel"
          aria-labelledby={`${panelId}-tab-${current}`}
          className="adm-shared"
        >
          <div className={current === 'offer' ? 'adm-stack' : 'hidden'}>
            {/* OR-5a: piesele 3D ale clientului in proiectul de ofertare (doar cererea vazuta intreg) */}
            {c.visibility === 'FULL' && <ImportFromRequestButton claimSlotId={c.claimSlotId} claimStatus={c.claimStatus} rooms={aiRooms} visible={current === 'offer'} />}
            {/* OR-8a: estimarea cu preturile firmei, cu „Pe ce se bazează” (doar cererea vazuta intreg) */}
            {c.visibility === 'FULL' && <ClaimEstimateCard claimSlotId={c.claimSlotId} claimStatus={c.claimStatus} visible={current === 'offer'} />}
            {isWinner && c.quote && <AgreementCard quote={c.quote} requestStatus={c.requestStatus} mode="company" />}
            {c.quote ? (
              <OfferCard
                quote={c.quote}
                mode="company"
                includesPaidDesign={c.includesPaidDesign}
                rooms={c.rooms}
                firmActions={c.firmActions}
                slaPaused={c.slaPaused}
                // a7: dialogul de retragere arata termenul de pe aceeasi sursa ca fisa
                slaDeadlineAt={c.slaDeadlineAt}
                headingLevel="h2"
              />
            ) : (
              <OfferBuilder
                kind="create"
                claimSlotId={c.claimSlotId}
                includesPaidDesign={c.includesPaidDesign}
                rooms={c.rooms}
              />
            )}
            {/* e1-2: „Ce urmeaza” pentru firma — etapele informative, vazute de client */}
            {isWinner && (
              <ExecutionStagesPanel requestId={c.requestId} requestStatus={c.requestStatus} canEdit={canEditStages} />
            )}
            {/* E-company-1: livrarea o marcheaza doar OWNER/MANAGER, pe castigator inca deschis */}
            {c.quote?.status === 'ACCEPTED' &&
              c.claimStatus === 'OFFER_SENT' &&
              (c.requestStatus === 'ACCEPTED' || c.requestStatus === 'IN_EXECUTION') &&
              isManager && <DeliverProjectButton requestId={c.requestId} />}
            {isWinner && (projectActive || c.projectCase?.status === 'CLOSED_PROJECT_CANCELLED') && (
              <ProjectCasePanel
                requestId={c.requestId}
                projectCase={c.projectCase}
                canAct={isManager && projectActive}
              />
            )}
            {/* e2: dupa finalizare — livrare confirmata + recenzia primita */}
            {isWinner && <ClaimCompletionCard requestId={c.requestId} requestStatus={c.requestStatus} />}
          </div>

          {c.threadId && (
            <div className={current === 'chat' ? undefined : 'hidden'}>
              <h2 className="sr-only">{t('workspace.tabChat')}</h2>
              <ChatPanel
                threadId={c.threadId}
                mode="company"
                readOnly={thread?.readOnly}
                counterpartName={c.client?.name || undefined}
                messagesClassName="min-h-[320px] max-h-[60vh]"
              />
            </div>
          )}

          <div className={current === 'project' ? 'adm-col' : 'hidden'}>
            <section className="adm-stack">
              <h2 className="adm-sectiontitle">{t('workspace.roomsSection')}</h2>
              {/* camera 3D din Studio (feedback PO r3) — amplasarea clientului */}
              <StudioScenesButton scenes={c.detail.studioScenes} />
              {c.visibility === 'FULL' && <ImportFromRequestButton claimSlotId={c.claimSlotId} claimStatus={c.claimStatus} rooms={aiRooms} visible={current === 'project'} />}
              <RoomSpecNav rooms={c.detail.rooms} />
              {c.detail.rooms.map((room, i) => (
                <RoomSpecCard key={room.id} room={room} index={i + 1} attachments={c.detail.attachments} />
              ))}
            </section>

            {/* inspiratia clientului, grupata pe camere, langa camere (E-client-34) */}
            <RequestInspirationByRoom photos={c.detail.inspirationPhotos} rooms={c.detail.rooms} />

            {/* a2: aceeasi componenta ca pe pagina din piata (fisierele nereferite de camere) */}
            <RequestGeneralFiles rooms={c.detail.rooms} attachments={c.detail.attachments} />
          </div>

          <div className={current === 'lifecycle' ? undefined : 'hidden'}>
            <ClaimLifecyclePanel ctx={c} />
          </div>
        </div>

        <aside className="adm-col">
          <ClientCard ctx={c} />
          {c.threadId && current !== 'chat' && <RecentMessages threadId={c.threadId} onOpenChat={openChat} />}
          <ClientNote ctx={c} />
        </aside>
      </div>
    </div>
  );
}

// Antetul fisei: inapoi la preluari, titlul cererii si starea preluarii langa titlu.
function ClaimHeader({ ctx, subtitle }: { ctx: ClaimQuoteContextDto; subtitle?: ReactNode }) {
  const t = useTranslations('Quotes');
  const tm = useTranslations('Marketplace');
  // e1: pe castigator insigna arata starea proiectului, nu „Ofertă trimisă”
  const project = ctx.quote?.status === 'ACCEPTED' ? firmProjectState(ctx.requestStatus) : null;
  return (
    <div>
      <Trail>{plainContactText(ctx.requestTitle)}</Trail>
      <BackLink href="/marketplace/claims">{t('backToClaims')}</BackLink>
      <PageHead
        title={<ContactSafeText text={ctx.requestTitle} />}
        note={subtitle}
        badge={
          project ? (
            <FirmProjectBadge state={project} />
          ) : (
            <Badge tone={claimTone(ctx.claimStatus)} dot>
              {tm(`claimStatus.${ctx.claimStatus}`)}
            </Badge>
          )
        }
      />
    </div>
  );
}

// E-company-3 (docs/03 4.2): preluarea nu mai ocupa locul (REDACTED) sau clientul a sters
// cererea (TOMBSTONE) — titlul, localitatea, stadiul si oferta proprie, fara actiuni, chat,
// date de contact, camere sau fisiere.
function ClosedClaimSummary({ ctx: c }: { ctx: ClaimQuoteContextDto }) {
  const t = useTranslations('Quotes');
  const isWinner = c.quote?.status === 'ACCEPTED';
  // b12: fara "Bucuresti, Bucuresti"
  const place = useDisplayAddress()({ city: c.detail.city, county: c.detail.county });
  return (
    <div className="adm-col adm-medium">
      <ClaimHeader ctx={c} subtitle={place || undefined} />

      <Notice tone="blue">{t(c.visibility === 'TOMBSTONE' ? 'workspace.tombstoneNotice' : 'workspace.redactedNotice')}</Notice>

      <section className="adm-stack adm-shared">
        <h2 className="adm-sectiontitle">{t('offerSection')}</h2>
        {isWinner && c.quote && <AgreementCard quote={c.quote} requestStatus={c.requestStatus} mode="company" />}
        {c.quote ? (
          <OfferCard
            quote={c.quote}
            mode="company"
            includesPaidDesign={c.includesPaidDesign}
            rooms={c.rooms}
            readOnly
            // e4: oferta retrasa pentru ca clientul a sters cererea — spunem motivul, nu doar „Retrasă”
            statusLabel={
              c.visibility === 'TOMBSTONE' && c.quote.status === 'WITHDRAWN' ? t('requestDeletedByClient') : undefined
            }
          />
        ) : (
          <p>{t('workspace.noOwnOffer')}</p>
        )}
        {isWinner && c.projectCase && (
          <ProjectCasePanel requestId={c.requestId} projectCase={c.projectCase} canAct={false} />
        )}
      </section>
    </div>
  );
}

// Randul mare al termenului: "Mai sunt 1 zi si 4 ore" / "Mai sunt 5 ore" / "Mai este o ora".
// `count` alege doar acordul verbului (este / sunt); durata propriu-zisa vine in `left`.
function useSlaLeftLine(): (ms: number) => string {
  const t = useTranslations('Quotes');
  const durationLeft = useDurationLeft();
  return (ms: number) => {
    if (ms >= DAY_MS) {
      const days = Math.floor(ms / DAY_MS);
      const hours = Math.floor((ms % DAY_MS) / HOUR_MS);
      return t('workspace.slaLeft', {
        count: hours === 0 ? days : 2,
        left: t('workspace.daysHours', { days, hours }),
      });
    }
    // aceeasi rotunjire ca useDurationLeft: >= 1h → ore (in sus), altfel minute (minim 1)
    const count = ms >= HOUR_MS ? Math.ceil(ms / HOUR_MS) : Math.max(1, Math.ceil(ms / 60_000));
    return t('workspace.slaLeft', { count, left: durationLeft(ms) });
  };
}

// regula de culoare a consolei: portocaliu = e randul firmei, rosu = termen depasit,
// albastru = pauza (se asteapta clientul); fara culoare = nimic de urmarit
type SlaTone = '' | 'orange' | 'red' | 'blue';

// Bara de lucru: atribuirea (cine lucreaza — editabila de owner/manager),
// termenul SLA si bugetul. Neatribuit = stare de alarma (auto-anulare la 1h).
function WorkBar({ ctx }: { ctx: ClaimQuoteContextDto }) {
  const t = useTranslations('Quotes');
  const tm = useTranslations('Marketplace');
  const tl = useTranslations('Lifecycle');
  const relTime = useRelativeTime();
  const fmtSla = useSlaDateFormat();
  const durationLeft = useDurationLeft();
  const slaLeftLine = useSlaLeftLine();
  // E-company-13: re-randare la 30 s → numaratorile ("Mai sunt 42 de minute") si fazele SLA avanseaza singure
  const now = useNow(30_000);
  const company = useMyCompany();
  const assign = useAssignClaim();

  const active = ctx.claimStatus === 'ACTIVE';
  // E-admin-platform-58: aceeasi regula ca ClaimsService.assign (CLAIMS_ASSIGN = OWNER/MANAGER)
  const canAssign = active && companyCan(company.data, 'CLAIMS_ASSIGN');
  const unassigned = !ctx.assignment.assignedTo;
  const err = errorCodeOf(assign.error);
  const assignDue =
    ctx.assignment.assignDeadlineAt != null && Date.parse(ctx.assignment.assignDeadlineAt) <= now;
  // SLA conteaza doar cat slotul e ACTIVE (procesorul SLA iese altfel) si nu e pe pauza
  const phase =
    active && ctx.slaDeadlineAt && !ctx.slaPaused
      ? slaPhase(ctx.slaDeadlineAt, ctx.firmActions.slaBreachAt, now)
      : null;
  const late = phase === 'GRACE' || phase === 'BREACHED';
  // e1: pe castigator celula termenului arata starea proiectului (livrata = se asteapta clientul)
  const project = !active && ctx.quote?.status === 'ACCEPTED' ? firmProjectState(ctx.requestStatus) : null;
  const slaTone: SlaTone = project
    ? project === 'delivered'
      ? 'blue'
      : ''
    : !active || !ctx.slaDeadlineAt
      ? ''
      : ctx.slaPaused
        ? 'blue'
        : late
          ? 'red'
          : 'orange';

  return (
    <Card aria-label={t('workspace.statusLabel')} className="adm-workbar">
      <div>
        {canAssign ? (
          <FormField label={t('workspace.assignLabel')}>
            <SelectInput
              value={ctx.assignment.assignedTo?.userId ?? ''}
              disabled={assign.isPending}
              onChange={(e) => {
                if (e.target.value) {
                  assign.mutate({ claimId: ctx.claimSlotId, assignToUserId: e.target.value });
                }
              }}
            >
              <option value="" disabled>
                {t('workspace.unassigned')}
              </option>
              {company.data?.members.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.name}
                </option>
              ))}
            </SelectInput>
          </FormField>
        ) : (
          <>
            <small>{t('workspace.assignLabel')}</small>
            <p className="adm-figure">{ctx.assignment.assignedTo?.name ?? t('workspace.unassigned')}</p>
          </>
        )}
        {unassigned && active && ctx.assignment.assignDeadlineAt && (
          <small className={assignDue ? 'adm-error' : 'adm-warntext'}>
            {assignDue
              ? t('workspace.autoCancelDue')
              : t('workspace.autoCancel', { time: relTime(ctx.assignment.assignDeadlineAt) })}
          </small>
        )}
        {/* a5: atribuirea esuata = alerta vizibila langa lista, cu textul codului primit; lista e
            controlata de ctx, deci arata in continuare responsabilul real */}
        {err && (
          <Notice tone="red" role="alert" title={t('workspace.assignFailedTitle')}>
            {tm.has(`apiErrors.${err}`) ? tm(`apiErrors.${err}`) : tm('apiErrors.INTERNAL_ERROR')}
          </Notice>
        )}
        {ctx.assignment.claimedBy && (
          <small>{t('workspace.claimedByAt', { name: ctx.assignment.claimedBy.name, time: relTime(ctx.claimedAt) })}</small>
        )}
      </div>

      <div className={slaTone ? `adm-${slaTone}` : undefined}>
        {project ? (
          <FirmProjectStatus requestId={ctx.requestId} state={project} />
        ) : (
          <>
            <small>{t('workspace.slaLabel')}</small>
            {!active ? (
              // oferta trimisa / preluare inchisa: termenul SLA nu mai are obiect
              <p>
                {ctx.claimStatus === 'OFFER_SENT' || ctx.claimStatus === 'COMPLETED' ? t('workspace.slaOfferSent') : '—'}
              </p>
            ) : !ctx.slaDeadlineAt ? (
              <p>—</p>
            ) : (
              <>
                <p className="adm-figure">
                  {ctx.slaPaused
                    ? t('workspace.slaPaused')
                    : late
                      ? t('workspace.slaOverdue')
                      : slaLeftLine(Date.parse(ctx.slaDeadlineAt) - now)}
                </p>
                {ctx.slaPaused && <small>{t('confirm.withdrawSlaPaused')}</small>}
                {phase === 'GRACE' && ctx.firmActions.slaBreachAt && (
                  <small className="adm-strong">
                    {t('workspace.slaGraceLeft', {
                      left: durationLeft(Date.parse(ctx.firmActions.slaBreachAt) - now),
                    })}
                  </small>
                )}
                {phase === 'BREACHED' && <small className="adm-strong">{t('workspace.slaBreached')}</small>}
                <small>
                  {fmtSla(ctx.slaDeadlineAt)} ·{' '}
                  <FirmRulesLink anchor="sla" className="adm-textlink">
                    {tl('rulesSlaLink')}
                  </FirmRulesLink>
                </small>
              </>
            )}
          </>
        )}
      </div>

      <div>
        <BudgetLine ctx={ctx} />
      </div>
    </Card>
  );
}

function BudgetLine({ ctx }: { ctx: ClaimQuoteContextDto }) {
  const t = useTranslations('Quotes');
  const tr = useTranslations('Requests');
  const d = ctx.detail;
  // b11 / M2: 'Bugetul declarat de client' doar cand clientul a ales suma; suma in lei, acelasi
  // format ca in Sumar si in piata, sau 'Buget nedeclarat' (fara trepte)
  const budgetFormat = useBudgetFormat();
  return (
    <>
      <small>{budgetFormat.firmLabel(d)}</small>
      <p className="adm-figure">{budgetFormat.firmAmount(d)}</p>
      <small>
        {d.deadlineBucket
          ? t('workspace.deadlineLine', { deadline: tr(`deadline.${d.deadlineBucket}`) })
          : tr('deadline.none')}
      </small>
    </>
  );
}

// Cardul clientului (PO r6): numele si caile de contact alese in cerere —
// vizibile DOAR cat timp claim-ul e activ pe cerere si doar membrilor care au voie (E-company-3).
function ClientCard({ ctx }: { ctx: ClaimQuoteContextDto }) {
  const t = useTranslations('Quotes');
  // b12: oras / judet / tara fara dubluri
  const displayAddress = useDisplayAddress();
  const relTime = useRelativeTime();
  const titleId = useId();
  if (!ctx.client) {
    let text: string;
    switch (ctx.clientHiddenReason) {
      case 'NOT_ASSIGNED_TO_YOU':
        text = t('workspace.clientHiddenNotAssigned');
        break;
      case 'REVEAL_PENDING':
        text = ctx.clientVisibleFrom
          ? t('workspace.clientHiddenRevealPending', { time: relTime(ctx.clientVisibleFrom) })
          : t('workspace.clientHidden');
        break;
      case 'RETENTION_EXPIRED':
        text = t('workspace.clientHiddenRetention');
        break;
      default:
        text = t('workspace.clientHidden');
    }
    return (
      <Card aria-labelledby={titleId} className="adm-padded adm-stack">
        <h2 id={titleId} className="adm-cardtitle">
          {t('workspace.clientSection')}
        </h2>
        <p>{text}</p>
        {/* PL-2 (D-OR-34): datele apar singure la finalul gratiei sau la "Vezi datele acum" */}
        {ctx.clientHiddenReason === 'REVEAL_PENDING' && (
          <ClientDataRevealButton
            claimSlotId={ctx.claimSlotId}
            visibleFrom={ctx.clientVisibleFrom}
            canRevealNow={ctx.clientDataReveal?.canRevealNow === true}
          />
        )}
      </Card>
    );
  }
  const name = ctx.client.name.trim();
  return (
    <Card aria-labelledby={titleId} className="adm-padded adm-stack">
      <div>
        <small id={titleId}>{t('workspace.clientSection')}</small>
        <h2 className="adm-cardtitle">{name || '—'}</h2>
      </div>
      <ul className="adm-contacts">
        {ctx.client.contacts.map((c) => (
          <li key={c.id}>
            <a href={c.channel === 'EMAIL' ? `mailto:${c.value}` : telHref(c.value)} className="adm-link">
              {c.channel === 'EMAIL' ? <Mail size={16} /> : <Phone size={16} />}
              {c.value}
            </a>
          </li>
        ))}
        {ctx.detail.addressText && (
          <li>
            {/* b12: blocul / apartamentul vin goale fara acces, ca strada */}
            {[ctx.detail.addressText, ctx.detail.addressDetails].filter(Boolean).join(', ')}
            <small>{displayAddress({ city: ctx.detail.city, county: ctx.detail.county, country: ctx.detail.country })}</small>
          </li>
        )}
      </ul>
      <small>{t('workspace.clientPrivacyNote')}</small>
    </Card>
  );
}

// "Ultimele mesaje": ultimele doua mesaje din conversatia preluarii + drumul scurt spre tabul
// de conversatie. Nu marcheaza nimic drept citit (asta face doar panoul de chat cand e vizibil).
function RecentMessages({ threadId, onOpenChat }: { threadId: string; onOpenChat: () => void }) {
  const t = useTranslations('Quotes');
  const tmsg = useTranslations('Messages');
  const relTime = useRelativeTime();
  const messages = useMessages(threadId, 'company');
  const titleId = useId();
  const recent = (messages.data ?? []).slice(-2);
  const last = recent[recent.length - 1];
  return (
    <Card aria-labelledby={titleId} className="adm-padded adm-stack">
      <h2 id={titleId} className="adm-cardtitle">
        {t('workspace.recentMessages')}
      </h2>
      {messages.isPending ? (
        <Loading rows={2} className="adm-inner" />
      ) : messages.isError ? null : recent.length === 0 ? (
        <p>{tmsg('noMessagesYet')}</p>
      ) : (
        <>
          {recent.map((m) => (
            <p key={m.id} className={cn('adm-bubble', m.isMine && 'adm-mine')}>
              <span className="adm-clamp">{m.body ? <ContactSafeText text={m.body} /> : tmsg('attachmentOnly')}</span>
            </p>
          ))}
          {last && (
            <small>
              {last.senderName} · {relTime(last.createdAt)}
            </small>
          )}
        </>
      )}
      <Btn onClick={onOpenChat}>{t('workspace.replyInChat')}</Btn>
    </Card>
  );
}

// "Mesajul clientului": descrierea cererii + etichetele cheie ale proiectului.
function ClientNote({ ctx }: { ctx: ClaimQuoteContextDto }) {
  const t = useTranslations('Quotes');
  const tm = useTranslations('Marketplace');
  const titleId = useId();
  const d = ctx.detail;
  if (!d.description && !ctx.includesPaidDesign && !d.hasOwnProject) return null;
  return (
    <Card aria-labelledby={titleId} className="adm-padded adm-stack">
      <h2 id={titleId} className="adm-cardtitle">
        {t('workspace.descriptionLabel')}
      </h2>
      {d.description ? (
        <p className="adm-quote adm-prewrap">
          <ContactSafeText text={d.description} />
        </p>
      ) : (
        <p>{t('workspace.noDescription')}</p>
      )}
      {(ctx.includesPaidDesign || d.hasOwnProject) && (
        <div className="adm-flex adm-wrap">
          {ctx.includesPaidDesign && <Badge tone="green">{tm('includesPaidDesign')}</Badge>}
          {d.hasOwnProject && <Badge tone="blue">{tm('hasOwnProject')}</Badge>}
        </div>
      )}
    </Card>
  );
}
