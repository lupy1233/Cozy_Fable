'use client';

import type { AdminRequestDetailDto, ProjectCaseDto, SettlementOutcome } from '@marketplace/shared';
import { useFormatter, useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { useCloseProject, useDismissProjectCase } from '@/hooks/use-admin';
import { ApiError } from '@/lib/api';
import { APP_TIME_ZONE } from '@/lib/sla-deadline';
import { Badge, Btn, Card, ConfirmDialog, FormField, Head, Notice, TextArea } from '../../_ui';

const NOTE_MIN = 10;
const NOTE_MAX = 1000;

function useErrorText() {
  const t = useTranslations('Admin.requests');
  return (error: unknown) => {
    if (!error) return null;
    const code = error instanceof ApiError ? error.code : 'INTERNAL_ERROR';
    return t.has(`apiErrors.${code}`) ? t(`apiErrors.${code}`) : t('apiErrors.INTERNAL_ERROR');
  };
}

// Cazurile raportate pe proiect; cel deschis se poate inchide fara anulare, cu nota.
export function CasesSection({ detail }: { detail: AdminRequestDetailDto }) {
  const t = useTranslations('Admin.requests');
  const errorText = useErrorText();
  const dismiss = useDismissProjectCase();
  const [note, setNote] = useState('');
  const [dismissOpen, setDismissOpen] = useState(false);
  if (detail.cases.length === 0) return null;
  // cel mult un caz deschis pe proiect (PROJECT_CASE_ALREADY_OPEN); dialogul e al lui
  const openCase = detail.cases.find((c) => c.status === 'OPEN') ?? null;
  const failed = errorText(dismiss.error);
  return (
    <>
      {detail.cases.map((c) => (
        <CaseCard
          key={c.id}
          projectCase={c}
          requestStatus={detail.status}
          onDismiss={() => {
            dismiss.reset();
            setDismissOpen(true);
          }}
        />
      ))}
      {openCase && (
        <ConfirmDialog
          open={dismissOpen}
          onClose={() => setDismissOpen(false)}
          title={t('dismiss')}
          description={t('dismissHint')}
          confirmLabel={t('dismiss')}
          busy={dismiss.isPending}
          disabled={note.trim().length < NOTE_MIN}
          onConfirm={() =>
            dismiss.mutate(
              { id: openCase.id, adminNote: note.trim() },
              {
                onSuccess: () => {
                  setDismissOpen(false);
                  setNote('');
                },
              },
            )
          }
        >
          <FormField label={t('close.note')} hint={t('noteHint', { min: NOTE_MIN })}>
            <TextArea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={NOTE_MAX} />
          </FormField>
          {failed && (
            <Notice tone="red" role="alert">
              {failed}
            </Notice>
          )}
        </ConfirmDialog>
      )}
    </>
  );
}

// Un caz raportat. Cel deschis cere o decizie a adminului; cele inchise raman ca istoric.
function CaseCard({
  projectCase: c,
  requestStatus,
  onDismiss,
}: {
  projectCase: ProjectCaseDto;
  requestStatus: AdminRequestDetailDto['status'];
  onDismiss: () => void;
}) {
  const t = useTranslations('Admin.requests');
  const tf = useTranslations('Fulfillment.projectCase');
  const format = useFormatter();
  const titleId = useId();
  const open = c.status === 'OPEN';
  return (
    <Card aria-labelledby={titleId}>
      <Head id={titleId} title={`${t('detail.case')}: ${tf(`reason.${c.reason}`)}`}>
        <Badge tone={open ? 'orange' : ''}>{t(`caseStatus.${c.status}`)}</Badge>
      </Head>
      <div className="adm-padded adm-stack">
        <small>
          {t(`openedBy.${c.openedBy}`)} ·{' '}
          <time dateTime={c.createdAt}>
            {format.dateTime(new Date(c.createdAt), { dateStyle: 'medium', timeStyle: 'short', timeZone: APP_TIME_ZONE })}
          </time>
        </small>
        {c.note && <p className="adm-quote adm-plaintext">{t('detail.quoted', { text: c.note })}</p>}
        {c.response && (
          <p>
            <b>{t(`response.${c.response}`)}</b>
            {c.responseNote ? ` — ${t('detail.quoted', { text: c.responseNote })}` : ''}
          </p>
        )}
        {c.creditOutcome && <p>{t(`outcomeLabel.${c.creditOutcome}`)}</p>}
        {/* e2-2: reclamatia in garantie nu atinge starea si creditele; e2-1: ceasul oprit */}
        {open && c.reason === 'WARRANTY_CLAIM' && <p>{t('detail.warrantyHint')}</p>}
        {open && requestStatus === 'DELIVERED_BY_COMPANY' && <p>{t('detail.pausedHint')}</p>}
        {open && (
          <div>
            <Btn onClick={onDismiss}>{t('dismissOpen')}</Btn>
          </div>
        )}
      </div>
    </Card>
  );
}

// Inchiderea definitiva a proiectului, cu decontarea creditelor aleasa explicit.
export function CloseProject({ detail, amount }: { detail: AdminRequestDetailDto; amount: number }) {
  const t = useTranslations('Admin.requests');
  const errorText = useErrorText();
  const close = useCloseProject(detail.id);
  const [open, setOpen] = useState(false);
  // fara valoare implicita: adminul alege explicit rezultatul creditelor
  const [outcome, setOutcome] = useState<SettlementOutcome | null>(null);
  const [note, setNote] = useState('');
  const failed = errorText(close.error);
  return (
    <>
      <Btn variant="danger" onClick={() => setOpen(true)}>
        {t('close.open')}
      </Btn>
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        title={t('close.title')}
        description={t('close.warning')}
        confirmLabel={t('close.confirm')}
        danger
        busy={close.isPending}
        disabled={!outcome || note.trim().length < NOTE_MIN}
        onConfirm={() =>
          outcome &&
          close.mutate(
            { creditOutcome: outcome, adminNote: note.trim() },
            {
              onSuccess: () => {
                setOpen(false);
                setNote('');
                setOutcome(null);
              },
            },
          )
        }
      >
        <fieldset className="adm-fieldset">
          <legend>{t('close.outcome')}</legend>
          {(['REFUND', 'CONSUME'] as const).map((o) => (
            <label key={o} className="adm-choice">
              <input type="radio" name="close-outcome" value={o} checked={outcome === o} onChange={() => setOutcome(o)} />
              {o === 'REFUND' ? t('close.refund', { n: amount }) : t('close.consume', { n: amount })}
            </label>
          ))}
        </fieldset>
        <FormField label={t('close.note')} hint={t('noteHint', { min: NOTE_MIN })}>
          <TextArea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={NOTE_MAX} />
        </FormField>
        {failed && (
          <Notice tone="red" role="alert">
            {failed}
          </Notice>
        )}
      </ConfirmDialog>
    </>
  );
}
