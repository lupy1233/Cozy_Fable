'use client';

import { isValidRoCui, type CompanyRiskFlag } from '@marketplace/shared';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, ImageOff, TriangleAlert } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useParams } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { useAdminCompany, useApproveCompany, useRejectCompany } from '@/hooks/use-company';
import { useAdminCompanySite } from '@/hooks/use-company-site-photos';
import { useRelativeTime } from '@/lib/relative-time';
import { APP_TIME_ZONE } from '@/lib/sla-deadline';
import { CompanyStatusBadge, RiskFlags } from '../../_components/company-status';
import { Trail } from '../../../_console/trail';
import { Badge, Btn, BtnLink, Card, ConfirmDialog, Empty, FormField, Head, Loading, Notice, PageHead, Pair, TextArea, type Tone } from '../../_ui';
import { BrandedFormPanel } from './branded-form-panel';
import { UNSUSPEND_REASON_MIN, useUnsuspendCompanyWithReason } from './use-unsuspend-company';

const REJECT_REASON_MIN = 3;

type Decision = 'approve' | 'reject' | 'unsuspend';

const MEMBER_ROLE_TONE: Record<string, Tone> = { OWNER: 'orange', MANAGER: 'green' };

// Fisa unei firme: dovezile in stanga (date, membri, locatii, portofoliu), decizia in dreapta.
// Orice decizie cere o confirmare care spune ce urmeaza.
export default function AdminCompanyDetailPage() {
  const t = useTranslations('AdminCompanies');
  const tc = useTranslations('Company');
  const format = useFormatter();
  const relative = useRelativeTime();
  const qc = useQueryClient();
  const { id } = useParams<{ id: string }>();
  const detail = useAdminCompany(id);
  const site = useAdminCompanySite(id);
  const approve = useApproveCompany();
  const reject = useRejectCompany();
  const unsuspend = useUnsuspendCompanyWithReason();
  const [reason, setReason] = useState('');
  // motivul ridicarii suspendarii, scris in dialogul de confirmare
  const [unsuspendReason, setUnsuspendReason] = useState('');
  // `decision` ramane setat si dupa inchidere, ca textul dialogului sa nu dispara in animatia de iesire
  const [decision, setDecision] = useState<Decision>('approve');
  const [confirmOpen, setConfirmOpen] = useState(false);

  if (detail.isPending) return <Loading rows={10} />;
  if (!detail.data)
    return (
      <Empty title={t('empty')}>
        <BtnLink variant="link" href="/admin/companies">
          <ArrowLeft size={16} />
          {t('back')}
        </BtnLink>
      </Empty>
    );

  const c = detail.data;
  const pending = c.status === 'PENDING_VERIFICATION';
  const busy = approve.isPending || reject.isPending || unsuspend.isPending;
  // dupa o decizie reusita starea se reincarca; pana atunci butoanele raman oprite (fara dubla trimitere)
  const decided = approve.isSuccess || reject.isSuccess;
  const reasonOk = reason.trim().length >= REJECT_REASON_MIN;
  const unsuspendReasonOk = unsuspendReason.trim().length >= UNSUSPEND_REASON_MIN;

  const filled = (v: string | null | undefined) => !!v && v.trim().length > 0;
  const identityComplete = [c.name, c.cui, c.regComNumber, c.addressText, c.city, c.county].every(filled);
  // cifra de control a CUI-ului (acelasi algoritm ca la datele fiscale ale platformei)
  const cuiOk = isValidRoCui(c.cui);

  const date = (iso: string) => format.dateTime(new Date(iso), { dateStyle: 'medium', timeZone: APP_TIME_ZONE });
  const dateTime = (iso: string) => format.dateTime(new Date(iso), { dateStyle: 'medium', timeStyle: 'short', timeZone: APP_TIME_ZONE });

  const openDecision = (kind: Decision) => {
    approve.reset();
    reject.reset();
    unsuspend.reset();
    setDecision(kind);
    setConfirmOpen(true);
  };
  const onDecided = () => {
    setConfirmOpen(false);
    // contorul „firme de verificat” din meniu si din tabloul de bord vine din KPI
    void qc.invalidateQueries({ queryKey: ['admin', 'kpi'] });
  };
  const runDecision = () => {
    if (decision === 'approve') approve.mutate(id, { onSuccess: onDecided });
    else if (decision === 'reject') reject.mutate({ id, reason }, { onSuccess: onDecided });
    else if (unsuspendReasonOk) unsuspend.mutate({ id, reason: unsuspendReason }, { onSuccess: onDecided });
  };
  const failed = { approve, reject, unsuspend }[decision].isError;

  return (
    <>
      <Trail>{c.name}</Trail>
      <PageHead
        title={c.name}
        badge={<CompanyStatusBadge status={c.status} />}
        note={`${t('cui')} ${c.cui} · ${t('registeredWhen', { when: relative(c.createdAt) })}${pending ? ` ${t('decisionIntro')}` : ''}`}
      />
      <div className="adm-withside">
        {/* dovezile */}
        <div className="adm-col">
          <Panel id="identity" title={t('identity.title')}>
            <Pair name={t('cui')}>
              <span className="adm-actions adm-end">
                <Badge tone={cuiOk ? 'green' : 'orange'}>{cuiOk ? t('identity.cuiValid') : t('identity.cuiInvalid')}</Badge>
                {c.cui}
              </span>
            </Pair>
            <Pair name={tc('regComNumber')}>{c.regComNumber}</Pair>
            <Pair name={tc('addressText')}>
              {c.addressText}, {c.city}, {c.county}
            </Pair>
            <Pair name={tc('vatPayer')}>{c.isVatPayer ? t('yes') : t('no')}</Pair>
            <Pair name={t('registered')}>
              <time dateTime={c.createdAt}>{dateTime(c.createdAt)}</time>
            </Pair>
            <Pair name={t('riskFlags')}>
              <RiskFlags flags={(c.riskFlags ?? []) as CompanyRiskFlag[]} />
            </Pair>
          </Panel>

          <Panel id="members" title={t('members')} count={c.members.length}>
            {c.members.length === 0 && <p>{t('noMembers')}</p>}
            {c.members.map((m) => (
              <Pair
                key={m.id}
                name={
                  <>
                    <b>{m.name}</b> ·{' '}
                    <a href={`mailto:${m.email}`} className="adm-link">
                      {m.email}
                    </a>
                  </>
                }
              >
                <Badge tone={MEMBER_ROLE_TONE[m.role] ?? ''}>{tc(`roleValue.${m.role}`)}</Badge>
              </Pair>
            ))}
          </Panel>

          <Panel id="locations" title={t('locations')} count={c.locations.length}>
            {c.locations.length === 0 && <p>{t('noLocations')}</p>}
            {c.locations.map((l) => (
              <Pair key={l.id} name={`${l.addressText}, ${l.city}, ${l.county}`}>
                {tc('coverageRadiusLabel', { km: l.coverageRadiusKm })}
              </Pair>
            ))}
          </Panel>

          {/* D-E15-3: site-ul scris de firma si acordul ei pentru poze (text, nu link: adresa e scrisa de firma) */}
          {site.data && (
            <Panel id="site" title={t('site.title')}>
              <Pair name={t('site.address')}>{site.data.websiteUrl}</Pair>
              <Pair name={t('site.consent')}>
                {site.data.consentAt ? t('site.given', { date: dateTime(site.data.consentAt) }) : t('site.none')}
              </Pair>
            </Panel>
          )}

          {/* PL-3: formularul de cerere cu brandul firmei */}
          <BrandedFormPanel companyId={c.id} />

          <Panel id="portfolio" title={t('portfolio')} count={c.portfolio.length}>
            {c.portfolio.length === 0 ? (
              <Notice tone="orange" title={t('portfolioEmptyTitle')}>
                {t('portfolioEmptyHint')}
              </Notice>
            ) : (
              <div className="adm-shots">
                {c.portfolio.map((p) => (
                  <article key={p.id} className="adm-shot">
                    {p.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.imageUrl} alt={p.title} loading="lazy" />
                    ) : (
                      <span className="adm-noimage">
                        <ImageOff size={20} />
                      </span>
                    )}
                    <div>
                      <b>{p.title}</b>
                      {p.description && <small>{p.description}</small>}
                      <small>{date(p.createdAt)}</small>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </Panel>
        </div>

        {/* decizia */}
        <aside className="adm-side-panel" aria-labelledby="decision-title">
          <Card as="div">
            <Head id="decision-title" title={pending ? t('decision.title') : t('decision.titleDone')} />
            <div className="adm-padded adm-stack">
              <ul className="adm-checklist">
                <CheckItem ok={identityComplete && cuiOk}>
                  {!identityComplete ? t('check.identityMissing') : cuiOk ? t('check.identityOk') : t('check.cuiInvalid')}
                </CheckItem>
                <CheckItem ok={c.members.length > 0 && c.locations.length > 0}>
                  {t('check.team', { members: c.members.length, locations: c.locations.length })}
                </CheckItem>
                <CheckItem ok={c.portfolio.length > 0}>{t('check.portfolio', { count: c.portfolio.length })}</CheckItem>
              </ul>

              {approve.isSuccess && (
                <Notice tone="green" role="status">
                  {t('approved')}
                </Notice>
              )}
              {reject.isSuccess && <Notice role="status">{t('rejected')}</Notice>}
              {unsuspend.isSuccess && (
                <Notice tone="green" role="status">
                  {t('unsuspended')} {t('unsuspendPointsCancelled', { points: unsuspend.data.penaltyPoints })}
                </Notice>
              )}

              {pending && (
                <>
                  <Btn variant="primary" className="adm-full" disabled={busy || decided} onClick={() => openDecision('approve')}>
                    {t('approveOpen')}
                  </Btn>
                  <small>{t('approveNote')}</small>
                  <FormField label={t('rejectReason')} hint={t('rejectHint', { min: REJECT_REASON_MIN })}>
                    <TextArea rows={3} value={reason} disabled={busy || decided} onChange={(e) => setReason(e.target.value)} />
                  </FormField>
                  <Btn variant="danger" className="adm-full" disabled={busy || decided || !reasonOk} onClick={() => openDecision('reject')}>
                    {t('rejectOpen')}
                  </Btn>
                </>
              )}

              {c.status === 'APPROVED' && <p>{t('decision.approvedNote')}</p>}

              {c.status === 'REJECTED' && (
                <>
                  {c.rejectedAt && (
                    <Pair name={t('decision.rejectedAt')}>
                      <time dateTime={c.rejectedAt}>{dateTime(c.rejectedAt)}</time>
                    </Pair>
                  )}
                  <div>
                    <small>{t('rejectReason')}</small>
                    <p className="adm-plaintext">{c.rejectionReason || '—'}</p>
                  </div>
                  <small>{t('decision.rejectedNote')}</small>
                </>
              )}

              {/* Pasul 5 (F2): ridicarea suspendarii */}
              {c.status === 'SUSPENDED' && (
                <>
                  <p>{t('suspendedNote')}</p>
                  {c.suspendedUntil && <b>{tc('suspendedNotice', { until: date(c.suspendedUntil) })}</b>}
                  <Btn variant="primary" className="adm-full" disabled={busy || unsuspend.isSuccess} onClick={() => openDecision('unsuspend')}>
                    {t('unsuspendOpen')}
                  </Btn>
                </>
              )}
            </div>
          </Card>
        </aside>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title={t(`confirm.${decision}.title`, { name: c.name })}
        description={t(`confirm.${decision}.body`)}
        confirmLabel={t(`confirm.${decision}.cta`)}
        onConfirm={runDecision}
        danger={decision === 'reject'}
        busy={busy}
        disabled={decision === 'unsuspend' && !unsuspendReasonOk}
      >
        {decision === 'reject' && (
          <div>
            <small>{t('rejectReason')}</small>
            <p className="adm-plaintext">{reason.trim()}</p>
          </div>
        )}
        {decision === 'unsuspend' && (
          <FormField label={t('unsuspendReason')} hint={t('unsuspendHint', { min: UNSUSPEND_REASON_MIN })}>
            <TextArea rows={3} maxLength={1000} value={unsuspendReason} disabled={busy} onChange={(e) => setUnsuspendReason(e.target.value)} />
          </FormField>
        )}
        {failed && (
          <Notice tone="red" role="alert">
            {decision === 'unsuspend' ? t('unsuspendError') : t('actionError')}
          </Notice>
        )}
      </ConfirmDialog>
    </>
  );
}

function Panel({ id, title, count, children }: { id: string; title: string; count?: number; children: ReactNode }) {
  return (
    <Card aria-labelledby={`${id}-title`}>
      <Head id={`${id}-title`} title={title}>
        {!!count && <Badge>{count}</Badge>}
      </Head>
      <div className="adm-padded adm-pairs">{children}</div>
    </Card>
  );
}

function CheckItem({ ok, children }: { ok: boolean; children: ReactNode }) {
  const t = useTranslations('AdminCompanies');
  return (
    <li className={ok ? undefined : 'adm-warntext'}>
      {ok ? <Check size={17} /> : <TriangleAlert size={17} />}
      <span>
        <span className="sr-only">{ok ? t('check.ok') : t('check.attention')}: </span>
        {children}
      </span>
    </li>
  );
}
