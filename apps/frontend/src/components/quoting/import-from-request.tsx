'use client';

import { IMPORT_CHOOSE_FLAGS, type ImportFlagCode, type ImportPreviewDto, type ImportPreviewPieceDto, type QuotingImportResultDto } from '@marketplace/shared';
import { PackagePlus, Undo2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useState } from 'react';
import { Link } from '@/i18n/routing';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { AvailableWithPlan } from '@/components/billing/available-with-plan';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { SkeletonList } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toaster';
import { useMoney } from '@/hooks/use-money';
import { useQuotingAccess } from '@/hooks/use-quoting';
import { useImportPieces, useImportPreview, useUndoImport } from '@/hooks/use-quoting-import';
import { useQuotingErrorText } from '@/app/[locale]/quoting/_components/error-text';
import { AiRequestButton } from './ai-proposal';

// OR-5a (D-OR-19, in doi pasi) — butonul „Adauga in oferta piesele clientului” de pe fisa unei cereri preluate.
// Pasul 1: lista pieselor cu pretul din catalogul firmei si semnele („de verificat” / „alege”); firma bifeaza.
// Pasul 2: „Adauga” — piesele intra in proiectul de ofertare al preluarii (creat la primul import); importul se poate anula.
// D-OR-24: firma fara unealta (Silver) vede butonul inactiv, cu „Disponibil cu Gold”; abonamentul expirat → inactiv, cu motivul.

const OCCUPYING = new Set(['ACTIVE', 'OFFER_SENT']);
// pornite din oficiu: ce nu e inca in oferta (sau s-a schimbat in cerere); ce a scos firma ramane la alegerea ei
const PRESELECTED = new Set(['NEW', 'CHANGED']);
const SELECTABLE = new Set(['NEW', 'CHANGED', 'UNDONE', 'REMOVED_BY_FIRM']);
const isChoose = (f: ImportFlagCode) => (IMPORT_CHOOSE_FLAGS as readonly string[]).includes(f);

// OR-5: alaturi, „Propunere AI din cerere” pentru camerele fara piese 3D (bucatariile si restul), cu aceleasi conditii
export function ImportFromRequestButton({
  claimSlotId,
  claimStatus,
  visible = true,
  className,
  rooms = [],
}: {
  claimSlotId: string;
  claimStatus: string;
  visible?: boolean;
  className?: string;
  rooms?: { id: string; roomType: string; has3d: boolean }[];
}) {
  const t = useTranslations('Quoting.import');
  const access = useQuotingAccess(visible);
  const [open, setOpen] = useState(false);
  // fara raspuns (membrul fara QUOTING_USE, firma neaprobata, eroare) butonul nu apare: nu ar avea ce face
  if (!visible || !access.data || !OCCUPYING.has(claimStatus)) return null;
  const mode = access.data.mode;
  // doar citire din cauza planului (Silver cu proiecte vechi) = tot „Disponibil cu Gold”; restul = abonamentul expirat
  const disabledReason = mode === 'NONE' || (mode === 'READ_ONLY' && access.data.readOnlyReason === 'PLAN_WITHOUT_FEATURE') ? 'none' : mode === 'READ_ONLY' ? 'readOnly' : null;
  return (
    <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-1', className)} data-testid="import-from-request">
      <Button type="button" variant="outline" size="sm" disabled={!!disabledReason} onClick={() => setOpen(true)} data-testid="import-from-request-open">
        <PackagePlus className="h-4 w-4" aria-hidden />
        {t('button')}
      </Button>
      {!disabledReason && <AiRequestButton claimSlotId={claimSlotId} rooms={rooms} />}
      {disabledReason === 'none' && <AvailableWithPlan feature="QUOTING_TOOL" className="text-sm text-muted-foreground" />}
      {disabledReason === 'readOnly' && <span className="text-sm text-muted-foreground">{t('readOnly')}</span>}
      {open && <ImportDialog claimSlotId={claimSlotId} onClose={() => setOpen(false)} />}
    </div>
  );
}

function ImportDialog({ claimSlotId, onClose }: { claimSlotId: string; onClose: () => void }) {
  const t = useTranslations('Quoting.import');
  const errorText = useQuotingErrorText();
  const [done, setDone] = useState<QuotingImportResultDto | null>(null);
  // dupa import lista nu se mai cere (ar consuma un calcul din contorul membrului)
  const preview = useImportPreview(claimSlotId, !done);
  const importer = useImportPieces(claimSlotId);
  const undo = useUndoImport(done?.projectId ?? null, claimSlotId);
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const [changedNotice, setChangedNotice] = useState(false);

  // selectia pornita o data pe lista citita (si din nou dupa o lista recitita din cauza unei schimbari in cerere)
  const data = preview.data;
  useEffect(() => {
    if (data && selected === null) setSelected(new Set(data.pieces.filter((p) => PRESELECTED.has(p.status) && !p.problem).map((p) => p.key)));
  }, [data, selected]);

  // doar piesele care se mai pot bifa (o lista recitita poate schimba starea unei piese bifate)
  const chosen = useMemo(() => (data && selected ? data.pieces.filter((p) => selected.has(p.key) && SELECTABLE.has(p.status) && !p.problem) : []), [data, selected]);
  const total = chosen.reduce((s, p) => s + (p.sale ?? 0), 0);
  const unpriced = chosen.some((p) => p.sale === null || p.cabinets.some((c) => c.sale === null));

  const submit = async (d: ImportPreviewDto) => {
    setChangedNotice(false);
    try {
      const r = await importer.mutateAsync({ keys: chosen.map((p) => p.key), fingerprints: Object.fromEntries(d.pieces.map((p) => [p.key, p.fingerprint])) });
      setDone(r);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'QUOTING_IMPORT_SOURCE_CHANGED') {
        // clientul a schimbat cererea intre timp: lista se reciteste, selectia se reface pe ea
        setChangedNotice(true);
        const r = await preview.refetch();
        if (r.data) setSelected(new Set(r.data.pieces.filter((p) => PRESELECTED.has(p.status) && !p.problem).map((p) => p.key)));
        return;
      }
      toast.error(errorText(e));
    }
  };

  const onUndo = async () => {
    if (!done?.batchId) return;
    try {
      await undo.mutateAsync(done.batchId);
      toast.success(t('undone'));
      onClose();
    } catch (e) {
      toast.error(errorText(e));
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[90vh] max-w-2xl flex-col" data-testid="import-dialog">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{done ? t('doneDescription') : t('description')}</DialogDescription>
        </DialogHeader>

        {done ? (
          <div className="flex flex-col gap-3">
            <ImportDone result={done} />
            <KeptRooms rooms={done.roomChanged} />
          </div>
        ) : preview.isPending || (data && selected === null) ? (
          <SkeletonList rows={3} />
        ) : preview.isError ? (
          <Alert tone="crimson" title={t('loadError')}>
            {errorText(preview.error)}
          </Alert>
        ) : data && data.pieces.length === 0 ? (
          <p className="text-sm text-muted-foreground" data-testid="import-empty">
            {t('empty')}
          </p>
        ) : data && selected ? (
          <div className="-mx-1 flex min-h-0 flex-col gap-3 overflow-y-auto px-1">
            {changedNotice && (
              <Alert tone="amber" title={t('changedTitle')} data-testid="import-changed">
                {t('changedBody')}
              </Alert>
            )}
            <KeptRooms rooms={data.roomChanged} />
            <ul className="flex flex-col gap-2" aria-label={t('listLabel')}>
              {data.pieces.map((p) => (
                <PieceRow
                  key={p.key}
                  piece={p}
                  checked={selected.has(p.key)}
                  onToggle={() =>
                    setSelected((s) => {
                      const next = new Set(s ?? []);
                      if (next.has(p.key)) next.delete(p.key);
                      else next.add(p.key);
                      return next;
                    })
                  }
                />
              ))}
            </ul>
          </div>
        ) : null}

        <DialogFooter className="flex-wrap items-center">
          {done ? (
            <>
              {done.batchId && (
                <Button type="button" variant="ghost" onClick={onUndo} disabled={undo.isPending} data-testid="import-undo">
                  <Undo2 className="h-4 w-4" aria-hidden />
                  {t('undo')}
                </Button>
              )}
              <Button asChild variant="walnut">
                <Link href={`/quoting/${done.projectId}`} data-testid="import-open-project">
                  {t('openProject')}
                </Link>
              </Button>
            </>
          ) : (
            <>
              {data && selected && chosen.length > 0 && (
                <p className="mr-auto text-sm" data-testid="import-total">
                  <SaleTotal total={total} unpriced={unpriced} />
                </p>
              )}
              <Button type="button" variant="outline" onClick={onClose}>
                {t('cancel')}
              </Button>
              <Button type="button" variant="walnut" disabled={!data || chosen.length === 0 || importer.isPending} onClick={() => data && void submit(data)} data-testid="import-submit">
                {t('add', { count: chosen.length })}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SaleTotal({ total, unpriced }: { total: number; unpriced: boolean }) {
  const t = useTranslations('Quoting.import');
  const money = useMoney();
  return (
    <>
      {t('total')} <strong className="tabular-nums">{money(total)}</strong>
      {unpriced && <span className="text-muted-foreground"> {t('totalUnpriced')}</span>}
    </>
  );
}

function PieceRow({ piece: p, checked, onToggle }: { piece: ImportPreviewPieceDto; checked: boolean; onToggle: () => void }) {
  const t = useTranslations('Quoting.import');
  const tKind = useTranslations('Requests.roomType');
  const tType = useTranslations('Quoting.cabinetTypes');
  const money = useMoney();
  const selectable = SELECTABLE.has(p.status) && !p.problem;
  const kindLabel = tKind.has(`PIECE_${p.kind}`) ? tKind(`PIECE_${p.kind}`) : tKind.has(p.kind) ? tKind(p.kind) : p.kind;
  const flags = [...new Set(p.cabinets.flatMap((c) => c.semne))];
  const id = `import-${p.key}`;
  return (
    <li className={cn('rounded-lg border border-border bg-surface p-3', !selectable && 'opacity-80')} data-testid="import-piece" data-status={p.status}>
      <div className="flex items-start gap-3">
        <input id={id} type="checkbox" className="mt-1 h-5 w-5 shrink-0 accent-walnut" checked={checked && selectable} disabled={!selectable} onChange={onToggle} />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <label htmlFor={id} className="font-medium">
              {kindLabel}
            </label>
            <span className="text-sm text-muted-foreground">{p.sceneName ?? t('looseRoom')}</span>
            <StatusBadge piece={p} />
            {/* OR-8a (D-OR-33): bucataria propusa din raspunsuri, fara plan desenat */}
            {p.origin === 'kitchenAnswers' && (
              <Badge tone="amber" title={t('flagHints.proposal')} data-testid="import-proposal">
                {t('originProposal')}
              </Badge>
            )}
            <span className="ml-auto text-sm tabular-nums">{p.sale === null ? '—' : money(p.sale)}</span>
          </div>
          <ul className="flex flex-col gap-0.5 text-sm text-muted-foreground">
            {p.cabinets.map((c) => (
              <li key={c.parte}>
                {c.cantitate > 1 ? `${c.cantitate} × ` : ''}
                {tType.has(c.tip) ? tType(c.tip) : c.tip} · {c.latime} × {c.inaltime} × {c.adancime} mm
                {c.zonesSummary && <> · {t('zonesSummary', { columns: c.zonesSummary.columns, drawers: c.zonesSummary.drawers, doors: c.zonesSummary.doors })}</>}
                {c.sale === null && !p.problem && <> · {t('toComplete')}</>}
              </li>
            ))}
          </ul>
          {flags.length > 0 && (
            <div className="flex flex-wrap gap-1.5" data-testid="import-flags">
              {flags.map((f) => (
                <Badge key={f} tone={isChoose(f) ? 'amber' : 'info'} title={t(`flagHints.${f}`)}>
                  {isChoose(f) ? t('choose') : t('check')}: {t(`flags.${f}`)}
                </Badge>
              ))}
            </div>
          )}
          {p.problem && <p className="text-sm text-crimson">{t(`problems.${p.problem}`)}</p>}
        </div>
      </div>
    </li>
  );
}

function StatusBadge({ piece: p }: { piece: ImportPreviewPieceDto }) {
  const t = useTranslations('Quoting.import.status');
  if (p.problem) return <Badge tone="crimson">{t('BLOCKED')}</Badge>;
  const tone = p.status === 'NEW' ? 'walnut' : p.status === 'ADDED' ? 'sage' : p.status === 'CHANGED' ? 'amber' : 'muted';
  return <Badge tone={tone}>{t(p.status)}</Badge>;
}

/** clientul a schimbat camera in cerere, dar firma a aranjat-o altfel in proiect: importul nu o atinge, doar o spune */
function KeptRooms({ rooms }: { rooms: string[] | undefined }) {
  const t = useTranslations('Quoting.import');
  if (!rooms?.length) return null;
  return (
    <Alert tone="amber" className="py-2" data-testid="import-room-changed">
      {rooms.map((room, i) => (
        <p key={`${i}-${room}`}>{t('roomChanged', { room })}</p>
      ))}
    </Alert>
  );
}

function ImportDone({ result }: { result: QuotingImportResultDto }) {
  const t = useTranslations('Quoting.import');
  return (
    <Alert tone="sage" title={t('doneTitle')} data-testid="import-done">
      {result.batchId ? t('doneBody', { added: result.added, updated: result.updated, cabinets: result.cabinets }) : t('doneNothing')}
    </Alert>
  );
}
