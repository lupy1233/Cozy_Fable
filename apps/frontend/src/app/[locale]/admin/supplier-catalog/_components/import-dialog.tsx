'use client';

import { ChevronDown } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { Dropzone } from '@/components/ui/dropzone';
import { toast } from '@/components/ui/toaster';
import {
  fetchSupplierExport,
  useApplySupplierImport,
  useDiscardSupplierImport,
  usePreviewSupplierImport,
  type SupplierCatalogRoleDto,
} from '@/hooks/use-admin-supplier-catalog';
import { ApiError } from '@/lib/api';
import { IMPORT_ACCEPT, IMPORT_MAX_BYTES, importFileToCsv, saveCatalogExport } from '@/lib/quoting/catalog-file';
import type { CatalogImportBatch } from '@/lib/quoting/types';
import { XlsxError } from '@/lib/quoting/xlsx';
import { AdminDialog, Badge, Btn, CheckField, DataTable, DialogActions, Notice } from '../../_ui';
import { roleName, useCatalogError, useCatalogMoney, useGroupLabel } from './shared';

const SHOWN = 200;
const TONE = { CREATE: 'green', UPDATE: 'blue', UNCHANGED: '', ERROR: 'red' } as const;

// Excel / CSV: descarci, completezi, incarci; diferentele se vad inainte de aplicare (D-OR-10).
export function ImportDialog({ roles, onClose }: { roles: SupplierCatalogRoleDto[]; onClose: () => void }) {
  const t = useTranslations('AdminSupplierCatalog.transfer');
  const tq = useTranslations('Quoting.catalogPage.transfer');
  const tu = useTranslations('AdminSupplierCatalog.units');
  const locale = useLocale();
  const money = useCatalogMoney();
  const groupLabel = useGroupLabel();
  const errorText = useCatalogError();
  const preview = usePreviewSupplierImport();
  const apply = useApplySupplierImport();
  const discard = useDiscardSupplierImport();
  const [batch, setBatch] = useState<CatalogImportBatch | null>(null);
  const [changesOnly, setChangesOnly] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [reading, setReading] = useState(false);

  const doExport = async (kind: 'csv' | 'xlsx') => {
    setExporting(true);
    setProblem(null);
    try {
      saveCatalogExport(await fetchSupplierExport(), kind);
    } catch (err) {
      setProblem(errorText(err));
    } finally {
      setExporting(false);
    }
  };
  const onFile = async (files: FileList) => {
    const file = files[0];
    if (!file || reading || preview.isPending) return;
    setProblem(null);
    if (file.size > IMPORT_MAX_BYTES) return setProblem(tq('tooLarge'));
    setReading(true);
    try {
      const csv = await importFileToCsv(file);
      preview.mutate({ csv, fileName: file.name.slice(0, 200) }, { onSuccess: setBatch, onError: (err) => setProblem(errorText(err)) });
    } catch (err) {
      setProblem(err instanceof XlsxError ? tq(`xlsx.${err.reason}`) : tq('unreadable'));
    } finally {
      setReading(false);
    }
  };
  // o previzualizare parasita nu ramane agatata pe server
  const drop = () => {
    if (batch) discard.mutate(batch.id);
    setBatch(null);
  };
  const close = () => {
    drop();
    onClose();
  };
  const doApply = () => {
    if (!batch) return;
    apply.mutate(batch.id, {
      onSuccess: (r) => {
        toast.success(t('applied', { count: r.count }));
        onClose();
      },
      onError: (err) => {
        if (err instanceof ApiError && err.code === 'CATALOG_IMPORT_STALE') setBatch(null);
        setProblem(errorText(err));
      },
    });
  };

  const changes = batch ? batch.summary.create + batch.summary.update : 0;
  const rows = batch?.diff.filter((d) => !changesOnly || d.action !== 'UNCHANGED') ?? [];
  return (
    <AdminDialog open onClose={close} title={t('title')} busy={apply.isPending} wide>
      <div className="adm-stack">
        {problem && (
          <Notice tone="red" role="alert">
            {problem}
          </Notice>
        )}
        {!batch && (
          <>
            <p>{t('step1')}</p>
            <div className="adm-flex adm-wrap">
              <Btn onClick={() => void doExport('xlsx')} disabled={exporting}>
                {tq('exportXlsx')}
              </Btn>
              <Btn onClick={() => void doExport('csv')} disabled={exporting}>
                {tq('exportCsv')}
              </Btn>
            </div>
            <p>{t('step2')}</p>
            <details>
              <summary className="adm-flex">
                {t('codes')} <ChevronDown size={16} />
              </summary>
              <DataTable
                compact
                label={t('codes')}
                columns={[{ label: t('col.role') }, { label: 'roleCode' }, { label: 'group' }, { label: 'unit' }]}
                rows={roles.map((r) => ({
                  id: r.id,
                  cells: [roleName(r, locale), r.code, <span key="g" title={groupLabel(r.group)}>{r.group}</span>, <span key="u" title={tu(r.defaultUnit)}>{r.defaultUnit}</span>],
                }))}
              />
            </details>
            <Dropzone
              onFiles={(f) => void onFile(f)}
              accept={IMPORT_ACCEPT}
              multiple={false}
              label={reading || preview.isPending ? tq('reading') : tq('chooseFile')}
              hint={t('dropHint')}
              className="adm-drop"
            />
            <small>{t('noSizes')}</small>
          </>
        )}
        {batch && (
          <>
            <Notice tone="blue">{tq('previewTitle')}</Notice>
            <div className="adm-flex adm-wrap">
              <Badge>{tq('sum.rows', { n: batch.summary.rows })}</Badge>
              <Badge tone="green">{tq('sum.create', { n: batch.summary.create })}</Badge>
              <Badge tone="blue">{tq('sum.update', { n: batch.summary.update })}</Badge>
              <Badge>{tq('sum.unchanged', { n: batch.summary.unchanged })}</Badge>
              <Badge tone={batch.summary.error ? 'red' : ''}>{tq('sum.error', { n: batch.summary.error })}</Badge>
            </div>
            {batch.summary.error > 0 && <Notice tone="orange">{tq('errorsSkipped')}</Notice>}
            <CheckField label={tq('changesOnly')} checked={changesOnly} onChange={(e) => setChangesOnly(e.target.checked)} />
            <DataTable
              compact
              label={tq('previewTitle')}
              columns={[
                { label: tq('col.row'), num: true },
                { label: tq('col.item') },
                { label: tq('col.action') },
                { label: tq('col.before'), num: true },
                { label: tq('col.after'), num: true },
                { label: tq('col.details') },
              ]}
              rows={rows.slice(0, SHOWN).map((d) => ({
                id: String(d.rowNo),
                cells: [
                  d.rowNo,
                  <>
                    <b>{d.after?.nameRo ?? '—'}</b>
                    <small>{[d.key.supplierName, d.key.supplierCode].filter(Boolean).join(' · ')}</small>
                  </>,
                  <Badge key="a" tone={TONE[d.action]}>
                    {tq(`action.${d.action}`)}
                  </Badge>,
                  d.before?.price != null ? money(d.before.price, d.before.currency) : '—',
                  d.after?.listPrice != null ? money(d.after.listPrice, d.after.currency) : '—',
                  d.action === 'ERROR' ? d.errors.join('; ') : d.changes.map((c) => (['new', 'price', 'currency'].includes(c) ? tq(`change.${c}`) : c)).join(', ') || '—',
                ],
              }))}
              empty={<p>{t('noChanges')}</p>}
            />
            {rows.length > SHOWN && <small>{tq('truncated', { n: rows.length - SHOWN })}</small>}
            <DialogActions onCancel={drop} cancelLabel={tq('discard')} busy={apply.isPending}>
              <Btn variant="primary" onClick={doApply} disabled={apply.isPending || changes === 0}>
                {apply.isPending ? tq('applying') : t('apply', { count: changes })}
              </Btn>
            </DialogActions>
          </>
        )}
      </div>
    </AdminDialog>
  );
}
