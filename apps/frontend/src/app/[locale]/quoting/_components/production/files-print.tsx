'use client';

import { QUOTING_LABEL_ORDERS, QUOTING_PRODUCTION_SECTIONS, type QuotingDocumentKind, type QuotingDocumentOptions, type QuotingLabelOrder, type QuotingProductionSection } from '@marketplace/shared';
import { Printer } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { toast } from '@/components/ui/toaster';
import { openPendingTab, useGenerateDocument } from '@/hooks/use-quoting-documents';
import type { ProductionSource } from '@/hooks/use-quoting-production';
import { ownCutFormat } from '@/lib/quoting/production-files';
import type { ProductionIndex } from '@/lib/quoting/production-model';
import { Btn, CheckField } from '../../../admin/_ui';
import { useQuotingErrorText } from '../error-text';
import { FrozenRules } from './bits';
import { FreezeButton, type Freeze } from './calc-sheet';
import { Choose, FileGroup, Labelled, Warn, type FileState, type Folding } from './files-bits';

// docs/23 — „De tipărit”: fisele si etichetele, PDF-uri facute de server dintr-o versiune inghetata. Fara nicio alegere cererea
// (si hartia) raman cele de pana acum; doar ce alege omul pleaca in `options`.

type PrintKind = Extract<QuotingDocumentKind, 'production_sheets_pdf' | 'production_labels_pdf'>;

/** cererea unui PDF din versiunea aratata; fila se deschide din apasare, altfel browserul o blocheaza ca fereastra nedorita */
export function usePrint(projectId: string, source: ProductionSource) {
  const t = useTranslations('Quoting.production.files.print');
  const tDocs = useTranslations('Quoting.documents');
  const errText = useQuotingErrorText();
  const generate = useGenerateDocument(projectId);
  return {
    pending: generate.isPending,
    making: generate.isPending ? (generate.variables?.kind ?? null) : null,
    make: (kind: PrintKind, options?: QuotingDocumentOptions) => {
      if (source === 'draft') return;
      const tab = openPendingTab();
      generate.mutate(
        { versionNo: source, kind, ...(options ? { options } : {}) },
        {
          onSuccess: (d) => {
            tab.go(d.url);
            toast.success(t('made'));
          },
          onError: (e) => {
            tab.cancel();
            toast.error(tDocs('failed', { reason: errText(e) }));
          },
        },
      );
    },
  };
}

export function PrintGroup({ index, projectId, source, onSource, freeze, blocked, state, folding }: { index: ProductionIndex; projectId: string; source: ProductionSource; onSource: (s: ProductionSource) => void; freeze: Freeze; blocked: number; state: FileState; folding: Folding }) {
  const t = useTranslations('Quoting.production.files');
  return (
    <FileGroup id="print" title={t('print.title')} hint={t('print.hint')} Icon={Printer} state={source === 'draft' ? { tone: 'silver', text: t('fromVersion') } : state} folding={folding} wide>
      {source === 'draft' ? (
        <>
          <p data-testid="files-print-draft">{t('print.draft')}</p>
          {freeze.why && <p className="adm-pr-ff-note">{freeze.why}</p>}
          <div className="adm-pr-ff-actions">
            <FreezeButton freeze={freeze} testId="files-print-freeze" />
            {freeze.latest !== null && (
              <Btn onClick={freeze.toLatest} data-testid="files-print-use-version">
                {t('print.useVersion', { n: freeze.latest })}
              </Btn>
            )}
          </div>
        </>
      ) : (
        <>
          {blocked > 0 && <Warn testId="files-print-errors">{t('print.withErrors', { n: blocked })}</Warn>}
          <FrozenRules index={index} onDraft={() => onSource('draft')} />
          <Papers index={index} projectId={projectId} source={source} />
        </>
      )}
    </FileGroup>
  );
}

const sheetOptions = (parts: readonly QuotingProductionSection[]): QuotingDocumentOptions | undefined => (parts.length === QUOTING_PRODUCTION_SECTIONS.length ? undefined : { sheets: [...parts] });
interface LabelChoice { order: QuotingLabelOrder; cutSize: boolean; barcodeOnAll: boolean }
const labelOptions = ({ order, cutSize, barcodeOnAll }: LabelChoice): QuotingDocumentOptions | undefined =>
  order === 'CABINETS' && !cutSize && !barcodeOnAll ? undefined : { labels: { ...(order === 'CABINETS' ? {} : { order }), ...(cutSize ? { cutSize } : {}), ...(barcodeOnAll ? { barcodeOnAll } : {}) } };

function Papers({ index, projectId, source }: { index: ProductionIndex; projectId: string; source: number }) {
  const t = useTranslations('Quoting.production.files.print');
  const print = usePrint(projectId, source);
  const [parts, setParts] = useState<readonly QuotingProductionSection[]>(QUOTING_PRODUCTION_SECTIONS);
  const [labels, setLabels] = useState<LabelChoice>({ order: 'CABINETS', cutSize: false, barcodeOnAll: false });
  return (
    <>
      <div className="adm-pr-ff-papers">
        <Paper
          title={t('sheets')}
          making={print.making === 'production_sheets_pdf'}
          disabled={print.pending || !parts.length}
          onMake={() => print.make('production_sheets_pdf', sheetOptions(parts))}
          testId="files-print-sheets"
        >
          <fieldset>
            <legend>{t('parts')}</legend>
            {QUOTING_PRODUCTION_SECTIONS.map((s) => (
              <CheckField key={s} checked={parts.includes(s)} onChange={(e) => setParts(QUOTING_PRODUCTION_SECTIONS.filter((x) => (x === s ? e.target.checked : parts.includes(x))))} label={t(`part.${s}`)} data-testid={`files-sheets-${s}`} />
            ))}
          </fieldset>
          {!parts.length && <p className="adm-pr-ff-note">{t('partsNone')}</p>}
        </Paper>
        <Paper title={t('labels')} making={print.making === 'production_labels_pdf'} disabled={print.pending} onMake={() => print.make('production_labels_pdf', labelOptions(labels))} testId="files-print-labels">
          <Labelled label={t('order')}>
            <Choose value={labels.order} onChange={(v) => setLabels((l) => ({ ...l, order: v as QuotingLabelOrder }))} label={t('order')} testId="files-labels-order">
              {QUOTING_LABEL_ORDERS.map((o) => (
                <option key={o} value={o}>
                  {/* la firma cu foaia ei, „lista de debitare” e alta: ordinea aceasta ramane a listei cu P001 */}
                  {o === 'SUPPLIER' && ownCutFormat(index) ? t('supplierList') : t(`orders.${o}`)}
                </option>
              ))}
            </Choose>
          </Labelled>
          <CheckField checked={labels.cutSize} onChange={(e) => setLabels((l) => ({ ...l, cutSize: e.target.checked }))} label={t('cutSize')} data-testid="files-labels-cut-size" />
          <CheckField checked={labels.barcodeOnAll} onChange={(e) => setLabels((l) => ({ ...l, barcodeOnAll: e.target.checked }))} label={t('barcodeOnAll')} data-testid="files-labels-barcode" />
          <p className="adm-pr-ff-note">{t('paper', { n: index.totals.pieces })}</p>
        </Paper>
      </div>
      <p className="adm-pr-ff-note">{t('replaces')}</p>
    </>
  );
}

function Paper({ title, making, disabled, onMake, testId, children }: { title: string; making: boolean; disabled: boolean; onMake: () => void; testId: string; children: ReactNode }) {
  const t = useTranslations('Quoting.production.files.print');
  return (
    <div className="adm-pr-ff-paper">
      {children}
      <Btn disabled={disabled} onClick={onMake} data-testid={testId}>
        <Printer size={17} aria-hidden />
        {making ? t('making') : title}
      </Btn>
    </div>
  );
}
