'use client';

import type { AdminBillingOrderItemDto } from '@marketplace/shared';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useUpdateEInvoice } from '@/hooks/use-billing';
import { toast } from '@/components/ui/toaster';
import { AdminDialog, Btn, DialogActions, FormField, SelectInput, TextInput } from '../../_ui';
import { usePaymentErrorText } from './use-payment-error-text';

const EDITABLE_E_INVOICE = ['PENDING', 'UPLOADED', 'VALIDATED', 'REJECTED'] as const;
type EditableEInvoice = (typeof EDITABLE_E_INVOICE)[number];

// Actualizare stare e-Factura: ce a facut contabilul in SPV (index incarcare / descarcare).
export function EInvoiceDialog({ order, onClose }: { order: AdminBillingOrderItemDto; onClose: () => void }) {
  const t = useTranslations('AdminPayments');
  const errorText = usePaymentErrorText();
  const update = useUpdateEInvoice();
  const initial = (EDITABLE_E_INVOICE as readonly string[]).includes(order.eInvoiceStatus ?? '')
    ? (order.eInvoiceStatus as EditableEInvoice)
    : 'PENDING';
  const [status, setStatus] = useState<EditableEInvoice>(initial);
  const [uploadId, setUploadId] = useState(order.anafUploadId ?? '');
  const [downloadId, setDownloadId] = useState(order.anafDownloadId ?? '');
  const needsUpload = status === 'UPLOADED' || status === 'VALIDATED';
  const digits = (v: string) => v === '' || /^\d{1,20}$/.test(v);
  const canSave = !update.isPending && digits(uploadId) && digits(downloadId) && (!needsUpload || uploadId !== '');

  const save = () => {
    if (!canSave) return;
    update.mutate(
      {
        orderId: order.id,
        status,
        anafUploadId: uploadId || undefined,
        anafDownloadId: downloadId || undefined,
      },
      {
        onSuccess: () => {
          toast.success(t('eInvoice.updated'));
          onClose();
        },
        onError: (err) => toast.error(errorText(err)),
      },
    );
  };

  return (
    <AdminDialog open onClose={onClose} title={t('eInvoice.dialogTitle')} description={`${order.companyName} · ${order.invoiceLabel}`} busy={update.isPending}>
      <FormField label={t('col.eInvoice')}>
        <SelectInput value={status} onChange={(e) => setStatus(e.target.value as EditableEInvoice)}>
          {EDITABLE_E_INVOICE.map((s) => (
            <option key={s} value={s}>
              {t(`eInvoice.status.${s}`)}
            </option>
          ))}
        </SelectInput>
      </FormField>
      <FormField label={t('eInvoice.uploadId')}>
        <TextInput inputMode="numeric" maxLength={20} value={uploadId} onChange={(e) => setUploadId(e.target.value.replace(/\D/g, ''))} />
      </FormField>
      <FormField label={t('eInvoice.downloadId')}>
        <TextInput inputMode="numeric" maxLength={20} value={downloadId} onChange={(e) => setDownloadId(e.target.value.replace(/\D/g, ''))} />
      </FormField>
      <DialogActions onCancel={onClose} cancelLabel={t('no')} busy={update.isPending}>
        <Btn variant="primary" disabled={!canSave} onClick={save}>
          {t('eInvoice.save')}
        </Btn>
      </DialogActions>
    </AdminDialog>
  );
}
