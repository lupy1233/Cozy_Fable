'use client';

import { useEffect, useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ApiError } from '@/lib/api';
import {
  MAX_QUOTE_DECLINE_NOTE_LENGTH,
  QUOTE_DECLINE_REASONS,
  type QuoteDeclineReason,
  type QuoteDto,
} from '@marketplace/shared';
import { useDeclineQuote, useRefreshQuotes } from '@/hooks/use-quotes';
import { Button } from '@/components/ui/button';
import { Sheet, SheetBody, SheetContent, SheetFooter, SheetHeader } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { RadioOptions } from './radio-options';

// a4 (etapa 4, raspunsurile PO a4-1 / a4-2): clientul refuza definitiv o oferta. Un singur clic
// nu refuza — dialogul spune consecintele (definitiv, firma e anuntata) si cere confirmarea
// explicita; motivul (lista scurta) si textul liber sunt optionale, iar firma le vede.
// Aceeasi fereastra ca la acceptare: titlul si butoanele raman pe loc, mijlocul se deruleaza.

const NOTE_MAX = MAX_QUOTE_DECLINE_NOTE_LENGTH;

export function DeclineOfferDialog({
  quote,
  open,
  onOpenChange,
  onDeclined,
}: {
  quote: QuoteDto;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // dupa un refuz reusit (cardul muta focusul pe anuntul de refuz)
  onDeclined?: () => void;
}) {
  const t = useTranslations('Quotes');
  const decline = useDeclineQuote();
  const refreshQuotes = useRefreshQuotes();
  const [reason, setReason] = useState<QuoteDeclineReason | null>(null);
  const [note, setNote] = useState('');
  const uid = useId();
  const { reset } = decline;

  // fiecare deschidere porneste curat (fara motivul sau eroarea de data trecuta)
  useEffect(() => {
    if (!open) return;
    setReason(null);
    setNote('');
    reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const errorText =
    decline.error instanceof ApiError
      ? t.has(`apiErrors.${decline.error.code}`)
        ? t(`apiErrors.${decline.error.code}`)
        : t('apiErrors.INTERNAL_ERROR')
      : decline.error
        ? t('apiErrors.INTERNAL_ERROR')
        : null;
  const trimmed = note.trim();
  // m11: oferta nu mai poate fi refuzata (s-a schimbat intre timp sau i-a trecut valabilitatea) —
  // dialogul ramane deschis cu explicatia, fara o noua incercare; oferta se reimprospateaza la inchidere
  const errorCode = decline.error instanceof ApiError ? decline.error.code : null;
  const finalError = errorCode === 'QUOTE_NOT_DECLINABLE' || errorCode === 'QUOTE_EXPIRED';
  const close = () => {
    if (decline.isPending) return;
    onOpenChange(false);
    if (decline.error) refreshQuotes();
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <SheetContent>
        <SheetHeader
          title={t('decline.title', { company: quote.companyName })}
          description={t('decline.body', { company: quote.companyName })}
        />

        <SheetBody className="text-sm">
          <RadioOptions
            legend={t('decline.reasonLabel')}
            options={QUOTE_DECLINE_REASONS.map((r) => ({ value: r, label: t(`declineReasons.${r}`) }))}
            value={reason}
            onChange={setReason}
          >
            {reason && (
              <button type="button" onClick={() => setReason(null)} className="quiet-link text-sm">
                {t('decline.clearReason')}
              </button>
            )}
          </RadioOptions>

          <div className="mt-5 flex flex-col gap-2">
            <label htmlFor={`${uid}-note`} className="font-medium">
              {t('decline.noteLabel')}
            </label>
            <Textarea
              id={`${uid}-note`}
              value={note}
              onChange={(e) => setNote(e.target.value.slice(0, NOTE_MAX))}
              maxLength={NOTE_MAX}
              rows={3}
              aria-describedby={`${uid}-note-hint`}
            />
            <p id={`${uid}-note-hint`} className="text-xs text-muted-foreground">
              {t('decline.noteHint', { used: note.length, max: NOTE_MAX })}
            </p>
          </div>
        </SheetBody>

        {/* lipit de butoane, ca la acceptare: motivul se vede oriunde a ajuns clientul cu cititul */}
        {errorText && (
          <p role="alert" className="px-5 pb-3 pt-2 text-sm text-crimson sm:px-6">
            {errorText}
          </p>
        )}
        <SheetFooter>
          <Button
            type="button"
            variant="destructive"
            size="xl"
            className="w-full sm:w-auto"
            disabled={decline.isPending || finalError}
            onClick={() =>
              decline.mutate(
                { quoteId: quote.id, reason: reason ?? undefined, note: trimmed || undefined },
                {
                  onSuccess: () => {
                    onOpenChange(false);
                    onDeclined?.();
                  },
                },
              )
            }
          >
            {decline.isPending ? t('decline.pending') : t('decline.confirm')}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="xl"
            className="w-full sm:w-auto"
            onClick={close}
            disabled={decline.isPending}
          >
            {t('decline.cancel')}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
