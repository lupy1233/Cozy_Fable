'use client';

import { CONTACT_DETECTION_ACTIONS, CONTACT_MATCH_KINDS, type ContactDetectionAction, type ContactMatchKind } from '@marketplace/shared';
import { useFormatter, useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { useContactDetections } from '@/hooks/use-admin';
import { Link } from '@/i18n/routing';
import { APP_TIME_ZONE } from '@/lib/sla-deadline';
import { Badge, Btn, DataTable, FormField, LoadFailed, Loading, PageHead, Pager, SelectInput, type Tone } from '../_ui';

// E-admin-platform-45 (F2-16): telefoane/emailuri/linkuri gasite in textele libere ale
// cererilor la publicare/editare. Lista read-only; fragmentele vin partial ascunse de server.
const ACTION_TONE: Record<ContactDetectionAction, Tone> = { MASKED: 'green', BLOCKED: 'red', TITLE_REPLACED: 'orange', FLAGGED: '' };

export default function AdminContactDetectionsPage() {
  const t = useTranslations('Admin.contactDetections');
  const tr = useTranslations('Requests');
  const format = useFormatter();
  const [page, setPage] = useState(1);
  // API-ul are doar paginare → filtrele se aplica pe client, peste pagina incarcata
  const [kind, setKind] = useState<ContactMatchKind | ''>('');
  const [action, setAction] = useState<ContactDetectionAction | ''>('');
  const list = useContactDetections(page);
  const pages = list.data ? Math.max(1, Math.ceil(list.data.total / list.data.pageSize)) : 1;
  const items = list.data?.items;
  const rows = useMemo(() => (items ?? []).filter((d) => (!kind || d.kinds.includes(kind)) && (!action || d.action === action)), [items, kind, action]);
  const filtered = kind !== '' || action !== '';

  return (
    <>
      <PageHead title={t('title')} note={t('hint')} />
      <div className="adm-stack">
        <div className="adm-filters">
          <FormField label={t('col.kinds')}>
            <SelectInput value={kind} onChange={(e) => setKind(e.target.value as ContactMatchKind | '')}>
              <option value="">{t('filter.allKinds')}</option>
              {CONTACT_MATCH_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(`kinds.${k}`)}
                </option>
              ))}
            </SelectInput>
          </FormField>
          <FormField label={t('col.action')}>
            <SelectInput value={action} onChange={(e) => setAction(e.target.value as ContactDetectionAction | '')}>
              <option value="">{t('filter.allActions')}</option>
              {CONTACT_DETECTION_ACTIONS.map((a) => (
                <option key={a} value={a}>
                  {t(`actions.${a}`)}
                </option>
              ))}
            </SelectInput>
          </FormField>
          {list.data && <small>{t('total', { n: list.data.total })}</small>}
        </div>
        {list.isPending && <Loading rows={8} />}
        {list.isError && <LoadFailed onRetry={() => void list.refetch()}>{t('loadError')}</LoadFailed>}
        {items && (
          <div>
            <DataTable
              label={t('title')}
              columns={[{ label: t('col.when') }, { label: t('col.request') }, { label: t('col.where') }, { label: t('col.found') }, { label: t('col.done') }]}
              rows={rows.map((d) => {
                const title = d.requestTitle || tr('untitled');
                return {
                  id: d.id,
                  cells: [
                    <>
                      {format.dateTime(new Date(d.createdAt), { dateStyle: 'medium', timeStyle: 'short', timeZone: APP_TIME_ZONE })}
                      <small>{t(`moment.${d.trigger}`)}</small>
                    </>,
                    <>
                      {d.requestDeleted ? (
                        <b>{title}</b>
                      ) : (
                        <Link href={`/admin/requests/${d.requestId}`} className="adm-link">
                          {title}
                        </Link>
                      )}
                      <small>
                        {tr(`statusValue.${d.requestStatus}`)}
                        {d.requestDeleted && (
                          <>
                            {' · '}
                            <span className="adm-error">{t('deleted')}</span>
                          </>
                        )}
                      </small>
                    </>,
                    <>
                      {t(`fields.${d.field}`)}
                      {d.stepId && <small className="adm-mono">{d.stepId}</small>}
                    </>,
                    <>
                      <span className="adm-actions">
                        {d.kinds.map((k) => (
                          <Badge key={k}>{t(`kinds.${k}`)}</Badge>
                        ))}
                      </span>
                      <small className="adm-mono adm-plaintext">{d.excerpt}</small>
                    </>,
                    <Badge key="done" tone={ACTION_TONE[d.action] ?? ''}>
                      {t(`actions.${d.action}`)}
                    </Badge>,
                  ],
                };
              })}
              empty={
                <>
                  <p>{items.length === 0 ? t('empty') : t('filter.emptyFiltered')}</p>
                  {items.length > 0 && (
                    <Btn
                      onClick={() => {
                        setKind('');
                        setAction('');
                      }}
                    >
                      {t('filter.clear')}
                    </Btn>
                  )}
                </>
              }
            />
            <Pager
              page={page}
              pages={pages}
              onPage={setPage}
              info={filtered && items.length > 0 ? t('filter.pageNote', { shown: rows.length, loaded: items.length }) : null}
            />
          </div>
        )}
      </div>
    </>
  );
}
