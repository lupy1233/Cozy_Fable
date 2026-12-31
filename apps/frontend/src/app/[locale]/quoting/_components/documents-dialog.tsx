'use client';

import { FileText, Download, Lock, Send, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useState } from 'react';
import { QUOTING_DOCUMENT_KINDS, QUOTING_PRICED_DOCUMENT_KINDS, type QuotingDocumentKind } from '@marketplace/shared';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { toast } from '@/components/ui/toaster';
import {
  openPendingTab,
  useDeleteDocument,
  useDownloadDocument,
  useFreezeVersion,
  useGenerateDocument,
  useProjectDocuments,
  useProjectVersions,
} from '@/hooks/use-quoting-documents';
import { cn } from '@/lib/utils';
import { useQuotingErrorText } from './error-text';
import { useQuotingFormat } from './format';
import { SendPanel } from './send-panel';

// OR-4 2b — versiunile inghetate si documentele proiectului (docs/20 §OR-4 livrabilul 4).
//  - Documentele se genereaza dintr-o versiune inghetata (D-OR-27); din ciorna, nimic. Inghetarea cere ciorna salvata si
//    modul FULL; in doar citire se genereaza si se descarca din versiunile existente, dar nu se sterge.
//  - Necesarul cu preturi de achizitie apare doar pentru cine vede costurile (D-OR-26); serverul il refuza oricum celorlalti.
//  - Fisierele vin prin adresa presemnata, ceruta la clic.

const PRICED = new Set<string>(QUOTING_PRICED_DOCUMENT_KINDS);
// docs/23: doua seturi de hartii cu coduri diferite. Cel de productie (C1-01, acelasi cod cu fisierele pentru masini) sta primul
// si spune ca el merge la fierastrau; planul si etichetele din oferta (R1, R2…) raman pentru estimare
const PRODUCTION = new Set<QuotingDocumentKind>(['production_sheets_pdf', 'production_labels_pdf']);

// OR-P: toComplete = produsele fara pret din calculul de acum (avertizarea de la inghetare)
type DocumentsProps = { projectId: string; readOnly: boolean; viewCosts: boolean; draftSaved: boolean; toComplete?: string[] };
export function DocumentsButton(props: DocumentsProps) {
  const t = useTranslations('Quoting.documents');
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)} aria-label={t('open')} title={t('openHint')} data-testid="documents-open">
        <FileText className="h-4 w-4" aria-hidden />
        <span className="hidden min-[1680px]:inline">{t('open')}</span>
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex max-h-[90vh] max-w-2xl flex-col overflow-hidden" data-testid="documents-dialog">
          {open && <DocumentsPanel {...props} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

export function DocumentsPanel({ projectId, readOnly, viewCosts, draftSaved, toComplete = [] }: DocumentsProps) {
  const t = useTranslations('Quoting.documents');
  const f = useQuotingFormat();
  const errText = useQuotingErrorText();
  const versions = useProjectVersions(projectId, true);
  const documents = useProjectDocuments(projectId, true);
  const freeze = useFreezeVersion(projectId);
  const generate = useGenerateDocument(projectId);
  const download = useDownloadDocument(projectId);
  const remove = useDeleteDocument(projectId);
  const [selected, setSelected] = useState<number | null>(null);
  // OR-6: trimiterea versiunii alese catre client inlocuieste continutul ferestrei (cu inapoi)
  const [sending, setSending] = useState<number | null>(null);
  const list = useMemo(() => versions.data ?? [], [versions.data]);
  // implicit: cea mai noua versiune (lista vine descrescator)
  useEffect(() => {
    if (selected === null && list.length) setSelected(list[0].versionNo);
  }, [list, selected]);
  const fail = (e: unknown) => toast.error(t('failed', { reason: errText(e) }));
  const kinds = QUOTING_DOCUMENT_KINDS.filter((k) => viewCosts || !PRICED.has(k));
  const pending = generate.isPending ? generate.variables?.kind : null;
  const used = documents.data?.used ?? 0;
  const limit = documents.data?.limit ?? 50;

  const onFreeze = () =>
    freeze.mutate(undefined, {
      onSuccess: (v) => {
        setSelected(v.versionNo);
        toast.success(t('frozen', { n: v.versionNo }));
        if (toComplete.length) toast.warning(t('frozenToComplete', { n: toComplete.length }));
      },
      onError: fail,
    });
  const onGenerate = (kind: QuotingDocumentKind) => {
    if (selected === null) return;
    const tab = openPendingTab();
    generate.mutate(
      { versionNo: selected, kind },
      {
        onSuccess: (d) => {
          toast.success(d.replaced ? t('replaced') : t('generated'));
          tab.go(d.url);
        },
        onError: (e) => {
          tab.cancel();
          fail(e);
        },
      },
    );
  };
  const freezeBlocked = readOnly ? t('freezeReadOnly') : !draftSaved ? t('freezeUnsaved') : null;
  if (sending !== null) return <SendPanel projectId={projectId} versionNo={sending} onBack={() => setSending(null)} />;

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('title')}</DialogTitle>
        <DialogDescription>{t('description')}</DialogDescription>
      </DialogHeader>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-1">
        <section className="flex flex-col gap-2" aria-label={t('title')}>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" onClick={onFreeze} disabled={!!freezeBlocked || freeze.isPending} title={freezeBlocked ?? t('freezeHint')} data-testid="documents-freeze">
              {t('freeze')}
            </Button>
            {freezeBlocked && <span className="text-meta text-muted-foreground" data-testid="documents-freeze-blocked">{freezeBlocked}</span>}
          </div>
          {/* OR-P: produsele fara pret — versiunea se poate ingheta, oferta pentru client nu (serverul refuza PDF-ul) */}
          {toComplete.length > 0 && (
            <p className="rounded bg-amber-soft px-2 py-1 text-meta text-brass-ink" role="status" data-testid="documents-to-complete">
              {t('toComplete', { n: toComplete.length, names: toComplete.join(', ') })}
            </p>
          )}
          {versions.isSuccess && list.length === 0 ? (
            <p className="text-ui text-muted-foreground" data-testid="documents-no-versions">
              {t('noVersions')}
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t('title')}>
              {list.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  role="radio"
                  aria-checked={selected === v.versionNo}
                  onClick={() => setSelected(v.versionNo)}
                  className={cn(
                    'rounded-md border px-2.5 py-1 text-left text-meta transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut',
                    selected === v.versionNo ? 'border-walnut bg-walnut/10' : 'border-border hover:bg-secondary',
                  )}
                  data-testid="documents-version"
                >
                  <span className="block font-semibold">{t('version', { n: v.versionNo })}</span>
                  <span className="block text-muted-foreground">{t('versionMeta', { date: f.date(v.createdAt), total: f.money(v.totals.final) })}</span>
                </button>
              ))}
            </div>
          )}
        </section>

        {selected !== null && (
          <section className="flex items-center justify-between gap-3 rounded border border-walnut/30 bg-walnut/5 px-2 py-1.5" data-testid="documents-send-row">
            <span className="text-ui font-semibold">{t('sendTitle', { n: selected })}</span>
            <Button type="button" size="sm" className="h-7 px-2" onClick={() => setSending(selected)} title={t('sendHint')} data-testid="documents-send">
              <Send className="h-4 w-4" aria-hidden />
              {t('send')}
            </Button>
          </section>
        )}

        {selected !== null && (
          <div className="flex flex-col gap-4" data-testid="documents-kinds">
            {(['production', 'offer'] as const).map((group) => (
              <section key={group} className="flex flex-col gap-1.5" aria-label={t(`groups.${group}`)} data-testid={`documents-group-${group}`}>
                <div>
                  <h3 className="text-ui font-semibold">{t(`groups.${group}`)}</h3>
                  {group === 'production' && <p className="text-meta text-muted-foreground">{t('groups.productionHint')}</p>}
                </div>
                {kinds
                  .filter((k) => PRODUCTION.has(k) === (group === 'production'))
                  .map((k) => (
                    <div key={k} className="flex items-center justify-between gap-3 border-b border-border/50 py-1 last:border-0">
                      <span className="min-w-0 text-ui">
                        <span className="flex items-center gap-1.5">
                          {PRICED.has(k) && <Lock className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />}
                          {t(`kinds.${k}`)}
                        </span>
                        {/* cotele ofertei nu sunt toate bune de taiat: la fierastrau merge lista din „Producție” */}
                        {k === 'cut_list_csv' && <span className="block text-meta text-muted-foreground" data-testid="documents-cut-list-hint">{t('cutListHint')}</span>}
                      </span>
                      <Button type="button" size="sm" variant="outline" className="h-7 px-2" onClick={() => onGenerate(k)} disabled={generate.isPending} data-testid={`documents-generate-${k}`}>
                        {pending === k ? '…' : t('generate')}
                      </Button>
                    </div>
                  ))}
              </section>
            ))}
          </div>
        )}

        <section className="flex flex-col gap-1.5" data-testid="documents-list">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="font-serif text-lg">{t('listTitle')}</h3>
            <span className={cn('text-meta', used >= limit ? 'font-semibold text-crimson' : 'text-muted-foreground')} data-testid="documents-used">
              {t('used', { used, limit })}
            </span>
          </div>
          {documents.data && documents.data.items.length === 0 && <p className="text-ui text-muted-foreground">{t('empty')}</p>}
          {(documents.data?.items ?? []).map((d) => (
            <div key={d.id} className="flex items-center justify-between gap-2 border-b border-border/50 py-1 last:border-0" data-testid="documents-item">
              <div className="min-w-0">
                <div className="truncate text-ui">{t(`kinds.${d.kind}`)}</div>
                <div className="truncate text-meta text-muted-foreground">
                  {t('version', { n: d.versionNo })} · {f.date(d.createdAt)} · {d.filename}
                </div>
              </div>
              <div className="flex shrink-0 gap-1">
                <Button type="button" size="sm" variant="outline" className="h-7 px-2" onClick={() => download.mutate({ documentId: d.id, tab: openPendingTab() }, { onError: fail })} aria-label={t('download')} title={t('download')} data-testid="documents-download">
                  <Download className="h-4 w-4" aria-hidden />
                </Button>
                {!readOnly && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 px-2"
                    onClick={() => {
                      if (!window.confirm(t('deleteConfirm', { name: d.filename }))) return;
                      remove.mutate(d.id, { onSuccess: () => toast.success(t('deleted')), onError: fail });
                    }}
                    aria-label={t('delete')}
                    title={t('delete')}
                    data-testid="documents-delete"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </Button>
                )}
              </div>
            </div>
          ))}
        </section>
      </div>
    </>
  );
}
