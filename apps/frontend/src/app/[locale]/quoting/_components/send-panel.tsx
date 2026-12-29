'use client';

import { ArrowLeft, Send } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useMemo, useState } from 'react';
import {
  CURRENCIES,
  MAX_QUOTING_SEND_DESCRIPTION,
  QUOTE_DELIVERY_TERM_UNITS,
  quotingSendSchema,
  type QuoteVatMode,
  type QuotingSendInput,
  type QuotingSendOptionsDto,
} from '@marketplace/shared';
import { Button } from '@/components/ui/button';
import { DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/components/ui/toaster';
import { useSendOptions, useSendVersion } from '@/hooks/use-quoting-send';
import { ApiError } from '@/lib/api';
import { plainContactText } from '@/lib/contact-mask';
import { cn } from '@/lib/utils';
import { useQuotingErrorText } from './error-text';
import { useQuotingFormat } from './format';

// OR-6 — ecranul de trimitere a unei versiuni inghetate catre client (docs/20 §OR-6 livrabilul 5).
//  - Calea (create / revise / reoffer / extra) si motivul cand nu se poate vin de la server (send-options); fara cale,
//    ecranul arata doar motivul. Regulile ofertelor raman la server: ecranul nu ocoleste nimic.
//  - Pretul nu se scrie de mana: vine din versiune, in regimul de TVA si moneda alese (regimurile nepermise au motivul).
//  - Descrierea e propusa din versiune (fara costuri, adaosuri, manopera sau suruburi) si se poate edita (≤ 5000).
//  - Imaginile = desenele 2D ale versiunii (D-OR-9), cel mult maxImages; PDF-ul „Detaliu oferta” se ataseaza mereu.

type Form = {
  vatMode: QuoteVatMode;
  currency: QuotingSendInput['currency'];
  deliveryTermValue: string;
  deliveryTermUnit: QuotingSendInput['deliveryTermUnit'];
  warrantyMonths: string;
  validityDays: string;
  description: string;
  designFee: string;
  designIncludes: string;
  withRoomPrices: boolean;
  imageIds: string[];
};

// numerele de pe ecran: cifre cu cel mult o zecimala separata prin virgula sau punct (doua zecimale). „1.500” (separator de
// mii) e ambiguu → NaN, deci zod il refuza cu mesajul campului, in loc sa trimita 1,5.
export function num(raw: string): number | undefined {
  const v = raw.trim().replace(/\s+/g, '');
  if (v === '') return undefined;
  if (!/^\d+([.,]\d{1,2})?$/.test(v)) return Number.NaN;
  return Number(v.replace(',', '.'));
}

function initialForm(o: QuotingSendOptionsDto): Form {
  const d = o.defaults;
  return {
    vatMode: d.vatMode,
    currency: d.currency,
    deliveryTermValue: d.deliveryTermValue == null ? '' : String(d.deliveryTermValue),
    deliveryTermUnit: d.deliveryTermUnit,
    warrantyMonths: d.warrantyMonths == null ? '' : String(d.warrantyMonths),
    validityDays: d.validityDays == null ? '' : String(d.validityDays),
    description: d.description,
    designFee: '',
    designIncludes: '',
    withRoomPrices: o.roomSplit.available,
    imageIds: o.images.slice(0, o.maxImages).map((i) => i.id),
  };
}

export function SendPanel({ projectId, versionNo, onBack }: { projectId: string; versionNo: number; onBack: () => void }) {
  const t = useTranslations('Quoting.send');
  const errText = useQuotingErrorText();
  const options = useSendOptions(projectId, versionNo);
  const o = options.data;
  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('title', { n: versionNo })}</DialogTitle>
        <DialogDescription>{t('description')}</DialogDescription>
      </DialogHeader>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-1" data-testid="send-panel">
        <div>
          <Button type="button" size="sm" variant="ghost" className="h-7 px-2" onClick={onBack} data-testid="send-back">
            <ArrowLeft className="h-4 w-4" aria-hidden />
            {t('back')}
          </Button>
        </div>
        {options.isPending && <p className="text-ui text-muted-foreground">{t('loading')}</p>}
        {options.isError && (
          <p className="rounded bg-crimson/10 px-2 py-1 text-ui text-crimson" role="alert" data-testid="send-load-error">
            {errText(options.error)}
          </p>
        )}
        {o && <SendBody key={`${o.versionNo}-${o.path ?? o.reason}`} projectId={projectId} o={o} onDone={onBack} />}
      </div>
    </>
  );
}

function SendBody({ projectId, o, onDone }: { projectId: string; o: QuotingSendOptionsDto; onDone: () => void }) {
  const t = useTranslations('Quoting.send');
  const tc = useTranslations('Configurator');
  const locale = useLocale();
  const f = useQuotingFormat();
  const errText = useQuotingErrorText();
  const send = useSendVersion(projectId, o.versionNo);
  const [form, setForm] = useState<Form>(() => initialForm(o));
  const [invalid, setInvalid] = useState<string | null>(null);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((p) => ({ ...p, [k]: v }));
  useEffect(() => setInvalid(null), [form]);

  const eur = useMemo(() => new Intl.NumberFormat(locale === 'en' ? 'en-GB' : 'ro-RO', { style: 'currency', currency: 'EUR' }), [locale]);
  const amount = (ron: number, eurValue: number, currency: string) => (currency === 'EUR' ? eur.format(eurValue) : f.money(ron));
  const roomName = (type: string) => (tc.has(`rooms.type.${type}`) ? tc(`rooms.type.${type}`) : type);

  // motivul refuzului (fara cale): doar textul, fara formular
  if (!o.path) {
    return (
      <p className="rounded bg-amber-soft px-3 py-2 text-ui text-brass-ink" role="status" data-testid="send-reason" data-reason={o.reason ?? ''}>
        {t(`reasons.${o.reason ?? 'NOTHING_TO_SEND'}`)}
      </p>
    );
  }

  const price = o.prices.find((p) => p.vatMode === form.vatMode);
  const priceOk = !!price?.allowed;
  const roomTotal = (ron: number) => {
    // previzualizare: impartirea din optiuni, scalata la pretul ales (serverul rotunjeste si pune restul pe camera cea mai mare)
    if (!price) return 0;
    const base = o.roomSplit.rooms.reduce((s, r) => s + r.price, 0);
    const target = form.currency === 'EUR' ? price.priceEur : price.priceRon;
    return base > 0 ? (ron / base) * target : 0;
  };

  const build = (): QuotingSendInput | string => {
    const body = {
      path: o.path!,
      vatMode: form.vatMode,
      currency: form.currency,
      deliveryTermValue: num(form.deliveryTermValue),
      deliveryTermUnit: form.deliveryTermUnit,
      warrantyMonths: num(form.warrantyMonths),
      validityDays: num(form.validityDays),
      description: form.description,
      designFee: o.requiresDesignFee ? num(form.designFee) : undefined,
      designIncludes: o.requiresDesignFee && form.designIncludes.trim() ? form.designIncludes : undefined,
      withRoomPrices: form.withRoomPrices && o.roomSplit.available,
      imageIds: form.imageIds,
    };
    const r = quotingSendSchema.safeParse(body);
    if (!r.success) {
      const field = String(r.error.issues[0]?.path[0] ?? 'form');
      return t.has(`invalid.${field}`) ? t(`invalid.${field}`) : t('invalid.form');
    }
    if (o.requiresDesignFee && (r.data.designFee === undefined || !r.data.designIncludes)) return t('invalid.designFee');
    if (!priceOk) return t('invalid.vatMode');
    return r.data;
  };

  const onSend = () => {
    const body = build();
    if (typeof body === 'string') {
      setInvalid(body);
      return;
    }
    const total = amount(price!.priceRon, price!.priceEur, form.currency);
    const question = body.designFee !== undefined ? t('confirmWithFee', { amount: total, fee: form.currency === 'EUR' ? eur.format(body.designFee) : f.money(body.designFee) }) : t('confirm', { amount: total });
    if (!window.confirm(question)) return;
    send.mutate(body, {
      onSuccess: () => {
        toast.success(t('sent'));
        onDone();
      },
      onError: (e) => {
        const reason = e instanceof ApiError ? (e.details as { reason?: string } | undefined)?.reason : undefined;
        toast.error(reason && t.has(`reasons.${reason}`) ? t(`reasons.${reason}`) : t('failed', { reason: errText(e) }));
      },
    });
  };

  const toggleImage = (id: string) =>
    set('imageIds', form.imageIds.includes(id) ? form.imageIds.filter((x) => x !== id) : form.imageIds.length >= o.maxImages ? form.imageIds : [...form.imageIds, id]);

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSend();
      }}
      data-testid="send-form"
    >
      <section className="rounded border border-walnut/30 bg-walnut/5 px-3 py-2" data-testid="send-path" data-path={o.path}>
        <p className="text-ui font-semibold">{t(`paths.${o.path}`)}</p>
        {o.quote && <p className="text-meta text-muted-foreground">{t('versionsUsed', { used: o.quote.versionsUsed, limit: o.quote.versionsLimit })}</p>}
        {o.changeRequest && (
          <p className="mt-1 text-meta" data-testid="send-change-request">
            {t('changeRequest', { text: plainContactText(o.changeRequest.text) })}
          </p>
        )}
      </section>

      <fieldset className="flex flex-col gap-1.5" data-testid="send-vat">
        <legend className="mb-1 text-ui font-semibold">{t('vatTitle')}</legend>
        {o.prices.map((p) => (
          <label key={p.vatMode} className={cn('flex items-start gap-2 text-ui', !p.allowed && 'text-muted-foreground')}>
            <input type="radio" name="vatMode" className="mt-1" value={p.vatMode} checked={form.vatMode === p.vatMode} disabled={!p.allowed} onChange={() => set('vatMode', p.vatMode)} data-testid={`send-vat-${p.vatMode}`} />
            <span>
              <span className="block">
                {t(`vatModes.${p.vatMode}`)} · <strong>{amount(p.priceRon, p.priceEur, form.currency)}</strong>
              </span>
              {!p.allowed && p.reason && (
                <span className="block text-meta" data-testid={`send-vat-reason-${p.vatMode}`}>
                  {t(`vatReasons.${p.reason}`, { rules: o.vat.rulesRatePercent, platform: o.vat.platformRatePercent })}
                </span>
              )}
            </span>
          </label>
        ))}
      </fieldset>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <label className="flex flex-col gap-1 text-meta">
          {t('currency')}
          <Select value={form.currency} onChange={(e) => set('currency', e.target.value as Form['currency'])} data-testid="send-currency">
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
        </label>
        <label className="flex flex-col gap-1 text-meta">
          {t('term')}
          <Input inputMode="numeric" value={form.deliveryTermValue} onChange={(e) => set('deliveryTermValue', e.target.value)} data-testid="send-term" />
        </label>
        <label className="flex flex-col gap-1 text-meta">
          {t('termUnit')}
          <Select value={form.deliveryTermUnit} onChange={(e) => set('deliveryTermUnit', e.target.value as Form['deliveryTermUnit'])} data-testid="send-term-unit">
            {QUOTE_DELIVERY_TERM_UNITS.map((u) => (
              <option key={u} value={u}>
                {t(`termUnits.${u}`)}
              </option>
            ))}
          </Select>
        </label>
        <label className="flex flex-col gap-1 text-meta">
          {t('warranty')}
          <Input inputMode="numeric" value={form.warrantyMonths} onChange={(e) => set('warrantyMonths', e.target.value)} data-testid="send-warranty" />
        </label>
        <label className="flex flex-col gap-1 text-meta">
          {t('validity')}
          <Input inputMode="numeric" value={form.validityDays} onChange={(e) => set('validityDays', e.target.value)} placeholder={t('validityNone')} data-testid="send-validity" />
        </label>
      </div>
      <p className="text-meta text-muted-foreground" data-testid="send-includes">
        {t('includes', { transport: o.defaults.includesTransport ? 'yes' : 'no', assembly: o.defaults.includesAssembly ? 'yes' : 'no' })}
      </p>

      {o.requiresDesignFee && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3" data-testid="send-design-fee">
          <label className="flex flex-col gap-1 text-meta">
            {t('designFee', { currency: form.currency === 'EUR' ? 'EUR' : 'lei' })}
            <Input inputMode="decimal" value={form.designFee} onChange={(e) => set('designFee', e.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-meta sm:col-span-2">
            {t('designIncludes')}
            <Input value={form.designIncludes} onChange={(e) => set('designIncludes', e.target.value)} />
          </label>
        </div>
      )}

      <label className="flex flex-col gap-1 text-meta">
        <span className="flex justify-between">
          <span>{t('descriptionLabel')}</span>
          <span className={cn(form.description.length > MAX_QUOTING_SEND_DESCRIPTION && 'font-semibold text-crimson')} data-testid="send-description-count">
            {t('chars', { used: form.description.length, max: MAX_QUOTING_SEND_DESCRIPTION })}
          </span>
        </span>
        <Textarea rows={8} value={form.description} onChange={(e) => set('description', e.target.value)} data-testid="send-description" />
      </label>

      <section className="flex flex-col gap-1" data-testid="send-rooms">
        <label className={cn('flex items-center gap-2 text-ui', !o.roomSplit.available && 'text-muted-foreground')}>
          <input type="checkbox" checked={form.withRoomPrices && o.roomSplit.available} disabled={!o.roomSplit.available} onChange={(e) => set('withRoomPrices', e.target.checked)} data-testid="send-room-prices" />
          {t('roomPrices')}
        </label>
        {!o.roomSplit.available && o.roomSplit.reason && (
          <p className="text-meta text-muted-foreground" data-testid="send-room-reason">
            {t(`roomReasons.${o.roomSplit.reason}`)}
          </p>
        )}
        {form.withRoomPrices && o.roomSplit.available && (
          <ul className="ml-6 list-disc text-meta text-muted-foreground">
            {o.roomSplit.rooms.map((r) => (
              <li key={r.requestRoomId}>
                {roomName(r.roomType)}: {form.currency === 'EUR' ? eur.format(roomTotal(r.price)) : f.money(roomTotal(r.price))}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-1.5" data-testid="send-images">
        <p className="text-ui font-semibold">{t('imagesTitle', { used: form.imageIds.length, max: o.maxImages })}</p>
        <p className="text-meta text-muted-foreground">{t('imagesHint')}</p>
        {o.images.length === 0 && <p className="text-meta text-muted-foreground">{t('noImages')}</p>}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {o.images.map((img) => {
            const on = form.imageIds.includes(img.id);
            const full = !on && form.imageIds.length >= o.maxImages;
            return (
              <label key={img.id} className={cn('flex flex-col gap-1 rounded border p-1.5 text-meta', on ? 'border-walnut bg-walnut/5' : 'border-border', full && 'opacity-60')} title={full ? t('imagesFull') : undefined}>
                {img.previewSvg && (
                  // previzualizarea vine de la server ca SVG fara scripturi; ca imagine, browserul nu ruleaza nimic din ea
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(img.previewSvg)}`} alt={img.label} className="h-24 w-full bg-white object-contain" />
                )}
                <span className="flex items-center gap-1.5">
                  <input type="checkbox" checked={on} disabled={full} onChange={() => toggleImage(img.id)} data-testid="send-image" />
                  <span className="truncate">{img.label}</span>
                </span>
              </label>
            );
          })}
        </div>
      </section>

      {invalid && (
        <p className="rounded bg-crimson/10 px-2 py-1 text-ui text-crimson" role="alert" data-testid="send-invalid">
          {invalid}
        </p>
      )}
      <div className="flex justify-end">
        <Button type="submit" disabled={send.isPending || !priceOk} data-testid="send-submit">
          <Send className="h-4 w-4" aria-hidden />
          {send.isPending ? t('sending') : t('submit')}
        </Button>
      </div>
    </form>
  );
}
