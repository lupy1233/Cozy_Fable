'use client';

import type { AdminWithdrawalItemDto } from '@marketplace/shared';
import { useFormatter, useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from '@/components/ui/toaster';
import { useAdminWithdrawals, useReviewWithdrawal } from '@/hooks/use-claims-lifecycle';
import { ApiError } from '@/lib/api';
import { APP_TIME_ZONE } from '@/lib/sla-deadline';
import { Badge, Btn, Card, ConfirmDialog, Empty, FormField, Head, LoadFailed, Loading, Notice, PageHead, TextInput } from '../_ui';

type Decision = { item: AdminWithdrawalItemDto; approve: boolean };

// Retragerile CUSTOM („Alt motiv”) in asteptarea deciziei adminului (4.15). Fiecare decizie
// trece printr-un dialog care spune ce urmeaza; decizia se ia o singura data.
export default function AdminWithdrawalsPage() {
  const t = useTranslations('AdminWithdrawals');
  const tl = useTranslations('Lifecycle');
  const format = useFormatter();
  const list = useAdminWithdrawals();
  const review = useReviewWithdrawal();
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [decision, setDecision] = useState<Decision | null>(null);
  // E-company-1: aprobarea refuzata (ex. slotul a castigat intre timp) → mesajul mapat, ca adminul sa respinga
  const errCode = review.error ? (review.error instanceof ApiError ? review.error.code : 'INTERNAL_ERROR') : null;
  const errText = errCode && (tl.has(`apiErrors.${errCode}`) ? tl(`apiErrors.${errCode}`) : tl('apiErrors.INTERNAL_ERROR'));

  const decisionNote = decision ? (notes[decision.item.id] ?? '').trim() : '';
  // dialog nou → fara eroarea ramasa de la incercarea anterioara
  const openDecision = (next: Decision) => {
    review.reset();
    setDecision(next);
  };
  const runDecision = () => {
    if (!decision) return;
    const { item, approve } = decision;
    review.mutate(
      { id: item.id, approve, adminNote: notes[item.id] },
      {
        onSuccess: () => {
          toast.success(approve ? t('approvedToast') : t('rejectedToast'));
          setDecision(null);
        },
      },
    );
  };
  const approving = decision?.approve === true;

  return (
    <>
      <PageHead title={t('title')} note={t('subtitle')}>
        {!!list.data?.length && (
          <Badge tone="orange">
            {t('pending')} · {list.data.length}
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

        {list.data?.map((w) => (
          <Card key={w.id} as="article" aria-labelledby={`withdrawal-${w.id}`}>
            <Head id={`withdrawal-${w.id}`} title={w.companyName}>
              <small>{format.dateTime(new Date(w.createdAt), { dateStyle: 'medium', timeStyle: 'short', timeZone: APP_TIME_ZONE })}</small>
            </Head>
            <div className="adm-padded adm-stack">
              {w.requestTitle && <p>{w.requestTitle}</p>}
              <div className="adm-eyebrow">{tl(`reason.${w.reasonType}`)}</div>
              {w.customReason && <p className="adm-quote">„{w.customReason}”</p>}
              <FormField label={`${t('noteLabel')} ${t('noteOptional')}`}>
                <TextInput maxLength={2000} value={notes[w.id] ?? ''} onChange={(e) => setNotes((n) => ({ ...n, [w.id]: e.target.value }))} />
              </FormField>
              {/* ce urmeaza dupa fiecare decizie (regulile din 4.15, doar afisate) */}
              <div className="adm-formgrid">
                <div className="adm-option">
                  <h3>{t('ifReject')}</h3>
                  <p>{t('ifRejectBody')}</p>
                  <Btn variant="danger" onClick={() => openDecision({ item: w, approve: false })} disabled={review.isPending}>
                    {t('reject')}
                  </Btn>
                </div>
                <div className="adm-option">
                  <h3>{t('ifApprove')}</h3>
                  <p>{t('ifApproveBody')}</p>
                  <Btn variant="primary" onClick={() => openDecision({ item: w, approve: true })} disabled={review.isPending}>
                    {t('approve')}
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
        title={approving ? t('confirm.approveTitle') : t('confirm.rejectTitle')}
        description={decision && [decision.item.companyName, decision.item.requestTitle].filter(Boolean).join(' · ')}
        confirmLabel={approving ? t('confirm.approveCta') : t('confirm.rejectCta')}
        onConfirm={runDecision}
        danger={!approving}
        busy={review.isPending}
      >
        <p>{approving ? t('confirm.approveBody') : t('confirm.rejectBody')}</p>
        <small>{decisionNote ? t('confirm.note', { note: decisionNote }) : t('confirm.noNote')}</small>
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
