'use client';
import { LayoutTemplate } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import type { QuotingDraft } from '@marketplace/shared';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useQuotingTemplates } from '@/hooks/use-quoting';
import { useCreateTemplate } from '@/hooks/use-quoting-settings';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { parseSeries, seriesFits, templateFits, templateFromRoom, TEMPLATE_NAME_MAX, type SeriesError, type TemplateError } from '@/lib/quoting/series-templates';
import type { QuotingTemplateDto } from '@/lib/quoting/types';
import { useQuotingErrorText } from './error-text';

// optiunile camerei pe care le citeste motorul (aceleasi ca in series-templates.ts)
const TEMPLATE_ROOM_OPTIONS = ['cornisa', 'bandouLed', 'blatPlacaIntreaga'] as const;

// OR-4 etapa 2a — adaugarea rapida din aplicatia veche (docs/20 OR-4, livrabilul 3): seria de latimi („600 600 800”,
// „3x600”) pentru tipul ales si sablonul de camera al firmei. Ambele fac o singura editare a ciornei.

type QuickError = SeriesError | TemplateError;
function useQuickErrorText() {
  const t = useTranslations('Quoting.quickAdd');
  return (e: QuickError): string => {
    switch (e.code) {
      case 'EMPTY':
        return t('errors.EMPTY');
      case 'NOT_A_WIDTH':
        return t('errors.NOT_A_WIDTH', { token: e.token });
      case 'WIDTH_OUT_OF_RANGE':
        return t('errors.WIDTH_OUT_OF_RANGE', { width: e.width, min: e.min, max: e.max });
      case 'COUNT_OUT_OF_RANGE':
        return t('errors.COUNT_OUT_OF_RANGE', { count: e.count, max: e.max });
      case 'TOO_MANY':
        return t('errors.TOO_MANY', { count: e.count, max: e.max });
      case 'DRAFT_FULL':
        return t('errors.DRAFT_FULL', { left: e.left, max: e.max });
      case 'ROOMS_FULL':
        return t('errors.ROOMS_FULL', { max: e.max });
      case 'TEMPLATE_EMPTY':
        return t('errors.TEMPLATE_EMPTY');
    }
  };
}

// Enter adauga seria; Esc goleste campul (si erorile). Cu o eroare nu se adauga nimic: seria se corecteaza
export function SeriesInput({
  draft,
  tip,
  roomId,
  disabled,
  onAdd,
}: {
  draft: QuotingDraft;
  // tipul corpurilor si camera corpului deschis (runda 2 2a): fara camera a tipului si fara loc de una noua, seria se refuza
  tip?: string;
  roomId?: string;
  disabled: boolean;
  onAdd: (widths: number[]) => void;
}) {
  const t = useTranslations('Quoting.quickAdd');
  const errorText = useQuickErrorText();
  const [text, setText] = useState('');
  const [errors, setErrors] = useState<QuickError[]>([]);
  const [added, setAdded] = useState<number | null>(null);
  const submit = () => {
    const { widths, errors: parsed } = parseSeries(text);
    const full = parsed.length ? null : seriesFits(draft, widths.length, tip, roomId);
    const all: QuickError[] = full ? [full] : parsed;
    setErrors(all);
    if (all.length) return;
    onAdd(widths);
    setAdded(widths.length);
    setText('');
  };
  return (
    <div className="relative flex min-w-0 flex-col">
      <input
        type="text"
        inputMode="text"
        className="h-8 w-40 rounded-md border border-border bg-background px-2 font-mono text-ui placeholder:font-sans placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut/40 disabled:opacity-50"
        placeholder={t('seriesPlaceholder')}
        aria-label={t('seriesLabel')}
        title={t('seriesHint')}
        aria-invalid={errors.length > 0 || undefined}
        aria-describedby={errors.length ? 'quoting-series-errors' : undefined}
        value={text}
        disabled={disabled}
        maxLength={300}
        onChange={(e) => {
          setText(e.target.value);
          if (errors.length) setErrors([]);
          setAdded(null);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          } else if (e.key === 'Escape' && (text || errors.length)) {
            // golirea campului; scurtatura globala Esc (iesirea din prezentare, inchiderea panoului) nu mai ruleaza
            e.preventDefault();
            e.stopPropagation();
            setText('');
            setErrors([]);
          }
        }}
        data-testid="series-input"
      />
      {errors.length > 0 && (
        <ul id="quoting-series-errors" role="alert" className="absolute left-0 top-full z-20 mt-1 w-72 rounded-md border border-crimson/40 bg-surface p-2 text-meta text-crimson shadow-md" data-testid="series-errors">
          {errors.map((e, i) => (
            <li key={i}>{errorText(e)}</li>
          ))}
        </ul>
      )}
      <span className="sr-only" role="status">
        {added != null ? t('seriesAdded', { n: added }) : ''}
      </span>
    </div>
  );
}

// meniul sabloanelor: se incarca la deschidere; fiecare sablon se adauga ca o camera noua, cu materialele proiectului
export function TemplatesMenu({ draft, disabled, onApply, canSave = false }: { draft: QuotingDraft; disabled: boolean; onApply: (template: QuotingTemplateDto) => void; canSave?: boolean }) {
  const t = useTranslations('Quoting.quickAdd');
  const tq = useTranslations('Quoting');
  const errorText = useQuickErrorText();
  const apiError = useQuotingErrorText();
  const [open, setOpen] = useState(false);
  const templates = useQuotingTemplates(open && !disabled);
  const roomName = (tip: string) => (tq.has(`rooms.${tip}`) ? tq(`rooms.${tip}`) : tip);
  const list = templates.data ?? [];
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" size="sm" variant="outline" disabled={disabled} data-testid="templates-open">
          <LayoutTemplate className="h-4 w-4" aria-hidden />
          {t('templates')}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="max-h-[60vh] w-80 overflow-y-auto p-2 text-meta" data-testid="templates-menu">
        <div className="px-1 pb-1.5 text-ui font-medium">{t('templatesTitle')}</div>
        <p className="px-1 pb-2 text-muted-foreground">{t('templatesHint')}</p>
        {templates.isPending ? (
          <p className="px-1 py-2 text-muted-foreground">{t('templatesLoading')}</p>
        ) : templates.isError ? (
          <p role="alert" className="px-1 py-2 text-crimson" data-testid="templates-error">
            {t('templatesFailed', { reason: apiError(templates.error) })}
          </p>
        ) : list.length === 0 ? (
          <p className="px-1 py-2 text-muted-foreground" data-testid="templates-empty">
            {t('templatesEmpty')}
          </p>
        ) : (
          <ul className="flex flex-col gap-1">
            {list.map((tpl) => {
              const n = Array.isArray(tpl.cabinets) ? tpl.cabinets.length : 0;
              const blocked = templateFits(draft, tpl);
              // runda 1 2a: optiunile camerei (cornisa, banda LED) intra in pret: se vad inainte de adaugare
              const opts = tpl.roomOptions && typeof tpl.roomOptions === 'object' ? (tpl.roomOptions as Record<string, unknown>) : {};
              const roomOpts = TEMPLATE_ROOM_OPTIONS.filter((k) => opts[k] === true).map((k) => t(`roomOption.${k}`));
              return (
                <li key={tpl.id} className="flex items-center gap-2 rounded-md px-1 py-1 hover:bg-muted/60" data-testid="template-row">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-ui">{tpl.name}</div>
                    <div className="text-muted-foreground">
                      {roomName(tpl.roomType)} · {t('templateCabinets', { n })}
                      {roomOpts.length > 0 && <span data-testid="template-room-options"> · {t('templateRoomOptions', { options: roomOpts.join(', ') })}</span>}
                    </div>
                    {blocked && <div className="text-crimson">{errorText(blocked)}</div>}
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="walnut"
                    className="h-7 shrink-0 px-2"
                    disabled={!!blocked}
                    aria-label={t('templateApplyAria', { name: tpl.name })}
                    onClick={() => {
                      onApply(tpl);
                      setOpen(false);
                    }}
                    data-testid="template-apply"
                  >
                    {t('templateApply')}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
        {/* OR-4 2c: camera din proiect devine sablon (doar cine administreaza catalogul, cu unealta activa) */}
        {canSave && !disabled && <SaveRoomAsTemplate draft={draft} />}
      </PopoverContent>
    </Popover>
  );
}

// OR-4 2c — „Salveaza camera ca sablon”: corpurile camerei, curatate ca la aplicare (templateFromRoom); fara materiale
function SaveRoomAsTemplate({ draft }: { draft: QuotingDraft }) {
  const t = useTranslations('Quoting.quickAdd');
  const tq = useTranslations('Quoting');
  const apiError = useQuotingErrorText();
  const create = useCreateTemplate();
  const rooms = draft.camere.filter((r) => draft.corpuri.some((c) => c.cameraId === r.id));
  const [roomId, setRoomId] = useState(rooms[0]?.id ?? '');
  const [name, setName] = useState('');
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  if (rooms.length === 0) return null;
  const roomLabel = (r: QuotingDraft['camere'][number]) => r.nume || (tq.has(`rooms.${r.tip}`) ? tq(`rooms.${r.tip}`) : r.tip);
  const current = rooms.some((r) => r.id === roomId) ? roomId : rooms[0]!.id;
  const save = () => {
    const res = templateFromRoom(draft, current, name);
    if ('error' in res) {
      setStatus({ ok: false, text: t(`saveTemplateError.${res.error.code}`) });
      return;
    }
    create.mutate(res.template, { onSuccess: () => { setName(''); setStatus({ ok: true, text: t('saveTemplateDone', { name: res.template.name }) }); }, onError: (e) => setStatus({ ok: false, text: apiError(e) }) });
  };
  return (
    <div className="mt-2 space-y-1.5 border-t border-border px-1 pt-2" data-testid="template-save-room">
      <div className="text-ui font-medium">{t('saveTemplateTitle')}</div>
      <Select value={current} onChange={(e) => setRoomId(e.target.value)} aria-label={t('saveTemplateRoom')} className="h-8 py-1 text-ui" data-testid="template-save-room-select">
        {rooms.map((r) => (
          <option key={r.id} value={r.id}>
            {roomLabel(r)}
          </option>
        ))}
      </Select>
      <Input value={name} maxLength={TEMPLATE_NAME_MAX} onChange={(e) => setName(e.target.value)} placeholder={t('saveTemplateName')} aria-label={t('saveTemplateName')} className="h-8" data-testid="template-save-name" />
      <Button type="button" size="sm" variant="outline" className="w-full" disabled={create.isPending} onClick={save} data-testid="template-save-room-go">
        {t('saveTemplate')}
      </Button>
      {status && <p role={status.ok ? 'status' : 'alert'} className={status.ok ? 'text-sage-ink' : 'text-crimson'}>{status.text}</p>}
    </div>
  );
}
