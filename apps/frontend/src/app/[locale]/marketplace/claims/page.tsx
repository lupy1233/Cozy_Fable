'use client';

import type { ClaimSlotDto, ClaimSlotStatus } from '@marketplace/shared';
import { useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { Link } from '@/i18n/routing';
import { RoleOnlyScreen, useRequireAuth } from '@/lib/require-auth';
import { useMyCompany } from '@/hooks/use-company';
import { useMyClaims } from '@/hooks/use-marketplace';
import { useThreads } from '@/hooks/use-chat';
import { isFirmRules, useFirmRules } from '@/hooks/use-legal';
import { useRealtimeSync } from '@/hooks/use-socket';
import { useNow } from '@/hooks/use-now';
import { ContactSafeText } from '@/components/ui/contact-safe-text';
import { isUnauthorizedError } from '@/lib/api';
import { companyCan } from '@/lib/company-permissions';
import { useRelativeTime } from '@/lib/relative-time';
import { compareClaimUrgency, slaPhase, timeLeftUnits, useSlaDateFormat } from '@/lib/sla-deadline';
import { NavCount } from '../../_console/sidebar';
import { FirmLoading } from '../../_firm/firm-loading';
import { Badge, Btn, BtnLink, DataTable, Empty, FormField, Loading, PageHead, SelectInput, Tags } from '../../admin/_ui';
import { AccessBlocked } from '../_components/access-blocked';
import { claimTone } from '../_components/claim-tone';
import { SubscriptionStatusNotice } from '../_components/subscription-status-notice';

// Pagina dedicata preluarilor firmei: cine a preluat, cui e atribuita, in ce stadiu e si
// cat mai e pana la termen. Design 2026-11 (canvas): filtre pe stadiu, numaratoare inversa
// pe termenul SLA, urgentele sus, un singur pas pe rand (fisa de lucru).
type Stage = 'toOffer' | 'offerSent' | 'closed';
type StageFilter = 'all' | Stage;
const STAGES: StageFilter[] = ['all', 'toOffer', 'offerSent', 'closed'];

const stageOf = (status: ClaimSlotStatus): Stage =>
  status === 'ACTIVE' ? 'toOffer' : status === 'OFFER_SENT' ? 'offerSent' : 'closed';

// filtrul "Atribuita lui": oricine / neatribuite / id-ul unui coleg
const ANY = 'ANY';
const NONE = 'NONE';

export default function CompanyClaimsPage() {
  const t = useTranslations('Marketplace');
  const tr = useTranslations('Requests');
  // f4: fara sesiune → login cu intoarcere; alt rol → ecranul „Pagina e doar pentru firme”
  const auth = useRequireAuth('COMPANY_USER');
  const me = auth.me;
  const claims = useMyClaims();
  const threads = useThreads('company');
  // cine poate atribui (OWNER/MANAGER) primeste pasul "Alege responsabilul"
  const company = useMyCompany(me.data?.role === 'COMPANY_USER');
  const firmRules = useFirmRules();
  const relTime = useRelativeTime();
  // E-company-13: numaratoarea si culoarea termenului avanseaza fara reload
  const now = useNow(30_000);
  useRealtimeSync();
  const [stage, setStage] = useState<StageFilter>('all');
  const [assignee, setAssignee] = useState<string>(ANY);

  const rules = isFirmRules(firmRules.data) ? firmRules.data : null;
  const canAssign = companyCan(company.data, 'CLAIMS_ASSIGN');

  // mesaje necitite per claim (idee 1 PO r2) — thread-ul e legat de claim slot
  const unreadByClaim = useMemo(
    () => new Map((threads.data ?? []).map((th) => [th.claimSlotId, th.unreadCount])),
    [threads.data],
  );

  // colegii care au preluari atribuite (pentru filtru), in ordine alfabetica
  const assignees = useMemo(() => {
    const byId = new Map<string, string>();
    for (const c of claims.data ?? []) {
      if (c.assignedToUserId && c.assignedToName) byId.set(c.assignedToUserId, c.assignedToName);
    }
    return Array.from(byId, ([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [claims.data]);
  const hasUnassigned = useMemo(
    () => (claims.data ?? []).some((c) => !c.assignedToUserId),
    [claims.data],
  );

  // responsabilul ingusteaza lista; numerele de pe pastile se calculeaza peste ea
  const scoped = useMemo(
    () =>
      (claims.data ?? []).filter((c) =>
        assignee === ANY ? true : assignee === NONE ? !c.assignedToUserId : c.assignedToUserId === assignee,
      ),
    [claims.data, assignee],
  );
  const counts = useMemo(() => {
    const n: Record<StageFilter, number> = { all: scoped.length, toOffer: 0, offerSent: 0, closed: 0 };
    for (const c of scoped) n[stageOf(c.status)] += 1;
    return n;
  }, [scoped]);
  // urgentele sus: fara responsabil, apoi termenul cel mai apropiat, apoi restul
  const rows = useMemo(
    () => scoped.filter((c) => stage === 'all' || stageOf(c.status) === stage).sort(compareClaimUrgency),
    [scoped, stage],
  );

  const unauthorized = isUnauthorizedError(claims.error);

  // me in eroare → garda duce la login; pana atunci scheletul (ca pe Panou), fara sa montam
  // componentele care cer cont (D1: ele reporneau cererile la fiecare randare)
  if (auth.status === 'loading') return <FirmLoading />;
  if (auth.status === 'wrongRole') return <RoleOnlyScreen role="COMPANY_USER" />;

  return (
    <>
      <PageHead title={t('myClaims.title')} note={t('myClaims.subtitle')} />
      <div className="adm-stack">
        {/* h2: fara abonament lista ramane; mesajul spune doar ce s-a schimbat */}
        <SubscriptionStatusNotice />

        {/* f3: 401 = sesiune pierduta → incarcare (ascultatorul global duce la login), nu eroare */}
        {(claims.isPending || unauthorized) && <Loading rows={6} />}
        {claims.isError && !unauthorized && <AccessBlocked error={claims.error} onRetry={() => void claims.refetch()} />}
        {claims.isSuccess && claims.data.length === 0 && (
          <Empty title={t('myClaims.empty')}>
            <BtnLink variant="primary" href="/marketplace">
              {t('myClaims.emptyCta')}
            </BtnLink>
          </Empty>
        )}

        {claims.data && claims.data.length > 0 && (
          <>
            <div className="adm-between adm-wrap adm-listbar">
              <Tags
                label={t('myClaims.filterLabel')}
                value={stage}
                onChange={setStage}
                options={STAGES.map((s) => ({ value: s, label: t(`myClaims.filter.${s}`), count: counts[s] }))}
              />
              <FormField label={t('myClaims.assignedTo')} className="adm-control">
                <SelectInput id="pr-who" value={assignee} onChange={(e) => setAssignee(e.target.value)}>
                  <option value={ANY}>{t('myClaims.assigneeAny')}</option>
                  {assignees.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                  {hasUnassigned && <option value={NONE}>{t('myClaims.assigneeNone')}</option>}
                </SelectInput>
              </FormField>
            </div>

            {rows.length === 0 ? (
              <Empty title={t('myClaims.emptyFiltered')}>
                <Btn
                  onClick={() => {
                    setStage('all');
                    setAssignee(ANY);
                  }}
                >
                  {t('resetFilters')}
                </Btn>
              </Empty>
            ) : (
              <DataTable
                label={t('myClaims.title')}
                columns={[
                  { label: t('myClaims.request') },
                  { label: t('myClaims.assignedTo') },
                  { label: t('myClaims.stage') },
                  { label: t('myClaims.sla') },
                  { label: t('myClaims.claimed') },
                  { label: t('myClaims.actions'), hidden: true },
                ]}
                rows={rows.map((c) => {
                  const unread = unreadByClaim.get(c.id) ?? 0;
                  const active = c.status === 'ACTIVE';
                  const unassigned = !c.assignedToUserId;
                  const href = `/marketplace/claims/${c.id}`;
                  // un singur pas pe rand, dupa stare
                  const cta = active
                    ? unassigned
                      ? canAssign
                        ? 'assign'
                        : 'open'
                      : 'writeOffer'
                    : c.status === 'OFFER_SENT'
                      ? 'offerAndChat'
                      : 'open';
                  return {
                    id: c.id,
                    cells: [
                      <div key="request">
                        <span className="adm-flex">
                          <Link href={href} className="adm-link">
                            {c.requestTitle ? <ContactSafeText text={c.requestTitle} /> : '—'}
                          </Link>
                          {unread > 0 && <NavCount count={unread} label={t('myClaims.newMessages', { n: unread })} />}
                        </span>
                        <small>
                          {tr(`sizeValue.${c.projectSizeSnapshot}`)} · {t('availableCredits', { n: c.claimCostCreditsSnapshot })}
                        </small>
                      </div>,
                      c.assignedToName ??
                        (unassigned ? <Badge tone={active ? 'orange' : ''}>{t('myClaims.unassigned')}</Badge> : '—'),
                      <Badge key="stage" tone={claimTone(c.status)} dot>
                        {t(`claimStatus.${c.status}`)}
                      </Badge>,
                      <SlaCell key="sla" claim={c} now={now} assignMinutes={rules?.claims.assignDeadlineMinutes ?? null} />,
                      <div key="claimed" className="adm-when">
                        {c.claimedByName ?? '—'}
                        <small>{relTime(c.createdAt)}</small>
                      </div>,
                      <BtnLink key="open" href={href} variant={cta === 'assign' ? 'primary' : 'plain'}>
                        {t(`myClaims.cta.${cta}`)}
                      </BtnLink>,
                    ],
                  };
                })}
              />
            )}
          </>
        )}
      </div>
    </>
  );
}

function SlaLines({
  primary,
  secondary,
  className,
}: {
  primary: string;
  secondary?: string | null;
  className?: string;
}) {
  return (
    <>
      <div className={className}>{primary}</div>
      {secondary && <small>{secondary}</small>}
    </>
  );
}

// E-company-13: termenul conteaza doar cat preluarea e ACTIVA (dupa oferta nu se mai aplica).
// Lista nu are nici momentul penalizarii, nici termenul de atribuire: dupa termen apare doar
// "depasit" (fara numaratoare de gratie), iar fara responsabil apare regula, nu un ceas.
function SlaCell({
  claim,
  now,
  assignMinutes,
}: {
  claim: ClaimSlotDto;
  now: number;
  assignMinutes: number | null;
}) {
  const t = useTranslations('Marketplace');
  const tu = useTranslations('Legal.firmRules.units');
  const fmtSla = useSlaDateFormat();
  const date = claim.slaDeadlineAt ? fmtSla(claim.slaDeadlineAt) : null;
  const dash = <span className="adm-muted">—</span>;

  if (claim.status === 'OFFER_SENT') {
    return (
      <SlaLines
        primary={t('myClaims.slaOfferSent')}
        secondary={t('myClaims.slaNotApplicable')}
        className="adm-muted"
      />
    );
  }
  if (claim.status === 'SLA_EXPIRED') {
    return <SlaLines primary={t('myClaims.slaMissed')} secondary={date} className="adm-strong adm-error" />;
  }
  if (claim.status !== 'ACTIVE') return dash;

  // fara responsabil: preluarea se anuleaza automat — mai urgent decat termenul ofertei
  if (!claim.assignedToUserId) {
    return (
      <SlaLines
        primary={
          assignMinutes != null
            ? t('myClaims.slaUnassignedRule', { minutes: tu('minute', { n: assignMinutes }) })
            : t('myClaims.slaUnassigned')
        }
        secondary={date ? t('myClaims.offerBy', { date }) : null}
        className="adm-strong adm-error"
      />
    );
  }
  if (!claim.slaDeadlineAt) return dash;
  if (claim.slaPaused) {
    return <SlaLines primary={t('myClaims.slaPausedLine')} secondary={date} className="adm-muted" />;
  }

  // fara breachAt in lista, termenul trecut e direct "depasit"
  const phase = slaPhase(claim.slaDeadlineAt, null, now);
  if (phase === 'GRACE' || phase === 'BREACHED') {
    return <SlaLines primary={t('myClaims.slaOverdue')} secondary={date} className="adm-strong adm-error" />;
  }

  const [first, second] = timeLeftUnits(Date.parse(claim.slaDeadlineAt) - now);
  if (!first) return dash;
  const left = second
    ? t('myClaims.slaLeftTwo', {
        a: tu(first.unit, { n: first.n }),
        b: tu(second.unit, { n: second.n }),
      })
    : t('myClaims.slaLeftOne', { a: tu(first.unit, { n: first.n }), count: first.n });
  return (
    <SlaLines
      primary={left}
      secondary={date}
      // chihlimbar in ultimele ore dinaintea termenului (acelasi prag ca emailul de avertizare)
      className={phase === 'SOON' ? 'adm-strong adm-warntext' : 'adm-strong'}
    />
  );
}
