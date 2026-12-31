'use client';

import { ArrowRight, Check, CircleAlert, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { ActionBar, AdminDialog, Btn, DialogActions } from '../../_ui';
import type { PendingOp } from './settings-drafts';

export type RunStatus = 'queued' | 'saving' | 'saved' | 'failed';

// Starea unei salvari: lista inghetata a operatiilor trimise si ce s-a intamplat cu fiecare.
export interface RunState {
  ops: PendingOp[];
  status: Record<string, RunStatus>;
  messages: Record<string, string>;
  done: boolean;
}

export function changeCount(ops: PendingOp[]): number {
  return ops.reduce((n, op) => n + op.items.length, 0);
}

// Bara „modificari nesalvate”: o singura salvare pentru tot ce s-a schimbat pe pagina.
export function SaveBar({ ops, onDiscard, onSave }: { ops: PendingOp[]; onDiscard: () => void; onSave: () => void }) {
  const t = useTranslations('Admin.settings');
  const first = ops[0]?.items[0];
  const invalid = ops.some((op) => op.invalid);
  return (
    <ActionBar
      title={t('unsaved', { count: changeCount(ops) })}
      note={invalid ? t('fixInvalid') : first && t('changeSummary', { label: first.label, from: first.from, to: first.to })}
    >
      <Btn variant="link" onClick={onDiscard}>
        {t('discard')}
      </Btn>
      <Btn disabled={invalid} onClick={onSave}>
        {t('saveChanges')} <ArrowRight size={16} />
      </Btn>
    </ActionBar>
  );
}

function StatusIcon({ status }: { status: RunStatus | undefined }) {
  if (status === 'saved') return <Check size={16} className="adm-oktext" />;
  if (status === 'failed') return <CircleAlert size={16} className="adm-error" />;
  if (status === 'saving') return <Loader2 size={16} className="animate-spin" />;
  return null;
}

// Confirmarea salvarii: intai lista modificarilor (inainte → dupa), apoi — pe masura ce pleaca — ce a
// reusit si ce nu. Cat timp se trimit, fereastra nu se inchide.
export function SaveDialog({
  open,
  ops,
  run,
  onClose,
  onConfirm,
}: {
  open: boolean;
  /** modificarile curente (inainte de trimitere) */
  ops: PendingOp[];
  /** null pana cand adminul confirma */
  run: RunState | null;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const t = useTranslations('Admin.settings');
  const list = run ? run.ops : ops;
  const count = changeCount(list);
  const saving = !!run && !run.done;
  const countOf = (status: RunStatus) => changeCount(list.filter((op) => run?.status[op.id] === status));
  const failed = countOf('failed');
  const saved = countOf('saved');

  const title = !run ? t('confirmTitle') : saving ? t('savingTitle') : failed > 0 ? t('resultPartialTitle') : t('resultOkTitle');
  const body = !run
    ? t('confirmBody')
    : saving
      ? t('savingBody')
      : failed > 0
        ? t('resultPartialBody', { saved, failed })
        : t('resultOkBody', { count: saved });

  return (
    <AdminDialog open={open} onClose={onClose} title={title} description={body} busy={saving}>
      <div aria-live="polite">
        {list.map((op) => {
          const status = run?.status[op.id];
          return (
            <div key={op.id} title={op.code ?? undefined}>
              {op.items.map((item) => (
                <div key={item.label} className="adm-between adm-pair">
                  <span className="adm-flex">
                    <StatusIcon status={status} />
                    {item.label}
                  </span>
                  <b>
                    {item.from} <span aria-hidden>→</span>
                    <span className="sr-only">{t('becomes')}</span> {item.to}
                  </b>
                </div>
              ))}
              {status === 'saved' && <span className="sr-only">{t('opSaved')}</span>}
              {status === 'failed' && (
                <small role="alert" className="adm-error">
                  {run?.messages[op.id] ?? t('saveError')}
                </small>
              )}
            </div>
          );
        })}
      </div>
      {!run ? (
        <DialogActions onCancel={onClose} cancelLabel={t('back')}>
          <Btn variant="primary" onClick={onConfirm}>
            {t('confirmSave', { count })}
          </Btn>
        </DialogActions>
      ) : (
        <div className="adm-actions adm-end">
          <Btn variant={run.done ? 'primary' : 'plain'} disabled={saving} onClick={onClose}>
            {saving ? t('savingTitle') : t('close')}
          </Btn>
        </div>
      )}
    </AdminDialog>
  );
}
