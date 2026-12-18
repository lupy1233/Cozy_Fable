'use client';

import type { JobDto } from '@marketplace/shared';
import { useFormatter, useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { useAdminJobs, useRetryJob } from '@/hooks/use-admin';
import { useRelativeTime } from '@/lib/relative-time';
import { APP_TIME_ZONE } from '@/lib/sla-deadline';
import { Btn, Card, ConfirmDialog, Empty, LoadFailed, Loading, Notice, PageHead } from '../_ui';

// rezultatul ultimei reincercari, aratat ca mesaj de stare deasupra listei
type Result = { kind: 'one' } | { kind: 'all'; ok: number; failed: number } | { kind: 'error' };

// Joburile esuate (BullMQ) cu reincercare. „Reincearca toate” apeleaza aceeasi reincercare,
// pe rand, pentru fiecare job din lista incarcata (nu exista un endpoint de grup).
export default function AdminJobsPage() {
  const t = useTranslations('Admin');
  const format = useFormatter();
  const relative = useRelativeTime();
  const jobs = useAdminJobs();
  const retry = useRetryJob();
  const [notice, setNotice] = useState<Result | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const [bulkRunning, setBulkRunning] = useState(false);

  const count = jobs.data?.length ?? 0;
  const oldest = (jobs.data ?? []).reduce<string | null>(
    (min, j) => (j.timestamp && (!min || j.timestamp < min) ? j.timestamp : min),
    null,
  );
  const busy = retry.isPending || bulkRunning;
  const hasQueueLabel = (queue: string) => t.has(`jobs.queues.${queue}`);
  const queueLabel = (queue: string) => (hasQueueLabel(queue) ? t(`jobs.queues.${queue}`) : queue);
  const strong = (chunks: ReactNode) => <b className="adm-error">{chunks}</b>;

  const retryOne = (j: JobDto) => {
    setNotice(null);
    retry.mutate(
      { queue: j.queue, id: j.id },
      {
        onSuccess: () => setNotice({ kind: 'one' }),
        onError: () => setNotice({ kind: 'error' }),
      },
    );
  };

  const retryAll = async () => {
    const targets = jobs.data ?? [];
    setNotice(null);
    setBulkRunning(true);
    let ok = 0;
    let failed = 0;
    for (const j of targets) {
      try {
        await retry.mutateAsync({ queue: j.queue, id: j.id });
        ok += 1;
      } catch {
        failed += 1;
      }
    }
    setBulkRunning(false);
    setConfirmAll(false);
    setNotice({ kind: 'all', ok, failed });
  };

  return (
    <>
      <PageHead
        title={t('nav.jobs')}
        note={
          <>
            {t('jobs.subtitle')}
            {count > 0 && (
              <>
                {' '}
                {oldest
                  ? t.rich('jobs.failedSummary', { n: count, when: relative(oldest), b: strong })
                  : t.rich('jobs.failedSummaryNoDate', { n: count, b: strong })}
              </>
            )}
          </>
        }
      >
        {count > 1 && (
          <Btn disabled={busy} onClick={() => setConfirmAll(true)}>
            {t('jobs.retryAll')}
          </Btn>
        )}
      </PageHead>

      <div className="adm-col">
        {notice?.kind === 'one' && (
          <Notice tone="green" role="status" title={t('jobs.retried')}>
            {t('jobs.retriedHint')}
          </Notice>
        )}
        {notice?.kind === 'all' && (
          <Notice tone={notice.failed > 0 ? 'orange' : 'green'} role="status" title={t('jobs.retriedAll', { ok: notice.ok })}>
            {notice.failed > 0 ? t('jobs.retryAllFailed', { failed: notice.failed }) : t('jobs.retriedHint')}
          </Notice>
        )}
        {notice?.kind === 'error' && (
          <Notice tone="red" role="alert">
            {t('jobs.retryFailed')}
          </Notice>
        )}

        {jobs.isPending && <Loading rows={6} />}
        {jobs.isError && <LoadFailed onRetry={() => void jobs.refetch()} />}
        {jobs.isSuccess && jobs.data.length === 0 && (
          <Empty title={t('jobs.empty')}>
            <p>{t('jobs.emptyHint')}</p>
          </Empty>
        )}

        {jobs.data?.map((j) => (
          <Card key={`${j.queue}-${j.id}`} as="article">
            <div className="adm-head">
              <div className="adm-grow">
                {/* numele cozii in cuvinte, cu codul in tooltip; o coada fara eticheta isi arata codul */}
                <h2 title={hasQueueLabel(j.queue) ? j.queue : undefined} data-code={j.queue}>
                  {queueLabel(j.queue)}
                </h2>
                <small className="adm-mono">
                  {j.name} · #{j.id}
                </small>
              </div>
              <Btn onClick={() => retryOne(j)} disabled={busy} aria-label={`${t('jobs.retry')} — ${queueLabel(j.queue)} #${j.id}`}>
                {t('jobs.retry')}
              </Btn>
            </div>
            <div className="adm-padded adm-stack">
              <p className="adm-jobreason">{j.failedReason ?? t('jobs.noReason')}</p>
              <small>
                {j.timestamp && (
                  <>
                    {t('jobs.queuedAt')}{' '}
                    {format.dateTime(new Date(j.timestamp), { dateStyle: 'medium', timeStyle: 'short', timeZone: APP_TIME_ZONE })} ·{' '}
                  </>
                )}
                {t('jobs.attempts')}: {j.attemptsMade}
              </small>
            </div>
          </Card>
        ))}
      </div>

      {/* Reincearca toate: confirmare cu ce urmeaza */}
      <ConfirmDialog
        open={confirmAll}
        onClose={() => setConfirmAll(false)}
        title={t('jobs.retryAllTitle')}
        description={t('jobs.retryAllBody', { n: count })}
        confirmLabel={t('jobs.retryAllCta')}
        onConfirm={() => void retryAll()}
        busy={bulkRunning}
        disabled={count === 0}
      />
    </>
  );
}
