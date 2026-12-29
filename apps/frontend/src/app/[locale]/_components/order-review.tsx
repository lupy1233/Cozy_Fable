'use client';

import type { ReviewDto } from '@marketplace/shared';
import { Star } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useCreateReview } from '@/hooks/use-fulfillment';
import { cn } from '@/lib/utils';
import { useFulfillmentError } from './use-fulfillment-error';

const STARS = [1, 2, 3, 4, 5];

// e2 pasul 1: nota porneste goala; trimiterea cere stele si un rezumat
// "Trimiti nota X. Nu se mai poate schimba" (sub 3 stele: si avertismentul de disputa).
export function ReviewForm({ requestId, onSend }: { requestId: string; onSend?: () => void }) {
  const t = useTranslations('Fulfillment');
  const errorText = useFulfillmentError();
  const createReview = useCreateReview(requestId);
  const [rating, setRating] = useState<number | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const [comment, setComment] = useState('');
  const [summary, setSummary] = useState(false);
  const lowRating = rating !== null && rating <= 2;
  // Butonul apasat dispare la fiecare pas, iar focusul ar ramane pe nimic. Trece pe rezumat (nu pe butonul final: un Enter
  // tinut apasat ar trimite recenzia), ca cititorul de ecran sa spuna ca nota nu se mai schimba; „Înapoi” il intoarce.
  const summaryId = useId();
  const sendRef = useRef<HTMLButtonElement>(null);
  const goingBack = useRef(false);
  useEffect(() => {
    if (summary) {
      // rezumatul impinge butonul in jos: il aducem inapoi in ecran
      sendRef.current?.scrollIntoView?.({ block: 'nearest' });
      document.getElementById(summaryId)?.focus({ preventScroll: true });
    } else if (goingBack.current) {
      goingBack.current = false;
      sendRef.current?.focus({ preventScroll: true });
    }
  }, [summary, summaryId]);

  return (
    <div className="flex flex-col gap-3">
      <div>
        <div role="group" aria-label={t('reviewPickStars')} className="-ml-2 flex" onPointerLeave={() => setHovered(null)}>
          {STARS.map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => {
                setRating(n);
                setSummary(false);
              }}
              onPointerEnter={(e) => { if (e.pointerType === 'mouse') setHovered(n); }}
              aria-label={t('ratingStar', { n })}
              aria-pressed={rating !== null && n <= rating}
              className="grid size-11 place-items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut"
            >
              <Star
                aria-hidden
                strokeWidth={1.5}
                className={cn('size-[30px] transition-colors', n <= (hovered ?? rating ?? 0) ? 'fill-brass text-brass' : 'text-muted-foreground')}
              />
            </button>
          ))}
        </div>
        {rating === null && <p className="text-pretty text-ui text-muted-foreground">{t('reviewPickStars')}</p>}
      </div>
      {/* intai nota; cuvintele, daca vrea, dupa ea */}
      {rating !== null && (
        <Textarea
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          rows={3}
          placeholder={t('reviewPlaceholder')}
          aria-label={t('reviewPlaceholder')}
          className="motion-safe:animate-riseIn"
        />
      )}
      {summary && rating !== null && (
        <Alert id={summaryId} tabIndex={-1} tone={lowRating ? 'amber' : 'neutral'} className="outline-none">
          <p className="font-medium">{t('reviewSummary', { rating })}</p>
          {lowRating && <p className="mt-1">{t('lowRatingWarning')}</p>}
        </Alert>
      )}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap">
        {summary && rating !== null ? (
          <>
            <Button
              ref={sendRef}
              type="button"
              variant="walnut"
              size="xl"
              className="w-full scroll-mb-6 sm:w-auto"
              onClick={() => {
                onSend?.();
                createReview.mutate({ rating, comment: comment.trim() || undefined });
              }}
              disabled={createReview.isPending}
            >
              {t('reviewSummaryConfirm')}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="xl"
              className="w-full sm:w-auto"
              onClick={() => {
                goingBack.current = true;
                setSummary(false);
              }}
              disabled={createReview.isPending}
            >
              {t('reviewSummaryBack')}
            </Button>
          </>
        ) : (
          <Button ref={sendRef} type="button" variant="walnut" size="xl" className="w-full sm:w-auto" onClick={() => setSummary(true)} disabled={rating === null}>
            {t('sendReview')}
          </Button>
        )}
      </div>
      {errorText(createReview) && (
        <p role="alert" className="text-sm text-crimson">
          {errorText(createReview)}
        </p>
      )}
    </div>
  );
}

/** recenzia trimisa: doar de citit (nu se mai poate schimba); `justSent` = tocmai a luat locul formularului de pe pagina */
export function SentReview({ review, justSent = false }: { review: Pick<ReviewDto, 'rating' | 'comment'>; justSent?: boolean }) {
  const t = useTranslations('Fulfillment');
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    // butonul apasat a disparut cu tot cu formular; daca omul a trecut intre timp in alta parte, focusul ramane acolo
    if (justSent && document.activeElement === document.body) title.current?.focus({ preventScroll: true });
  }, [justSent]);
  return (
    <section className="rounded-lg bg-surface-2 px-4 py-3.5 shadow-well">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h2 ref={title} tabIndex={-1} className="text-sm font-semibold outline-none">{t('order.yourReview')}</h2>
        <p className="flex items-center gap-0.5">
          <span className="sr-only">{t('order.reviewStars', { rating: review.rating })}</span>
          {STARS.map((n) => (
            <Star key={n} aria-hidden strokeWidth={1.5} className={cn('size-5', n <= review.rating ? 'fill-brass text-brass' : 'text-muted-foreground')} />
          ))}
        </p>
      </div>
      {review.comment && <p className="mt-2 whitespace-pre-line break-words text-sm text-ink-2">{review.comment}</p>}
      <p className="mt-2 text-ui text-muted-foreground">{t(review.rating <= 2 ? 'reviewPrivateDispute' : 'reviewPrivate')}</p>
    </section>
  );
}
