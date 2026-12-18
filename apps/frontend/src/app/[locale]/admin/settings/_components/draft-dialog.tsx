'use client';

import { useTranslations } from 'next-intl';
import { useState, type FormEvent, type ReactNode } from 'react';
import { AdminDialog, Btn, DialogActions } from '../../_ui';
import { SettingsDraftProvider, opIdOfField, useSettingsDraft, type DraftValue, type Drafts } from './settings-drafts';
import { usePendingOps, type SettingsData } from './use-pending-ops';

interface DraftDialogProps {
  onClose: () => void;
  title: ReactNode;
  /** explicatie scurta, deasupra butoanelor */
  hint?: ReactNode;
  data: SettingsData;
  wide?: boolean;
  children: ReactNode;
}

// Dialog in care se schimba una sau mai multe valori din Setari. Lucreaza pe o copie: „Aplica” duce
// schimbarile in lista de modificari nesalvate a paginii (bara de jos), „Renunta” nu lasa nimic in urma.
// Verificarile sunt aceleasi ca pe pagina (usePendingOps). Montat doar cat e deschis, deci la
// redeschidere porneste de la valorile de acum.
export function DraftDialog({ open, ...rest }: DraftDialogProps & { open: boolean }) {
  return open ? <OpenDialog {...rest} /> : null;
}

function OpenDialog({ onClose, title, hint, data, wide, children }: DraftDialogProps) {
  const t = useTranslations('Admin.settings');
  const tu = useTranslations('Admin.ui');
  const page = useSettingsDraft();
  const [local, setLocal] = useState<Drafts>(page.drafts);
  const [touched, setTouched] = useState<Record<string, { value: DraftValue; server: DraftValue }>>({});
  const { problems } = usePendingOps(data, local);

  const setField = (field: string, value: DraftValue, server: DraftValue) => {
    setLocal((d) => {
      const next = { ...d };
      if (value === server) delete next[field];
      else next[field] = value;
      return next;
    });
    setTouched((d) => ({ ...d, [field]: { value, server } }));
  };
  const touchedOps = new Set(Object.keys(touched).map(opIdOfField));
  // eroarea ultimei salvari ramane la vedere pana cand valoarea se schimba din nou
  const failures = Object.fromEntries(Object.entries(page.failures).filter(([op]) => !touchedOps.has(op)));
  const blocked = Object.keys(touched).some((f) => problems[f]);

  const apply = (e: FormEvent) => {
    e.preventDefault();
    if (blocked) return;
    for (const [field, { value, server }] of Object.entries(touched)) page.setField(field, value, server);
    onClose();
  };

  return (
    <AdminDialog open onClose={onClose} title={title} wide={wide}>
      <SettingsDraftProvider value={{ drafts: local, setField, problems, failures, busy: page.busy }}>
        <form className="adm-stack" onSubmit={apply} noValidate>
          {children}
          <small>
            {hint} {t('applyHint')}
          </small>
          <DialogActions onCancel={onClose} cancelLabel={tu('cancel')}>
            <Btn type="submit" variant="primary" disabled={blocked}>
              {t('apply')}
            </Btn>
          </DialogActions>
        </form>
      </SettingsDraftProvider>
    </AdminDialog>
  );
}
