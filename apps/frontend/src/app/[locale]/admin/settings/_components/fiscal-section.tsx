'use client';

import { Pencil } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState, type FormEvent } from 'react';
import {
  SELLER_FIELDS,
  isValidIban,
  isValidRoCui,
  normalizeIban,
  type SellerDetailsDto,
  type SellerField,
  type SellerProblemReason,
} from '@marketplace/shared';
import { toast } from '@/components/ui/toaster';
import { useBillingReadiness, useSellerDetails, useUpdateSellerDetails } from '@/hooks/use-billing';
import { ApiError } from '@/lib/api';
import { AdminDialog, Badge, Btn, Card, DialogActions, FormField, LoadFailed, Loading, TextInput } from '../../_ui';

// E-admin-platform-4 — datele fiscale ale platformei (furnizor pe facturi). Pana sunt reale,
// cumpararile si confirmarile de plata raspund 503 BILLING_NOT_CONFIGURED.
// Formularul are salvarea lui (validare CUI/IBAN + audit dedicat, toate campurile intr-un apel).
const FISCAL_MAX: Record<SellerField, number> = { name: 200, cui: 14, regCom: 40, address: 300, iban: 42 };

function clientProblem(field: SellerField, value: string): SellerProblemReason | null {
  const v = value.trim();
  if (!v) return 'MISSING';
  if (field === 'cui' && !isValidRoCui(v)) return 'INVALID';
  if (field === 'iban' && !isValidIban(normalizeIban(v))) return 'INVALID';
  return null;
}

export function FiscalDataSection({ openNow }: { openNow: boolean }) {
  const t = useTranslations('Admin.settings');
  const readiness = useBillingReadiness();
  const [open, setOpen] = useState(openNow);
  // linkul #fiscal (bannerul de facturare, cautarea) deschide direct formularul
  useEffect(() => {
    if (openNow) setOpen(true);
  }, [openNow]);
  return (
    <Card id="fiscal" aria-labelledby="fiscal-title" className="adm-padded adm-between adm-wrap adm-anchor">
      <div className="adm-stack">
        <div className="adm-flex">
          <h2 id="fiscal-title">{t('sections.fiscal.title')}</h2>
          {readiness.data && (
            <Badge tone={readiness.data.ready ? 'green' : 'orange'} dot>
              {t(readiness.data.ready ? 'home.complete' : 'home.incomplete')}
            </Badge>
          )}
        </div>
        <p>{t('fiscal.summary')}</p>
      </div>
      <Btn onClick={() => setOpen(true)}>
        <Pencil size={16} />
        {t('fiscal.edit')}
      </Btn>
      {open && <FiscalDialog onClose={() => setOpen(false)} />}
    </Card>
  );
}

function FiscalDialog({ onClose }: { onClose: () => void }) {
  const t = useTranslations('Admin.settings');
  const seller = useSellerDetails();
  const [busy, setBusy] = useState(false);
  return (
    <AdminDialog open onClose={onClose} title={t('sections.fiscal.title')} description={t('fiscal.hint')} busy={busy}>
      {seller.isPending && <Loading rows={4} />}
      {seller.isError && <LoadFailed onRetry={() => void seller.refetch()} />}
      {seller.data && <FiscalForm key={JSON.stringify(seller.data)} initial={seller.data} onClose={onClose} onBusy={setBusy} />}
    </AdminDialog>
  );
}

function FiscalForm({ initial, onClose, onBusy }: { initial: SellerDetailsDto; onClose: () => void; onBusy: (busy: boolean) => void }) {
  const t = useTranslations('Admin.settings');
  const tu = useTranslations('Admin.ui');
  const readiness = useBillingReadiness();
  const save = useUpdateSellerDetails();
  const [values, setValues] = useState<SellerDetailsDto>(initial);
  const [submitted, setSubmitted] = useState(false);
  const [serverErrors, setServerErrors] = useState<Partial<Record<SellerField, SellerProblemReason>>>({});

  const reasonText = (field: SellerField, reason: SellerProblemReason) =>
    reason === 'INVALID' ? t(`fiscal.errors.INVALID_${field === 'iban' ? 'iban' : 'cui'}`) : t(`fiscal.errors.${reason}`);

  // problemele curente (din readiness) raman afisate cat timp campul nu a fost modificat
  const storedProblem = (field: SellerField) =>
    values[field] === initial[field] ? readiness.data?.problems.find((p) => p.field === field)?.reason : undefined;

  const errorOf = (field: SellerField) => {
    const reason = serverErrors[field] ?? (submitted ? clientProblem(field, values[field]) : null) ?? storedProblem(field);
    return reason ? reasonText(field, reason) : undefined;
  };

  const dirty = SELLER_FIELDS.some((f) => values[f] !== initial[f]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (SELLER_FIELDS.some((f) => clientProblem(f, values[f]))) return;
    onBusy(true);
    save.mutate(values, {
      onSuccess: () => toast.success(t('fiscal.saved')),
      onError: (err) => {
        const details =
          err instanceof ApiError && Array.isArray(err.details) ? (err.details as { field: SellerField; reason: SellerProblemReason }[]) : [];
        setServerErrors(Object.fromEntries(details.map((d) => [d.field, d.reason])));
        toast.error(details.length ? reasonText(details[0].field, details[0].reason) : t('saveError'));
      },
      onSettled: (_data, err) => {
        onBusy(false);
        if (!err) onClose();
      },
    });
  };

  return (
    <form className="adm-stack" onSubmit={submit} noValidate>
      {SELLER_FIELDS.map((field) => (
        <FormField key={field} label={t(`fiscal.${field}`)} error={errorOf(field)}>
          <TextInput
            value={values[field]}
            maxLength={FISCAL_MAX[field]}
            autoComplete="off"
            spellCheck={false}
            changed={values[field] !== initial[field]}
            onChange={(e) => {
              const value = e.target.value;
              setValues((v) => ({ ...v, [field]: value }));
              setServerErrors((s) => ({ ...s, [field]: undefined }));
            }}
          />
        </FormField>
      ))}
      <small>{t(dirty ? 'fiscal.unsaved' : 'fiscal.separate')}</small>
      <DialogActions onCancel={onClose} cancelLabel={tu('cancel')} busy={save.isPending}>
        <Btn type="submit" variant="primary" disabled={save.isPending}>
          {t('fiscal.save')}
        </Btn>
      </DialogActions>
    </form>
  );
}
