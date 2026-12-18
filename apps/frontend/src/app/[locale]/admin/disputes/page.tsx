'use client';

import type { AdminDisputeItemDto } from '@marketplace/shared';
import { ArrowRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from '@/components/ui/toaster';
import { useAdminDisputes, useResolveDispute } from '@/hooks/use-fulfillment';
import { ApiError } from '@/lib/api';
import { useRelativeTime } from '@/lib/relative-time';
import { Badge, Btn, BtnLink, Card, ConfirmDialog, Empty, FormField, Head, LoadFailed, Loading, Notice, PageHead, TextInput } from '../_ui';

type Decision = { item: AdminDisputeItemDto; status: 'RESOLVED' | 'DISMISSED' };

// Disputele deschise pe recenzii (4.18). D-L1-3: RESOLVED = recenzia ramane inregistrata;
// DISMISSED = recenzia se sterge. Consecinta e scrisa pe fiecare decizie si in dialog.
export default function AdminDisputesPage() {
  const t = useTranslations('AdminDisputes');
  const relative = useRelativeTime();
  const list = useAdminDisputes();
  const resolve = useResolveDispute();
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [decision, setDecision] = useState<Decision | null>(null);
  const errCode = resolve.error ? (resolve.error instanceof ApiError ? resolve.error.code : 'INTERNAL_ERROR') : null;
  const errText = errCode && (t.has(`apiErrors.${errCode}`) ? t(`apiErrors.${errCode}`) : t('apiErrors.INTERNAL_ERROR'));

  // dialog nou → fara eroarea ramasa de la incercarea anterioara
  const openDecision = (next: Decision) => {
    resolve.reset();
    setDecision(next);
  };
  const runDecision = () => {
    if (!decision) return;
    const { item, status } = decision;
    resolve.mutate(
      { id: item.id, status, resolutionNote: notes[item.id] },
      {
        onSuccess: () => {
          toast.success(status === 'RESOLVED' ? t('resolvedToast') : t('dismissedToast'));
          setDecision(null);
        },
      },
    );
  };
  const keeps = decision?.status === 'RESOLVED';

  return (
    <>
      <PageHead title={t('title')} note={t('subtitle')}>
        {!!list.data?.length && (
          <Badge tone="orange">
            {t('open')} · {list.data.length}
          </Badge>
        )}
      </PageHead>
      <div className="adm-col">
        {list.isPending && <Loading rows={6} />}
        {list.isError && <LoadFailed onRetry={() => void list.refetch()} />}
        {list.data?.length === 0 && (
          <Empty title={t('empty')}>
            <p>{t('emptyHint')}</p>
          </Empty>
        )}

        {list.data?.map((d) => (
          <Card key={d.id} as="article" aria-labelledby={`dispute-${d.id}`}>
            <Head id={`dispute-${d.id}`} title={d.companyName}>
              <small>{t('openedAgo', { when: relative(d.createdAt) })}</small>
            </Head>
            <div className="adm-padded adm-stack">
              <div className="adm-eyebrow">{t('reviewLabel')}</div>
              <div role="img" aria-label={t('stars', { n: d.rating })} className="adm-stars">
                <b>{'★'.repeat(d.rating)}</b>
                {'★'.repeat(5 - d.rating)}
              </div>
              {d.comment ? <p className="adm-quote">„{d.comment}”</p> : <p>{t('noComment')}</p>}
              <div>
                <BtnLink variant="link" href={`/admin/requests/${d.requestId}`}>
                  {t('timelineLink')} <ArrowRight size={16} />
                </BtnLink>
              </div>
              <FormField label={`${t('noteLabel')} ${t('noteOptional')}`}>
                <TextInput maxLength={2000} value={notes[d.id] ?? ''} onChange={(e) => setNotes((n) => ({ ...n, [d.id]: e.target.value }))} />
              </FormField>
              {/* fiecare decizie spune explicit ce se intampla cu recenzia (D-L1-3) */}
              <div className="adm-formgrid">
                <div className="adm-option">
                  <h3>{t('dismissTitle')}</h3>
                  <p>{t('dismissBody')}</p>
                  <Btn variant="danger" onClick={() => openDecision({ item: d, status: 'DISMISSED' })} disabled={resolve.isPending}>
                    {t('dismiss')}
                  </Btn>
                </div>
                <div className="adm-option">
                  <h3>{t('resolveTitle')}</h3>
                  <p>{t('resolveBody')}</p>
                  <Btn variant="primary" onClick={() => openDecision({ item: d, status: 'RESOLVED' })} disabled={resolve.isPending}>
                    {t('resolve')}
                  </Btn>
                </div>
              </div>
            </div>
          </Card>
        ))}
      </div>

      <ConfirmDialog
        open={decision !== null}
        onClose={() => setDecision(null)}
        title={keeps ? t('confirm.resolveTitle') : t('confirm.dismissTitle')}
        description={decision && `${decision.item.companyName} · ${t('stars', { n: decision.item.rating })}`}
        confirmLabel={keeps ? t('confirm.resolveCta') : t('confirm.dismissCta')}
        onConfirm={runDecision}
        danger={!keeps}
        busy={resolve.isPending}
      >
        <p>{keeps ? t('confirm.resolveBody') : t('confirm.dismissBody')}</p>
        <b>{t('confirm.final')}</b>
        {errText && (
          <Notice tone="red" role="alert">
            {errText}
          </Notice>
        )}
      </ConfirmDialog>
    </>
  );
}
