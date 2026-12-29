'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  BUDGET_RANGES,
  CONTACT_CHANNELS,
  DEADLINE_BUCKETS,
  budgetRangeFromRon,
  configuratorContentSchema,
  type DeadlineBucket,
} from '@marketplace/shared';
import { useReducedMotion } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  CalendarClock,
  CalendarRange,
  Infinity as InfinityIcon,
  Lock,
  PencilRuler,
  Plus,
  X,
  Zap,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { ContactInTextHint } from './contact-in-text-hint';
import { useMe } from '@/hooks/use-auth';
import { useBudgetEstimate } from '@/hooks/use-requests';
import { cn } from '@/lib/utils';
import { RoomCover } from '@/components/media/room-cover';
import { draftGenerationId, storageScopeId, useConfiguratorStore, type DetailsValues } from '@/stores/configurator-store';
import { AddressAutocomplete } from './address-autocomplete';
import { BudgetSlider } from './budget-slider';
import { isBudgetChosen } from './budget-choice';
import { PhoneInput } from './phone-input';
import { StickyActionBar } from './sticky-action-bar';
import { anyRoomNeedsDesignHelp, toServerRoom } from './room-payload';
import { useDirectCompany } from './wizard-frame';

// Tarile oferite la livrare (F5, item 19) — RO implicit; etichetele vin din
// Intl.DisplayNames in limba interfetei. b12 (PO b12-1): lista ramane — exista firme care
// lucreaza si cu clienti din alte tari (cum ajung la firme: g0-12, etapa ulterioara).
const COUNTRIES = [
  'RO', 'MD', 'HU', 'BG', 'DE', 'AT', 'FR', 'IT', 'ES', 'BE', 'NL', 'CH',
  'GB', 'IE', 'PL', 'CZ', 'SK', 'GR', 'PT', 'SE', 'DK', 'NO', 'FI',
] as const;

// Pasul de detalii generale (dupa fisiere, inainte de sumar).
// Titlul NU se mai introduce: e generat automat pe server din camere + oras;
// aici aratam doar o previzualizare localizata. Bugetul (b11): clientul alege o suma pe
// glisor sau "Prefer sa nu spun" — nimic pus din oficiu, fara alegere nu se continua;
// termenul e ales pe carduri (interval, nu data exacta).
const detailsSchema = configuratorContentSchema
  .omit({ rooms: true })
  .extend({ budgetRange: z.enum(BUDGET_RANGES).optional() })
  .superRefine((values, ctx) => {
    if (!isBudgetChosen(values)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['budgetRange'], message: 'budgetRequired' });
    }
  });
type DetailsFormValues = z.infer<typeof detailsSchema>;

// b9: mesajul schemei → mesajul "Completeaza ..." cand campul e gol
const EMPTY_FIELD_MESSAGE: Record<string, string> = {
  addressTooShort: 'addressRequired',
  countyTooShort: 'countyRequired',
  cityTooShort: 'cityRequired',
  cityRequired: 'cityRequired',
  contactValueTooShort: 'contactRequired',
  contactEmailInvalid: 'contactRequired',
  contactPhoneInvalid: 'contactRequired',
};

// m1 (etapa 12): un numar de telefon scris pe canalul email → mesajul spune sa schimbe
// canalul pe „Telefon” (regula din shared ramane: emailul tot se refuza)
export function looksLikePhone(value: string | undefined): boolean {
  if (!value || value.includes('@')) return false;
  const v = value.trim();
  return /^\+?[\d\s().\-/]+$/.test(v) && v.replace(/\D/g, '').length >= 6;
}

function contactErrorKey(message: string | undefined, channel: string, value: string | undefined): string | undefined {
  if (message === 'contactEmailInvalid' && channel === 'EMAIL' && looksLikePhone(value)) return 'contactEmailIsPhone';
  return message;
}

// mesajul pentru firme: aceeasi limita ca schema (descriptionTooLong), afisata pe camp
export const MESSAGE_MAX_LENGTH = 5000;

// b2: intarzierea salvarii automate in ciorna (ca la intrebarile camerelor)
export const DETAILS_AUTOSAVE_MS = 400;

// Valorile formularului, asa cum se scriu in ciorna: fara campurile derivate (modul si
// proiectarea au sursa lor, b8), copiate ca RHF sa nu le mai poata modifica pe loc.
function toDraftDetails(values: Partial<DetailsFormValues>): Partial<DetailsValues> {
  const { includesPaidDesign: _paid, hasOwnProject: _own, ...rest } = values;
  // structuredClone pastreaza cheile cu undefined (ex. termenul deselectat suprascrie valoarea veche)
  // b11: marcajul "ales de client" — formularul nu mai pune bugetul singur, deci orice valoare
  // de aici vine dintr-o alegere (budgetChosen deosebeste ciornele noi de cele vechi)
  return { ...structuredClone(rest), budgetChosen: isBudgetChosen(values) } as Partial<DetailsValues>;
}

// campurile pasului: 48px pe telefon, 44px de la 640px (scrisul de 16px pe telefon vine din Input)
const FIELD = 'h-12 sm:h-11';

const DEADLINE_ICONS: Record<DeadlineBucket, React.ComponentType<{ className?: string }>> = {
  ASAP: Zap,
  ONE_TO_THREE_MONTHS: Calendar,
  THREE_TO_SIX_MONTHS: CalendarRange,
  SIX_PLUS_MONTHS: CalendarClock,
  FLEXIBLE: InfinityIcon,
};

// Valorile de pornire ale formularului, din ciorna (aceleasi pentru verificarea de la Forward)
function detailsFormDefaults(stored: Partial<DetailsValues>, withDesign: boolean): DetailsFormValues {
  return {
    description: stored.description ?? '',
    // b11: fara valoare din oficiu — gol pana alege clientul
    budgetRange: (stored.budgetRange as DetailsFormValues['budgetRange']) || undefined,
    budgetEstimateRon: stored.budgetEstimateRon ?? undefined,
    deadlineBucket: (stored.deadlineBucket as DetailsFormValues['deadlineBucket']) || undefined,
    // derivate (modul + camerele): doar ca schema sa treaca; nu se salveaza de aici
    includesPaidDesign: withDesign,
    hasOwnProject: stored.hasOwnProject ?? false,
    addressText: stored.addressText ?? '',
    addressDetails: stored.addressDetails ?? '',
    county: stored.county ?? '',
    city: stored.city ?? '',
    country: stored.country ?? 'RO',
    contactPreferences: stored.contactPreferences?.length
      ? stored.contactPreferences
      : [{ channel: 'EMAIL', value: '' }],
  } as DetailsFormValues;
}

// m11 (etapa 12): Date generale din ciorna trec validarea de la „Continua la sumar”?
// (Forward din browser nu trece de pas altfel)
export function detailsPassValidation(stored: Partial<DetailsValues>, withDesign: boolean): boolean {
  return detailsSchema.safeParse(detailsFormDefaults(stored, withDesign)).success;
}

export function DetailsStep({
  onBack,
  onContinue,
}: {
  onBack: () => void;
  onContinue: () => void;
}) {
  const t = useTranslations('Requests');
  const tc = useTranslations('Configurator');
  const locale = useLocale();
  const direct = useDirectCompany();
  const me = useMe();
  const stored = useConfiguratorStore((s) => s.details);
  const rooms = useConfiguratorStore((s) => s.roomInstances);
  const setDetails = useConfiguratorStore((s) => s.setDetails);
  // b8: "cu proiectare" = macar o camera bifata "am nevoie de ajutor" (bifa de aici a disparut)
  const withDesign = anyRoomNeedsDesignHelp(rooms);

  // estimarea de buget din scorul camerelor completate (F5, item 18); camerele
  // bifate pleaca fara raspunsuri, la fel ca la publicare
  const estimate = useBudgetEstimate(rooms.filter((r) => r.completed).map(toServerRoom));

  const {
    register,
    control,
    handleSubmit,
    setValue,
    getValues,
    watch,
    formState: { errors, submitCount },
  } = useForm<DetailsFormValues>({
    resolver: zodResolver(detailsSchema),
    defaultValues: detailsFormDefaults(stored, withDesign),
    // focusul dupa o trimitere respinsa il muta efectul de mai jos (primul camp de pe pagina)
    shouldFocusError: false,
  });

  // Dupa un „Spre verificare” respins: primul camp gresit, in ordinea de pe pagina, e adus in
  // mijlocul ecranului si primeste focusul. Butonul e jos, iar bugetul sus: fara asta mesajul
  // aparea in afara ecranului si pasul parea blocat (PO 2026-12-07). Focusul RHF nu ajunge:
  // muta doar campurile inregistrate cu ref, iar bugetul, adresa si telefonul nu au.
  const formRef = useRef<HTMLFormElement>(null);
  const reduce = useReducedMotion();
  useEffect(() => {
    if (submitCount === 0) return;
    const message = formRef.current?.querySelector<HTMLElement>('[data-field-error]');
    if (!message) return;
    const block = message.closest<HTMLElement>('fieldset') ?? message.parentElement ?? message;
    block.scrollIntoView?.({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
    const control =
      block.querySelector<HTMLElement>('input:not([disabled]):not([type="hidden"]), textarea:not([disabled])') ??
      block.querySelector<HTMLElement>('select:not([disabled])');
    control?.focus({ preventScroll: true });
  }, [submitCount, reduce]);

  // m11 (etapa 12): Forward din browser oprit aici → aceeasi validare ca „Continua la sumar”
  const continueRequest = useConfiguratorStore((s) => s.continueRequest);
  const seenContinueRequest = useRef(continueRequest);

  const contacts = useFieldArray({ control, name: 'contactPreferences' });

  // b2: ce scrie clientul ajunge in ciorna la ~400 ms dupa ultima schimbare, fara
  // validare (validarea stricta ramane la "Continua la sumar"). Ciorna e store-ul: in
  // editare ajunge in memoria editarii; trimiterea la server o face wizard-ul, cu
  // intarzierea lui si o singura salvare in curs. Declarat INAINTEA completarii
  // automate a emailului contului, ca si ea sa fie salvata (bugetul nu se mai completeaza singur, b11).
  // Scrierea compara cu ciorna, deci o valoare neschimbata nu porneste nimic (fara bucla).
  const scopeAtMount = useRef(storageScopeId());
  // M2: o golire a ciornei (deconectare, "Incepe una noua") intre tasta si salvare anuleaza salvarea
  const generationAtMount = useRef(draftGenerationId());
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingValues = useRef<Partial<DetailsFormValues> | null>(null);
  const flushDraft = useCallback(() => {
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    const values = pendingValues.current;
    pendingValues.current = null;
    // la iesirea din editare memoria s-a schimbat deja: nu scriem peste ciorna noua
    if (!values || storageScopeId() !== scopeAtMount.current || draftGenerationId() !== generationAtMount.current) return;
    const patch = toDraftDetails(values);
    const current = useConfiguratorStore.getState().details;
    if (JSON.stringify({ ...current, ...patch }) === JSON.stringify(current)) return;
    setDetails(patch);
  }, [setDetails]);
  useEffect(() => {
    const subscription = watch((values) => {
      pendingValues.current = values as Partial<DetailsFormValues>;
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(flushDraft, DETAILS_AUTOSAVE_MS);
    });
    // reincarcare / inchiderea tabului inainte sa treaca intarzierea
    window.addEventListener('pagehide', flushDraft);
    window.addEventListener('beforeunload', flushDraft);
    return () => {
      subscription.unsubscribe();
      window.removeEventListener('pagehide', flushDraft);
      window.removeEventListener('beforeunload', flushDraft);
      // parasirea pasului (Inapoi, bara de faze, schimbarea limbii): ultima tasta nu se pierde
      flushDraft();
    };
  }, [watch, flushDraft]);
  // b9 (etapa 8): un camp GOL nu e "prea scurt" — cere completarea lui; "prea scurt" ramane
  // doar pentru 1–2 caractere. Doar textul se schimba, regulile din shared raman.
  const vmsg = (msg?: string, value?: unknown) => {
    if (!msg) return undefined;
    const empty = typeof value === 'string' && value.trim() === '';
    const requiredKey = empty ? EMPTY_FIELD_MESSAGE[msg] : undefined;
    return t(`validation.${requiredKey ?? msg}`);
  };
  const contactsRootError =
    errors.contactPreferences?.root?.message ?? errors.contactPreferences?.message;

  const budget = watch('budgetRange');
  const budgetRon = watch('budgetEstimateRon');
  const deadline = watch('deadlineBucket');
  const city = watch('city');
  const addressText = watch('addressText');
  const county = watch('county');
  const country = watch('country') ?? 'RO';
  const contactValues = watch('contactPreferences');
  const description = watch('description');

  // numele localizate ale tarilor, din motorul Intl al browserului
  const regionNames = new Intl.DisplayNames([locale], { type: 'region' });

  // emailul contului e BLOCAT ca prima cale de comunicare (PO r5) — randul 0
  // devine mereu emailul contului (read-only, fara stergere); ce a completat
  // clientul in plus ramane pe randurile urmatoare
  const accountEmail = me.data?.email ?? null;
  useEffect(() => {
    if (!accountEmail) return;
    const current = contactValues ?? [];
    const isAccount = (c?: { channel: string; value: string }) =>
      c?.channel === 'EMAIL' && c.value.trim().toLowerCase() === accountEmail.toLowerCase();
    if (current.length > 0 && isAccount(current[0])) return;
    const rest = current.filter((c) => !isAccount(c) && !(c.channel === 'EMAIL' && !c.value));
    contacts.replace(
      [{ channel: 'EMAIL' as const, value: accountEmail }, ...rest].slice(0, 4),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountEmail]);

  // b11 (PO 2026-11-13): estimarea e doar reper pe glisor — nu mai pune si nu mai muta suma.
  // Suma aleasa ramane cum a ales-o clientul; treapta (doar pentru punctaj) se deriva din ea.
  const chooseBudgetRon = (ron: number) => {
    setValue('budgetEstimateRon', ron, { shouldValidate: true });
    setValue('budgetRange', budgetRangeFromRon(ron), { shouldValidate: true });
  };
  const setBudgetUndisclosed = (checked: boolean) => {
    // debifat = din nou neales (nu o suma pusa din oficiu)
    setValue('budgetEstimateRon', undefined, { shouldValidate: true });
    setValue('budgetRange', checked ? 'UNDISCLOSED' : undefined, { shouldValidate: true });
  };

  // previzualizare titlu generat: "Bucatarie + 2 Bai — Cluj" (sursa de adevar = server)
  const counts = new Map<string, number>();
  for (const r of rooms) counts.set(r.roomType, (counts.get(r.roomType) ?? 0) + 1);
  const titleParts = [...counts.entries()].map(([type, n]) => {
    const label = t(`roomType.${type}`);
    return n === 1 ? label : `${n} × ${label}`;
  });
  const titlePreview = titleParts.join(' + ') + (city ? ` — ${city}` : '');

  const submit = handleSubmit((values) => {
    // salvarea programata e inlocuita de valorile validate
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = null;
    pendingValues.current = null;
    // modul (hasOwnProject) si proiectarea (din camere) au sursa lor: nu le scrie formularul
    setDetails(toDraftDetails(values));
    onContinue();
  });
  useEffect(() => {
    if (continueRequest === seenContinueRequest.current) return;
    seenContinueRequest.current = continueRequest;
    void submit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [continueRequest]);

  return (
    <form ref={formRef} onSubmit={submit} className="flex flex-col gap-5 sm:gap-8" noValidate>
      <h2 className="section-title">{t('sectionGeneral')}</h2>

      {/* titlu generat automat — doar preview, langa pozele camerelor: asa se va numi cererea */}
      <div className="flex items-center gap-4 rounded-lg bg-surface-2 p-3 shadow-well">
        {rooms.length > 0 && <RoomCover roomTypes={rooms.map((r) => r.roomType)} size="thumb" />}
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="text-ui text-muted-foreground">{t('autoTitleLabel')}</p>
          <p className="heading-card">{titlePreview || '—'}</p>
        </div>
      </div>

      <Field
        label={direct ? tc('direct.texts.message', { company: direct }) : t('field.message')}
        hint={direct ? tc('direct.texts.messageHint') : t('messageHint')}
        error={vmsg(errors.description?.message)}
      >
        <Textarea
          rows={4}
          maxLength={MESSAGE_MAX_LENGTH}
          aria-describedby="details-message-counter"
          {...register('description')}
        />
        {/* b9: contorul de caractere, ca la celelalte campuri text cu limita */}
        <p id="details-message-counter" className="text-right text-xs tabular-nums text-muted-foreground">
          {t('messageCounter', { count: (description ?? '').length, max: MESSAGE_MAX_LENGTH })}
        </p>
        <ContactInTextHint value={description} />
      </Field>

      <fieldset className="min-w-0 max-sm:mt-3">
        <legend className="heading-section mb-3">{t('field.budgetRange')}</legend>
        <BudgetSlider
          valueRon={budget !== 'UNDISCLOSED' && typeof budgetRon === 'number' ? budgetRon : null}
          undisclosed={budget === 'UNDISCLOSED'}
          estimate={estimate.data && estimate.data.minRon > 0 ? estimate.data : null}
          onChooseRon={chooseBudgetRon}
          onUndisclosed={setBudgetUndisclosed}
          error={vmsg(errors.budgetRange?.message)}
        />
      </fieldset>

      <fieldset className="min-w-0 max-sm:mt-3">
        <legend className="heading-section mb-3">{t('field.desiredDeadline')}</legend>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-[repeat(auto-fit,minmax(min(130px,100%),1fr))] sm:gap-3">
          {DEADLINE_BUCKETS.map((d) => {
            const Icon = DEADLINE_ICONS[d];
            const selected = deadline === d;
            return (
              <button
                key={d}
                type="button"
                aria-pressed={selected}
                onClick={() =>
                  setValue('deadlineBucket', selected ? undefined : d, { shouldValidate: true })
                }
                className={cn(
                  'flex min-h-12 items-center gap-2.5 rounded-lg px-3.5 py-3 text-left text-sm font-medium transition-shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut focus-visible:ring-offset-2 max-sm:last:col-span-2 sm:min-h-20 sm:flex-col sm:justify-center sm:gap-2 sm:text-center',
                  selected
                    ? 'bg-walnut-soft shadow-[0_0_0_2px_hsl(var(--walnut))]'
                    : 'bg-surface shadow-[0_0_0_1px_hsl(var(--border-2))] hover:shadow-[0_0_0_1px_hsl(var(--muted-2)),0_10px_24px_-14px_rgba(46,33,20,0.25)]',
                )}
              >
                <Icon aria-hidden className={cn('h-[18px] w-[18px] shrink-0', selected ? 'text-walnut-deep' : 'text-walnut')} />
                {t(`deadline.${d}`)}
              </button>
            );
          })}
        </div>
      </fieldset>

      {/* b8 (PO g0-8): proiectarea se cere pe camera, din cos; aici doar se aminteste */}
      {withDesign && (
        <div className="flex items-start gap-2.5 rounded-lg bg-amber-soft px-4 py-3 text-sm text-ink-2">
          <PencilRuler aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-brass-ink" />
          <div>
            <p className="font-semibold">{t('designHelpIncluded')}</p>
            <p className="mt-0.5 text-ui">{direct ? tc('direct.texts.designHelp') : t('designHelpIncludedHint')}</p>
          </div>
        </div>
      )}

      <div className="max-sm:mt-3">
        <h3 className="heading-section">{t('sectionAddress')}</h3>
        {/* teama cea mai mare a clientului: cine ii vede adresa si telefonul (aceeasi fraza ca in Sumar) */}
        <p className="mb-4 mt-1.5 flex items-start gap-2 text-ui text-muted-foreground">
          <Lock aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0 text-walnut" />
          {direct ? tc('review.facts.contactVisibilityDirect', { company: direct }) : tc('review.facts.contactVisibility')}
        </p>
        <div className="flex flex-col gap-4">
          {/* tara inaintea adresei: restrictioneaza sugestiile Places (item 19) */}
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label={t('field.country')}>
              <Select
                className={FIELD}
                value={country}
                onChange={(e) => setValue('country', e.target.value, { shouldValidate: true })}
              >
                {COUNTRIES.map((c) => (
                  <option key={c} value={c}>
                    {regionNames.of(c) ?? c}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <AddressAutocomplete
            inputClassName={FIELD}
            defaultValue={stored.addressText ?? ''}
            error={vmsg(errors.addressText?.message, addressText)}
            country={country}
            onText={(text) => setValue('addressText', text, { shouldValidate: true })}
            onResolved={(parts) => {
              setValue('addressText', parts.addressText, { shouldValidate: true });
              if (parts.county) setValue('county', parts.county, { shouldValidate: true });
              if (parts.city) setValue('city', parts.city, { shouldValidate: true });
              // b12: blocul / apartamentul tastate in adresa trec in campul lor, fara sa
              // suprascrie ce a scris clientul deja acolo
              if (parts.addressDetails && !getValues('addressDetails')?.trim()) {
                setValue('addressDetails', parts.addressDetails, { shouldValidate: true });
              }
            }}
          />
          {/* b12: separat de strada — alegerea unei sugestii nu il sterge */}
          <Field
            label={t('field.addressDetails')}
            hint={t('addressDetailsHint')}
            error={vmsg(errors.addressDetails?.message)}
          >
            <Input className={FIELD} {...register('addressDetails')} autoComplete="address-line2" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('field.county')} error={vmsg(errors.county?.message, county)}>
              <Input className={FIELD} {...register('county')} />
            </Field>
            <Field label={t('field.city')} error={vmsg(errors.city?.message, city)}>
              <Input className={FIELD} {...register('city')} />
            </Field>
          </div>
        </div>
      </div>

      <div className="max-sm:mt-3">
        <h3 className="heading-section mb-3.5">{t('sectionContact')}</h3>
        {contactsRootError && (
          <p data-field-error="" className="mb-2 text-sm text-crimson">{vmsg(contactsRootError)}</p>
        )}
        {/* items-start: eroarea de sub camp creste in jos, fara sa urce inputurile
            vecine (feedback PO F5, item 20) */}
        <div className="flex flex-col gap-5 sm:gap-4">
          {contacts.fields.map((c, ci) => {
            const channel = contactValues?.[ci]?.channel ?? 'EMAIL';
            // randul 0 = emailul contului, blocat (PO r5): fara schimbare de
            // canal, fara editare, fara stergere
            const locked = ci === 0 && !!accountEmail;
            const removable = !locked && contacts.fields.length > 1;
            return (
              // pe telefon: canalul si scoaterea pe primul rand, valoarea pe toata latimea dedesubt
              // (altfel numarului ii ramaneau 77px)
              <div
                key={c.id}
                className={cn(
                  'grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2',
                  // fara buton de scos, campurile merg pana la marginea celorlalte
                  removable ? 'sm:grid-cols-[1fr_2fr_auto]' : 'max-sm:gap-x-0 sm:grid-cols-[1fr_2fr]',
                )}
              >
                <Field label={t('field.contactChannel')} className={cn(locked && 'max-sm:hidden')}>
                  {locked ? (
                    <div className="flex h-11 items-center gap-2 rounded-md bg-surface-2 px-3 text-sm text-ink-2 shadow-well">
                      <Lock aria-hidden className="h-3.5 w-3.5 text-walnut" />
                      {t('contactChannel.EMAIL')}
                    </div>
                  ) : (
                    <Select
                      className={FIELD}
                      {...register(`contactPreferences.${ci}.channel` as const, {
                        // schimbarea canalului goleste valoarea (PO r5): emailul
                        // nu ramane in campul de telefon si invers
                        onChange: () =>
                          setValue(`contactPreferences.${ci}.value`, '', {
                            shouldValidate: false,
                          }),
                      })}
                    >
                      {CONTACT_CHANNELS.map((ch) => (
                        <option key={ch} value={ch}>
                          {t(`contactChannel.${ch}`)}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                {/* B2: eticheta "Valoare" nu se mai afiseaza (redundanta) —
                    spacer invizibil ca inputul sa ramana aliniat cu "Canal";
                    textul ramane pe aria-label pentru cititoarele de ecran */}
                <Field
                  className={cn(locked ? 'max-sm:col-span-2' : 'max-sm:col-span-2 max-sm:row-start-2')}
                  label={
                    locked ? t('field.accountEmail') : <span aria-hidden className="max-sm:hidden">&#8203;</span>
                  }
                  hint={locked ? t('accountEmailLockedHint') : undefined}
                  error={vmsg(
                    contactErrorKey(errors.contactPreferences?.[ci]?.value?.message, channel, contactValues?.[ci]?.value),
                    contactValues?.[ci]?.value,
                  )}
                >
                  {/* key per varianta: inputul controlat (blocat) si cel
                      inregistrat RHF nu impart acelasi nod DOM — altfel React
                      avertizeaza "uncontrolled -> controlled" cand soseste
                      sesiunea si randul 0 se blocheaza */}
                  {locked ? (
                    <Input
                      key="locked"
                      type="email"
                      value={accountEmail ?? ''}
                      disabled
                      readOnly
                      className={cn(FIELD, 'border-transparent bg-surface-2 text-ink-2 shadow-well disabled:cursor-default disabled:opacity-100')}
                    />
                  ) : channel === 'PHONE' ? (
                    <PhoneInput
                      value={contactValues?.[ci]?.value ?? ''}
                      onChange={(v) =>
                        setValue(`contactPreferences.${ci}.value`, v, { shouldValidate: true })
                      }
                    />
                  ) : (
                    <Input
                      key="free"
                      className={FIELD}
                      type="email"
                      aria-label={t('field.contactValue')}
                      {...register(`contactPreferences.${ci}.value` as const)}
                    />
                  )}
                </Field>
                {removable && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={tc('details.removeContact')}
                    className="mt-[26px] h-11 w-11 text-muted-foreground hover:text-crimson max-sm:col-start-2 max-sm:row-start-1"
                    onClick={() => contacts.remove(ci)}
                  >
                    <X aria-hidden />
                  </Button>
                )}
              </div>
            );
          })}
        </div>
        <Button
          type="button"
          variant="outline"
          size="lg"
          className="mt-4 max-sm:w-full"
          disabled={contacts.fields.length >= 4}
          onClick={() => contacts.append({ channel: 'PHONE', value: '' })}
        >
          <Plus aria-hidden />
          {t('addContact')}
        </Button>
      </div>

      {/* j1: pe telefon bara se lipeste jos (ultimul copil al formularului) */}
      <StickyActionBar>
        <Button type="button" variant="outline" size="xl" className="px-4 text-sm" onClick={() => {
          // b2: valorile curente ajung in ciorna inainte de plecare
          flushDraft();
          onBack();
        }}>
          <ArrowLeft aria-hidden />
          {tc('nav.back')}
        </Button>
        <Button type="submit" variant="walnut" size="xl" className="max-[374px]:px-4">
          {tc('nav.toReview')}
          <ArrowRight aria-hidden />
        </Button>
      </StickyActionBar>
    </form>
  );
}
