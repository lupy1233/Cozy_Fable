'use client';

import type { AdminTimelineEntryDto, AdminTimelineKind } from '@marketplace/shared';
import { useFormatter, useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import { APP_TIME_ZONE } from '@/lib/sla-deadline';
import { Card, Head } from '../../_ui';

// Tonul punctului din cronologie: portocaliu = cere atentie (caz), verde = pas bun,
// rosu = proiect anulat, gri = restul.
const TIMELINE_TONE: Partial<Record<AdminTimelineKind, string>> = {
  CASE_OPENED: 'adm-orange',
  CASE_RESPONDED: 'adm-orange',
  QUOTE_ACCEPTED: 'adm-green',
  DELIVERED: 'adm-green',
  PROJECT_CANCELLED: 'adm-red',
};

// Cronologia proiectului. Serverul o trimite de la cel mai vechi eveniment; aici cel mai nou sta sus.
export function Timeline({ entries }: { entries: AdminTimelineEntryDto[] }) {
  const t = useTranslations('Admin.requests');
  const format = useFormatter();
  const newestFirst = [...entries].reverse();
  return (
    <Card aria-labelledby="timeline-title">
      <Head id="timeline-title" title={t('detail.timeline')} />
      <ol className="adm-padded adm-timeline">
        {newestFirst.map((e, i) => {
          const tone = TIMELINE_TONE[e.kind];
          return (
            <li key={`${e.at}-${i}`} className={cn(tone && 'adm-marked')}>
              <span aria-hidden className={tone} />
              <div>
                <TimelineLabel entry={e} />
                <time dateTime={e.at}>{format.dateTime(new Date(e.at), { dateStyle: 'medium', timeStyle: 'short', timeZone: APP_TIME_ZONE })}</time>
              </div>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

// Motivul unei miscari de credite, in cuvinte, cu codul tehnic in tooltip: intai textele paginii
// (Admin.requests.creditReason.<COD>), apoi cele din istoricul de credite al firmei
// (Billing.history.reason.<COD>). Un cod fara text ramane vizibil.
export function LedgerReason({ code }: { code: string }) {
  const t = useTranslations('Admin.requests');
  const tb = useTranslations('Billing');
  const label = t.has(`creditReason.${code}`) ? t(`creditReason.${code}`) : tb.has(`history.reason.${code}`) ? tb(`history.reason.${code}`) : null;
  if (!label) return <span className="adm-mono">{code}</span>;
  return (
    <span title={code} data-code={code}>
      {label}
    </span>
  );
}

function TimelineLabel({ entry }: { entry: AdminTimelineEntryDto }) {
  const t = useTranslations('Admin.requests');
  const tm = useTranslations('Marketplace');
  const tf = useTranslations('Fulfillment.projectCase');
  // aceleasi etichete ca in pagina de audit / lista de utilizatori
  const ta = useTranslations('Admin.audit');
  const tu = useTranslations('AdminUsers');
  const p = entry.params;
  const s = (k: string) => (p[k] == null ? '' : String(p[k]));
  switch (entry.kind) {
    case 'SLOT_CLOSED':
      return <span>{t('timeline.SLOT_CLOSED', { company: s('company'), status: tm(`claimStatus.${s('status')}`) })}</span>;
    case 'CREDIT_MOVEMENT':
      return (
        <span>
          {t('timeline.CREDIT_MOVEMENT', {
            company: s('company'),
            type: t.has(`creditType.${s('type')}`) ? t(`creditType.${s('type')}`) : s('type'),
            amount: s('amount'),
          })}
          {s('reason') && (
            <small>
              <LedgerReason code={s('reason')} />
            </small>
          )}
        </span>
      );
    case 'CASE_OPENED':
      return <span>{t('timeline.CASE_OPENED', { openedBy: t(`openedBy.${s('openedBy')}`), reason: tf(`reason.${s('reason')}`) })}</span>;
    case 'CASE_RESPONDED':
      return <span>{t('timeline.CASE_RESPONDED', { response: t(`response.${s('response')}`) })}</span>;
    case 'CASE_RESOLVED':
      return <span>{t('timeline.CASE_RESOLVED', { status: t(`caseStatus.${s('status')}`) })}</span>;
    case 'AUDIT': {
      // rolul si actiunea in cuvinte unde exista eticheta; codul actiunii ramane in tooltip
      const role = s('role');
      const action = s('action');
      return (
        <span>
          {t('timeline.AUDIT', { role: role ? (tu.has(`role.${role}`) ? tu(`role.${role}`) : role) : '—' })}{' '}
          {ta.has(`actions.${action}`) ? (
            <span title={action} data-code={action}>
              {ta(`actions.${action}`)}
            </span>
          ) : (
            <span className="adm-mono">{action}</span>
          )}
        </span>
      );
    }
    case 'QUOTE_VERSION_SENT':
      return <span>{t('timeline.QUOTE_VERSION_SENT', { company: s('company'), version: s('version') })}</span>;
    case 'CLAIMED':
    case 'QUOTE_ACCEPTED':
      return <span>{t(`timeline.${entry.kind}`, { company: s('company') })}</span>;
    default:
      return <span>{t(`timeline.${entry.kind}`)}</span>;
  }
}
