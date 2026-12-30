'use client';

import { constructionOfSections } from '@marketplace/pricing';
import { cutAtCharBoundary } from '@marketplace/shared';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { QueryState } from '@/components/ui/query-state';
import { Select } from '@/components/ui/select';
import { SkeletonList } from '@/components/ui/skeleton';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { useQuotingTemplates } from '@/hooks/use-quoting';
import { useArchiveTemplate, useCreateTemplate, useQuotingRules, useUpdateTemplate } from '@/hooks/use-quoting-settings';
import {
  parseSeries,
  seriesCabinet,
  TEMPLATE_CABINETS_MAX,
  TEMPLATE_NAME_MAX,
  TEMPLATE_ROOM_BOOL_OPTIONS,
  templateCabinetForSave,
  templateRoomOptions,
} from '@/lib/quoting/series-templates';
import type { QuotingTemplateDto, QuotingTemplateInputDto } from '@/lib/quoting/types';
import { CABINET_TYPE_DEFS, ROOM_TYPE_DEFS, newCabinet } from '@/lib/quoting/workspace-model';
import { cn } from '@/lib/utils';
import { useQuotingErrorText } from './error-text';
import { loadErrorFallback } from './notices';
import { parseNumberText, useInvalidFields, useReportInvalid } from './settings-fields';
import type { SettingsContext } from './settings-shell';
import { useCabinetTypeName } from './type-names';

// OR-4 2c — pagina sabloanelor de camera (docs/20 OR-4, livrabilul 5): lista, creare, editare, stergere (arhivare). Un
// sablon = tipul camerei, comutatoarele ei (cornisa, banda LED, blatul din placa intreaga) si corpurile. Corpurile se
// curata la salvare la fel ca la aplicare (templateCabinetForSave = cabinetFromTemplate), iar serverul le curata din nou
// (quoting-templates.clean). Fara materiale: le ia proiectul in care se aplica sablonul.
type Editing = { id: string | null; name: string; roomType: string; roomOptions: Record<string, unknown>; cabinets: Record<string, unknown>[] };

export function editingFrom(tpl: QuotingTemplateDto): Editing {
  const raws = (Array.isArray(tpl.cabinets) ? tpl.cabinets : []).filter((c): c is Record<string, unknown> => !!c && typeof c === 'object' && !Array.isArray(c));
  const cabinets = raws.map((c) => templateCabinetForSave(c));
  const opts = tpl.roomOptions && typeof tpl.roomOptions === 'object' && !Array.isArray(tpl.roomOptions) ? (tpl.roomOptions as Record<string, unknown>) : {};
  return { id: tpl.id, name: tpl.name, roomType: tpl.roomType, roomOptions: { ...opts }, cabinets };
}

// ce se trimite: corpurile curatate (id-ul lor ramane), listele cornisei / LED-ului taiate la corpurile ramase
export function inputFrom(e: Editing): QuotingTemplateInputDto {
  const cabinets = e.cabinets.map((c) => templateCabinetForSave(c));
  return {
    name: cutAtCharBoundary(e.name.trim(), TEMPLATE_NAME_MAX),
    roomType: e.roomType,
    roomOptions: templateRoomOptions(e.roomOptions, cabinets.map((c) => c.id as string)),
    cabinets,
  };
}

export function TemplatesSettings({ canEdit }: SettingsContext) {
  const t = useTranslations('Quoting.templatesPage');
  const templates = useQuotingTemplates(true);
  const archive = useArchiveTemplate();
  const errText = useQuotingErrorText();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [toDelete, setToDelete] = useState<QuotingTemplateDto | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const list = templates.data ?? [];
  return (
    <div className="space-y-4" data-testid="templates-page">
      {canEdit && !editing && (
        <div className="flex justify-end">
          <Button type="button" size="sm" variant="walnut" onClick={() => setEditing({ id: null, name: '', roomType: 'bucatarie', roomOptions: {}, cabinets: [] })} data-testid="template-new">
            <Plus /> {t('new')}
          </Button>
        </div>
      )}
      {message && (
        <Alert tone="crimson" className="py-2">
          {message}
        </Alert>
      )}
      {editing && <TemplateEditor key={editing.id ?? 'new'} initial={editing} onClose={() => setEditing(null)} />}
      <QueryState
        pending={templates.isPending}
        error={templates.data ? null : templates.error}
        onRetry={() => void templates.refetch()}
        errorFallback={loadErrorFallback(templates.error, () => void templates.refetch())}
        skeleton={<SkeletonList rows={4} />}
      >
        {list.length === 0 ? (
          <p className="py-8 text-center text-ui text-muted-foreground" data-testid="templates-page-empty">
            {t('empty')}
          </p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {list.map((tpl) => (
              <TemplateCard
                key={tpl.id}
                tpl={tpl}
                canEdit={canEdit && !editing}
                onEdit={() => setEditing(editingFrom(tpl))}
                onDelete={() => setToDelete(tpl)}
              />
            ))}
          </div>
        )}
      </QueryState>
      <Dialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('deleteTitle')}</DialogTitle>
            <DialogDescription>{t('deleteText', { name: toDelete?.name ?? '' })}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setToDelete(null)}>
              {t('cancel')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              data-testid="template-delete-confirm"
              onClick={() => {
                if (!toDelete) return;
                const id = toDelete.id;
                setToDelete(null);
                archive.mutate(id, { onError: (e) => setMessage(errText(e)), onSuccess: () => setMessage(null) });
              }}
            >
              {t('delete')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function useRoomTypeName() {
  const tq = useTranslations('Quoting');
  return (tip: string) => (tq.has(`rooms.${tip}`) ? tq(`rooms.${tip}`) : tip);
}

function TemplateCard({ tpl, canEdit, onEdit, onDelete }: { tpl: QuotingTemplateDto; canEdit: boolean; onEdit: () => void; onDelete: () => void }) {
  const t = useTranslations('Quoting.templatesPage');
  const tq = useTranslations('Quoting.quickAdd');
  const roomName = useRoomTypeName();
  const typeName = useCabinetTypeName();
  const cabinets = (Array.isArray(tpl.cabinets) ? tpl.cabinets : []) as Record<string, unknown>[];
  const opts = tpl.roomOptions && typeof tpl.roomOptions === 'object' ? (tpl.roomOptions as Record<string, unknown>) : {};
  const types = [...new Set(cabinets.map((c) => typeName(typeof c.tip === 'string' ? c.tip : 'custom')))];
  return (
    <article className="rounded-xl border border-border bg-surface p-3" data-testid={`template-card-${tpl.id}`}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold">{tpl.name}</h2>
          <p className="text-meta text-muted-foreground">
            {roomName(tpl.roomType)} · {tq('templateCabinets', { n: cabinets.length })}
          </p>
        </div>
        {canEdit && (
          <div className="flex gap-1">
            <Button type="button" size="icon-sm" variant="ghost" aria-label={t('editAria', { name: tpl.name })} onClick={onEdit} data-testid={`template-edit-${tpl.id}`}>
              <Pencil />
            </Button>
            <Button type="button" size="icon-sm" variant="ghost" aria-label={t('deleteAria', { name: tpl.name })} onClick={onDelete} data-testid={`template-delete-${tpl.id}`}>
              <Trash2 />
            </Button>
          </div>
        )}
      </div>
      <div className="mt-2 flex flex-wrap gap-1">
        {TEMPLATE_ROOM_BOOL_OPTIONS.filter((k) => opts[k] === true).map((k) => (
          <Badge key={k} tone="sage">
            {tq(`roomOption.${k}`)}
          </Badge>
        ))}
        {types.slice(0, 6).map((n) => (
          <Badge key={n} tone="muted">
            {n}
          </Badge>
        ))}
      </div>
    </article>
  );
}

function TemplateEditor({ initial, onClose }: { initial: Editing; onClose: () => void }) {
  const t = useTranslations('Quoting.templatesPage');
  const tq = useTranslations('Quoting.quickAdd');
  const roomName = useRoomTypeName();
  const typeName = useCabinetTypeName();
  const errText = useQuotingErrorText();
  const create = useCreateTemplate();
  const update = useUpdateTemplate();
  // docs/23 §11: corpul adaugat in sablon porneste, ca in proiect, de la cotele firmei
  const rules = useQuotingRules();
  const own = useMemo(() => (rules.data ? constructionOfSections(rules.data.sections) : null), [rules.data]);
  const [e, setE] = useState<Editing>(initial);
  const [addType, setAddType] = useState('buc_baza');
  const [series, setSeries] = useState('');
  const [error, setError] = useState<string | null>(null);
  // o cota invalida (text care nu e numar sau e in afara limitelor) opreste salvarea: altfel ar pleca ultima valoare buna
  const invalid = useInvalidFields();
  const busy = create.isPending || update.isPending;
  const typeOptions = useMemo(
    () =>
      Object.keys(CABINET_TYPE_DEFS)
        .map((k) => ({ value: k, label: typeName(k) }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [typeName],
  );
  const patchCab = (i: number, patch: Record<string, unknown>) => setE((s) => ({ ...s, cabinets: s.cabinets.map((c, j) => (j === i ? { ...c, ...patch } : c)) }));
  const removeCab = (i: number) => setE((s) => ({ ...s, cabinets: s.cabinets.filter((_, j) => j !== i) }));

  const addCabinets = () => {
    setError(null);
    const text = series.trim();
    let widths: number[] = [];
    if (text) {
      const parsed = parseSeries(text);
      if (parsed.errors.length || !parsed.widths.length) {
        setError(t('badSeries'));
        return;
      }
      widths = parsed.widths;
    }
    const fresh = (widths.length ? widths : [null]).map((w) => {
      const c = (w ? seriesCabinet(addType, w, own) : newCabinet(addType, undefined, own)) as unknown as Record<string, unknown>;
      const { cameraId: _cam, ...rest } = c;
      return rest;
    });
    if (e.cabinets.length + fresh.length > TEMPLATE_CABINETS_MAX) {
      setError(t('tooMany', { max: TEMPLATE_CABINETS_MAX }));
      return;
    }
    setE((s) => ({ ...s, cabinets: [...s.cabinets, ...fresh] }));
    setSeries('');
  };

  const save = () => {
    setError(null);
    if (!e.name.trim()) {
      setError(t('nameRequired'));
      return;
    }
    if (e.cabinets.length === 0) {
      setError(t('cabinetsRequired'));
      return;
    }
    if (invalid.count > 0) {
      setError(t('invalidDims'));
      return;
    }
    const input = inputFrom(e);
    const done = { onSuccess: onClose, onError: (err: unknown) => setError(errText(err)) };
    if (e.id) update.mutate({ id: e.id, input }, done);
    else create.mutate(input, done);
  };

  return (
    <invalid.Provider>
      <section className="space-y-3 rounded-xl border border-walnut/40 bg-surface p-4" data-testid="template-editor">
        <h2 className="text-sm font-semibold">{e.id ? t('editTitle') : t('newTitle')}</h2>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-ui">
            {t('name')}
            <Input value={e.name} maxLength={TEMPLATE_NAME_MAX} onChange={(ev) => setE((s) => ({ ...s, name: ev.target.value }))} className="h-8 w-72" data-testid="template-name" />
          </label>
          <label className="flex flex-col gap-1 text-ui">
            {t('roomType')}
            <Select value={e.roomType} onChange={(ev) => setE((s) => ({ ...s, roomType: ev.target.value }))} className="h-8 w-48 py-1 text-ui" data-testid="template-room-type">
              {ROOM_TYPE_DEFS.map((r) => (
                <option key={r.tip} value={r.tip}>
                  {roomName(r.tip)}
                </option>
              ))}
              {!ROOM_TYPE_DEFS.some((r) => r.tip === e.roomType) && <option value={e.roomType}>{e.roomType}</option>}
            </Select>
          </label>
          <div className="flex flex-wrap gap-3 pb-1">
            {TEMPLATE_ROOM_BOOL_OPTIONS.filter((k) => k !== 'blatPlacaIntreaga').map((k) => (
              <label key={k} className="flex items-center gap-2 text-ui">
                <input
                  type="checkbox"
                  className="size-4 accent-walnut"
                  checked={e.roomOptions[k] === true}
                  onChange={(ev) => setE((s) => ({ ...s, roomOptions: { ...s.roomOptions, [k]: ev.target.checked } }))}
                  data-testid={`template-opt-${k}`}
                />
                {tq(`roomOption.${k}`)}
              </label>
            ))}
            <label className="flex items-center gap-2 text-ui">
              {tq('roomOption.blatPlacaIntreaga')}
              <Select
                value={e.roomOptions.blatPlacaIntreaga === true ? 'yes' : e.roomOptions.blatPlacaIntreaga === false ? 'no' : 'rule'}
                onChange={(ev) =>
                  setE((s) => {
                    const roomOptions = { ...s.roomOptions };
                    if (ev.target.value === 'rule') delete roomOptions.blatPlacaIntreaga;
                    else roomOptions.blatPlacaIntreaga = ev.target.value === 'yes';
                    return { ...s, roomOptions };
                  })
                }
                className="h-8 w-40 py-1 text-ui"
                data-testid="template-opt-blatPlacaIntreaga"
              >
                <option value="rule">{t('optRule')}</option>
                <option value="yes">{t('optYes')}</option>
                <option value="no">{t('optNo')}</option>
              </Select>
            </label>
          </div>
        </div>

        {e.cabinets.length > 0 ? (
          <Table data-testid="template-cabinets">
            <THead>
              <TR>
                <TH>{t('type')}</TH>
                <TH>{t('width')}</TH>
                <TH>{t('height')}</TH>
                <TH>{t('depth')}</TH>
                <TH>{t('qty')}</TH>
                <TH />
              </TR>
            </THead>
            <TBody>
              {e.cabinets.map((c, i) => {
                const tip = typeof c.tip === 'string' ? c.tip : 'custom';
                return (
                  <TR key={String(c.id ?? i)} data-testid="template-cabinet-row">
                    <TD>
                      <div>{typeName(tip)}</div>
                      {typeof c.nume === 'string' && c.nume && <div className="text-meta text-muted-foreground">{c.nume}</div>}
                    </TD>
                    {(['latime', 'inaltime', 'adancime'] as const).map((k) => (
                      <TD key={k}>
                        <DimInput label={`${t(k === 'latime' ? 'width' : k === 'inaltime' ? 'height' : 'depth')} ${i + 1}`} value={c[k]} min={1} max={20_000} onCommit={(v) => patchCab(i, { [k]: v })} />
                      </TD>
                    ))}
                    <TD>
                      <DimInput label={`${t('qty')} ${i + 1}`} value={c.cantitate ?? 1} min={1} max={1000} integer onCommit={(v) => patchCab(i, { cantitate: v })} />
                    </TD>
                    <TD>
                      <Button type="button" size="icon-sm" variant="ghost" aria-label={t('removeCabinet', { n: i + 1 })} onClick={() => removeCab(i)}>
                        <Trash2 />
                      </Button>
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        ) : (
          <p className="text-ui text-muted-foreground">{t('noCabinets')}</p>
        )}

        <div className="flex flex-wrap items-end gap-2 rounded-lg bg-muted/40 p-2">
          <label className="flex flex-col gap-1 text-meta">
            {t('addType')}
            <Select value={addType} onChange={(ev) => setAddType(ev.target.value)} className="h-8 w-56 py-1 text-ui" data-testid="template-add-type">
              {typeOptions.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          </label>
          <label className="flex flex-col gap-1 text-meta">
            {t('series')}
            <Input value={series} onChange={(ev) => setSeries(ev.target.value)} placeholder="600 600 800" className="h-8 w-48" data-testid="template-series" />
          </label>
          <Button type="button" size="sm" variant="outline" onClick={addCabinets} disabled={!rules.data} data-testid="template-add">
            <Plus /> {t('add')}
          </Button>
          <span className="text-meta text-muted-foreground">{t('seriesHint')}</span>
        </div>
        {/* un corp nou porneste de la cotele firmei: cat nu le stim nu se adauga, altfel ar primi in tacere alte cote */}
        {!rules.data && rules.error && (
          <Alert tone="amber" className="items-center py-2" action={<Button type="button" size="sm" variant="outline" disabled={rules.isFetching} onClick={() => void rules.refetch()}>{t('rulesRetry')}</Button>} data-testid="template-no-rules">
            {t('rulesFailed')}
          </Alert>
        )}

        {error && (
          <p role="alert" className="text-ui text-crimson" data-testid="template-error">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" size="sm" variant="outline" onClick={onClose} disabled={busy}>
            {t('cancel')}
          </Button>
          <Button type="button" size="sm" variant="walnut" onClick={save} disabled={busy} data-testid="template-save">
            {busy ? t('saving') : t('save')}
          </Button>
        </div>
      </section>
    </invalid.Provider>
  );
}

function DimInput({ label, value, min, max, integer = false, onCommit }: { label: string; value: unknown; min: number; max: number; integer?: boolean; onCommit: (v: number) => void }) {
  const [text, setText] = useState(typeof value === 'number' ? String(value) : '');
  const v = parseNumberText(text);
  const ok = v !== null && v >= min && v <= max && (!integer || Number.isInteger(v));
  useReportInvalid(!ok);
  return (
    <Input
      value={text}
      inputMode="numeric"
      aria-label={label}
      aria-invalid={!ok || undefined}
      onChange={(ev) => {
        setText(ev.target.value);
        const n = parseNumberText(ev.target.value);
        if (n !== null && n >= min && n <= max && (!integer || Number.isInteger(n))) onCommit(integer ? n : Math.round(n));
      }}
      className={cn('h-7 w-20 text-right', !ok && 'border-crimson')}
    />
  );
}
