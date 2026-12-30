'use client';
import { Ruler } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import type { PerMeterComposed } from '@marketplace/pricing';
import type { QuotingDraft } from '@marketplace/shared';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { EstimateWaitError, calculateEstimateOnServer } from '@/hooks/use-quoting';
import { isAccessRefusal } from '@/lib/quoting/draft-saver';
import {
  ESTIMATE_ROOM_TYPES,
  EstimateReadOnlyError,
  PER_METER_MAX_METRES,
  PER_METER_MIN_METRES,
  composeEstimate,
  estimateDraft,
  estimateFromServer,
  estimateLocal,
  parseMetres,
  type PerMeterView,
} from '@/lib/quoting/per-meter-estimate';
import type { LocalEngine } from '@/lib/quoting/price-local';
import { templateFits } from '@/lib/quoting/series-templates';
import type { OwnRules } from '@/lib/quoting/workspace-model';
import { plainWarning } from '@/lib/quoting/warnings';
import { useQuotingErrorText } from './error-text';
import { useQuotingFormat } from './format';

// OR-4 etapa 2a — estimarea pe metru liniar (aplicatia veche: „Estimare pe metru”, oferta la telefon). Cine vede costurile
// calculeaza in browser (si vede costul si raportul materialelor); ceilalti primesc de la server doar pretul de vanzare si
// orele. „Adaugă în proiect” pune corpurile estimarii intr-o camera noua. Enter calculeaza, Ctrl+Enter adauga, Esc inchide.
// Runda 1: in doar citire nu se calculeaza (nici cand abonamentul expira cu dialogul deschis: rezultatul se sterge, serverul
// refuza ruta de scriere); orice inchidere opreste calculul pe server inca neplecat.
export function PerMeterButton({
  draft,
  readOnly,
  engine,
  projectId,
  userId,
  onInsert,
  stalePriceDays,
  canEditCatalog = false,
  own,
}: {
  draft: QuotingDraft;
  readOnly: boolean;
  // datele motorului din pagina (doar cine vede costurile, acces complet); null → serverul
  engine: LocalEngine | null;
  projectId: string;
  userId: string;
  onInsert: (c: PerMeterComposed) => void;
  // pragul preturilor vechi (catalogul firmei) si cine il poate actualiza: textul avertizarii, ca la proiect
  stalePriceDays?: number;
  canEditCatalog?: boolean;
  // regulile de constructie ale firmei: corpurile estimarii pornesc de la cotele ei
  own?: OwnRules;
}) {
  const t = useTranslations('Quoting.perMeter');
  const tq = useTranslations('Quoting');
  const tw = useTranslations('Quoting.warnings');
  const errText = useQuotingErrorText();
  const f = useQuotingFormat();
  const locale = useLocale();
  const dec = new Intl.NumberFormat(locale === 'en' ? 'en-GB' : 'ro-RO', { maximumFractionDigits: 2 });
  const [open, setOpen] = useState(false);
  const firstRoom = draft.camere.find((r) => (ESTIMATE_ROOM_TYPES as readonly string[]).includes(r.tip))?.tip;
  const [roomType, setRoomType] = useState<string>(firstRoom ?? 'bucatarie');
  const [metresText, setMetresText] = useState('3');
  const [result, setResult] = useState<{ composed: PerMeterComposed; view: PerMeterView } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // un raspuns venit dupa ce omul a schimbat intrarea nu se mai arata (alt calcul); calculul pe server inca neplecat (in
  // asteptarea bugetului) sau in zbor se opreste
  const run = useRef(0);
  const abort = useRef<AbortController | null>(null);
  // o singura adaugare pe rezultat: al doilea clic / Ctrl+Enter inainte de redesenare (fereastra se inchide animat) nu mai adauga;
  // se repune doar la un calcul nou (inchiderea dupa adaugare nu-l repune)
  const inserted = useRef(false);

  const changed = () => {
    abort.current?.abort();
    abort.current = null;
    run.current += 1;
    setResult(null);
    setError(null);
    setBusy(false);
  };
  // orice inchidere (Esc, fundalul, „Închide”, dupa „Adaugă”) trece pe aici: calculul neplecat se opreste, rezultatul se sterge
  const close = () => {
    changed();
    setOpen(false);
  };
  // abonamentul expira cu dialogul deschis: rezultatul vechi nu mai sta (proiectul nu se mai poate schimba). Runda 2 2a
  // (per-meter-readonly-flip-keeps-old-error): la fiecare trecere, in ambele sensuri, si eroarea veche pleaca — altfel
  // „asteapta N s” acoperea explicatia doar-citire, iar dupa reactivare ramanea mesajul doar-citire
  useEffect(() => {
    abort.current?.abort();
    abort.current = null;
    run.current += 1;
    setResult(null);
    setBusy(false);
    setError(null);
  }, [readOnly]);
  // pagina inchisa / spatiul de lucru parasit cu dialogul deschis: nimic nu mai pleaca
  useEffect(() => {
    const ctl = abort;
    const r = run;
    return () => {
      ctl.current?.abort();
      r.current += 1;
    };
  }, []);

  const calculate = async () => {
    if (busy) return;
    if (readOnly) {
      setResult(null);
      setError(t('readOnly'));
      return;
    }
    const metres = parseMetres(metresText);
    const composed = composeEstimate(roomType, metres ?? Number.NaN, own);
    if (!composed.ok) {
      setResult(null);
      setError(t(`errors.${composed.error}`, { min: dec.format(PER_METER_MIN_METRES), max: dec.format(PER_METER_MAX_METRES) }));
      return;
    }
    const id = ++run.current;
    inserted.current = false;
    setError(null);
    try {
      if (engine) {
        const view = estimateLocal(roomType, composed.requestedMetres, engine, draft.materiale);
        if ('ok' in view) throw new Error(view.error);
        setResult({ composed, view });
        return;
      }
      setBusy(true);
      const ctl = new AbortController();
      abort.current = ctl;
      const res = await calculateEstimateOnServer(projectId, userId, estimateDraft(composed, draft.materiale), { signal: ctl.signal });
      if (id !== run.current) return;
      setResult({ composed, view: estimateFromServer(composed, res) });
    } catch (e) {
      if (id !== run.current || (e instanceof DOMException && e.name === 'AbortError')) return;
      setResult(null);
      if (e instanceof EstimateReadOnlyError || isAccessRefusal(e)) setError(t('readOnly'));
      else setError(e instanceof EstimateWaitError ? t('errors.WAIT', { s: Math.max(1, Math.ceil((e.until - Date.now()) / 1000)) }) : errText(e));
    } finally {
      if (id === run.current) setBusy(false);
    }
  };

  const blocked = result ? templateFits(draft, { cabinets: result.composed.cabinets }) : null;
  const insert = () => {
    if (!result || blocked || readOnly || inserted.current) return;
    inserted.current = true;
    onInsert(result.composed);
    close();
  };
  const v = result?.view;
  const row = (label: string, value: string, testId: string, strong = false) => (
    <div className="flex items-baseline justify-between gap-3 py-0.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={strong ? 'font-mono font-semibold tabular-nums' : 'font-mono tabular-nums'} data-testid={testId}>
        {value}
      </dd>
    </div>
  );

  return (
    <>
      <Button type="button" size="sm" variant="outline" disabled={readOnly} onClick={() => setOpen(true)} title={t('buttonHint')} data-testid="per-meter-open">
        <Ruler className="h-4 w-4" aria-hidden />
        {t('button')}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(o) => {
          if (o) setOpen(true);
          else close();
        }}
      >
        <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto p-5" data-testid="per-meter-dialog">
          <DialogHeader className="mb-2">
            <DialogTitle>{t('title')}</DialogTitle>
            <DialogDescription>{t('description')}</DialogDescription>
          </DialogHeader>
          <div
            className="flex items-end gap-2"
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
              e.preventDefault();
              if (e.ctrlKey || e.metaKey) insert();
              else void calculate();
            }}
          >
            <label className="flex flex-1 flex-col gap-1 text-meta">
              <span className="text-muted-foreground">{t('roomType')}</span>
              <select
                className="h-9 rounded-md border border-border bg-background px-2 text-ui focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut/40"
                value={roomType}
                onChange={(e) => {
                  setRoomType(e.target.value);
                  changed();
                }}
                data-testid="per-meter-room"
              >
                {ESTIMATE_ROOM_TYPES.map((r) => (
                  <option key={r} value={r}>
                    {tq.has(`rooms.${r}`) ? tq(`rooms.${r}`) : r}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex w-28 flex-col gap-1 text-meta">
              <span className="text-muted-foreground">{t('metres')}</span>
              <input
                type="text"
                inputMode="decimal"
                className="h-9 rounded-md border border-border bg-background px-2 font-mono text-ui focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut/40"
                value={metresText}
                maxLength={8}
                aria-invalid={!!error || undefined}
                onChange={(e) => {
                  setMetresText(e.target.value);
                  changed();
                }}
                data-testid="per-meter-metres"
              />
            </label>
            <Button type="button" size="sm" variant={result ? 'outline' : 'walnut'} className="h-9" onClick={() => void calculate()} disabled={busy || readOnly} data-testid="per-meter-calculate">
              {busy ? t('calculating') : t('calculate')}
            </Button>
          </div>

          {readOnly && !error && (
            <p role="status" className="mt-2 text-meta text-muted-foreground" data-testid="per-meter-read-only">
              {t('readOnly')}
            </p>
          )}
          {error && (
            <p role="alert" className="mt-2 text-meta text-crimson" data-testid="per-meter-error">
              {error}
            </p>
          )}

          {v && result && (
            <div className="mt-3 text-meta" data-testid="per-meter-result">
              <p className="mb-1 text-muted-foreground" data-testid="per-meter-built">
                {t('built', { built: dec.format(v.builtMetres), requested: dec.format(v.requestedMetres), n: v.cabinets })}
              </p>
              {v.coverageDiffers && (
                <p className="mb-1 text-brass-ink" data-testid="per-meter-coverage">
                  {t('coverage', { built: dec.format(v.builtMetres), requested: dec.format(v.requestedMetres) })}
                </p>
              )}
              <dl className="divide-y divide-border/60">
                {row(t('products'), f.money(v.sale.products), 'per-meter-products')}
                {row(t('vat'), f.money(v.sale.vat), 'per-meter-vat')}
                {row(t('final'), f.money(v.sale.final), 'per-meter-final', true)}
                {row(t('perMetreNet'), f.money(v.sale.perMetreNet), 'per-meter-net-m')}
                {row(t('perMetreFinal'), f.money(v.sale.perMetreFinal), 'per-meter-final-m', true)}
                {v.hours != null && row(t('hours'), f.hours(v.hours), 'per-meter-hours')}
                {v.costs && row(t('cost'), f.money(v.costs.cost), 'per-meter-cost')}
                {v.costs && row(t('materialsRatio'), t('ratio', { value: dec.format(v.costs.materialsRatio), target: dec.format(v.costs.targetRatio) }), 'per-meter-ratio')}
              </dl>
              {(v.warnings.length > 0 || (v.costs?.warnings.length ?? 0) > 0) && (
                <ul className="mt-2 max-h-28 list-disc overflow-y-auto pl-4 text-brass-ink" data-testid="per-meter-warnings">
                  {[...v.warnings, ...(v.costs?.warnings ?? [])].map(plainWarning).map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              )}
              {v.stalePrices.length > 0 && (
                <p className="mt-2 text-brass-ink" data-testid="per-meter-stale">
                  {tw(canEditCatalog ? 'stale' : 'staleAskOwner', {
                    n: v.stalePrices.length,
                    days: stalePriceDays ?? Math.min(...v.stalePrices.map((x) => x.days)),
                    names: v.stalePrices.slice(0, 3).map((x) => x.name).join(', ') + (v.stalePrices.length > 3 ? '…' : ''),
                  })}
                </p>
              )}
              {blocked && (
                <p className="mt-2 text-crimson" data-testid="per-meter-blocked">
                  {t(`blocked.${blocked.code}`, 'max' in blocked ? { max: blocked.max } : {})}
                </p>
              )}
            </div>
          )}

          <DialogFooter className="mt-4">
            <Button type="button" size="sm" variant="ghost" onClick={close} data-testid="per-meter-close">
              {t('close')}
            </Button>
            <Button type="button" size="sm" variant="walnut" disabled={!result || !!blocked || readOnly} onClick={insert} title={t('insertHint')} data-testid="per-meter-insert">
              {t('insert')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
