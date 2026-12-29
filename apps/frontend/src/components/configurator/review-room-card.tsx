'use client';

import { summarizeAnswers, type AttachmentDto } from '@marketplace/shared';
import { Check, ChevronDown, Loader2, Pencil, Wrench } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useConfiguratorStore, type RoomInstance } from '@/stores/configurator-store';
import { AttachmentThumb } from './attachment-item';
import { RoomAnswerSummary } from './room-answer-summary';
import { RoomThumb } from './room-thumb';
import { buildSummaryRows } from './summary-rows';
import type { ReviewSnapshot } from './snapshot3d-sync';

// Problema care blocheaza publicarea camerei (validarea locala sau raspunsul
// serverului): eticheta pasului, daca exista, + textul problemei.
export interface ReviewRoomIssue {
  stepLabel?: string;
  problem: string;
}

// Textul pentru client vine din raspunsurile localizate, nu din denumirile de firma derivate.
// d4 (PO d4-1): miniatura imaginii 3D a piesei — clientul vede exact ce primesc firmele.
// Daca imaginea nu se poate face, cardul o spune; publicarea merge mai departe fara ea.
function PieceSnapshot({ snapshot, roomLabel }: { snapshot: ReviewSnapshot; roomLabel: string }) {
  const t = useTranslations('Configurator');
  const [broken, setBroken] = useState<string>();
  if (snapshot.status === 'ready' && broken !== snapshot.src) {
    return <figure className="mt-4 flex flex-col gap-2" data-review-room-snapshot="ready">
      {/* fundalul scenei 3D (piece-canvas): imaginea are orice proportie, iar rama o continua fara o margine vizibila */}
      <span className="photo-frame relative block aspect-[4/3] max-h-80 w-full overflow-hidden rounded-lg" style={{ backgroundColor: '#f7f3ec' }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={snapshot.src}
          alt={t('review.snapshot3d.alt', { room: roomLabel })}
          onError={() => setBroken(snapshot.src)}
          className="absolute inset-0 h-full w-full object-contain"
        />
      </span>
      <figcaption className="text-ui text-muted-foreground">{t('review.snapshot3d.caption')}</figcaption>
    </figure>;
  }
  if (snapshot.status === 'working') {
    return <p role="status" className="mt-3 flex items-center gap-2 text-ui text-muted-foreground" data-review-room-snapshot="working">
      <Loader2 aria-hidden className="h-4 w-4 animate-spin text-walnut" />{t('review.snapshot3d.working')}
    </p>;
  }
  return <p className="mt-3 text-ui text-muted-foreground" data-review-room-snapshot="failed">{t('review.snapshot3d.failed')}</p>;
}

export function ReviewRoomCard({ room, index, attachments, designHelp, onEdit, issue, onFix, snapshot3d }: {
  room: RoomInstance;
  // a cata camera de acelasi fel e („Dormitor 2”); lipsa = e singura
  index?: number;
  attachments: AttachmentDto[];
  designHelp: boolean;
  onEdit: () => void;
  issue?: ReviewRoomIssue | null;
  // "Completeaza": redeschide camera la pasul problema (implicit = onEdit)
  onFix?: () => void;
  // d4: imaginea 3D a piesei (doar piesele configurate 3D)
  snapshot3d?: ReviewSnapshot | null;
}) {
  const t = useTranslations('Configurator');
  const locale = useLocale();
  // b10 / c4: dimensiunile in unitatea aleasa de client in formular
  const unit = useConfiguratorStore((s) => s.dimensionUnit);
  const entries = useMemo(() => {
    try {
      return summarizeAnswers(room.roomType, room.answers, room.flowVersion);
    } catch {
      return [];
    }
  }, [room]);
  // b10: lista scurta = randurile 'main'; "Vezi toate" adauga doar randurile 'extra'
  const hasExtra = useMemo(
    () => buildSummaryRows(room, t, { unit, locale }).some((row) => row.importance === 'extra'),
    [room, t, unit, locale],
  );
  const fileIds = new Set(entries.filter((entry) => entry.kind === 'files').flatMap((entry) => {
    const value = room.answers[entry.stepId];
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
  }));
  const files = attachments.filter((attachment) => fileIds.has(attachment.id));
  const roomLabel = t(`rooms.type.${room.roomType}`);
  const showIssue = issue != null && !designHelp;
  return <section className="rounded-xl border border-border bg-surface p-5 shadow-sm sm:p-6">
    <div className="flex items-center gap-3.5">
      <RoomThumb roomType={room.roomType} className="sm:size-16" />
      <div className="min-w-0 flex-1">
        {/* numarul sta langa titlu, nu in el: numele titlului ramane exact camera */}
        <div className="flex items-baseline gap-1.5">
          <h2 className="heading-card">{roomLabel}</h2>
          {index !== undefined && <span aria-hidden className="heading-card">{index}</span>}
        </div>
        {/* starea camerei: salvie = completa, alama = mai e ceva de completat */}
        {!designHelp && (showIssue
          ? <span className="text-ui font-medium text-brass-ink">{t('review.roomIncomplete')}</span>
          : <span className="inline-flex items-center gap-1.5 text-ui font-medium text-sage-ink"><Check aria-hidden className="h-3.5 w-3.5" strokeWidth={2.5} />{t('review.roomComplete')}</span>)}
      </div>
      {!designHelp && <Button type="button" variant="outline" size="lg" className="shrink-0 px-4" onClick={onEdit} aria-label={t('review.rooms.edit', { room: roomLabel })}>
        <Pencil aria-hidden />{t('review.edit')}
      </Button>}
    </div>
    {showIssue && <div className="mt-4 flex flex-col items-start gap-3 rounded-lg bg-amber-soft px-4 py-3">
      <p className="text-sm text-ink-2" data-review-room-issue>
        {issue.stepLabel ? t('review.issueRoomStep', { room: roomLabel, step: issue.stepLabel, problem: issue.problem }) : issue.problem}
      </p>
      <Button type="button" variant="outline" size="lg" onClick={onFix ?? onEdit} aria-label={t('review.fixRoom', { room: roomLabel })}>
        <Wrench aria-hidden />{t('review.fix')}
      </Button>
    </div>}
    {/* b8: camera bifata "am nevoie de ajutor" pleaca doar cu tipul si fisierele ei */}
    {designHelp ? <>
      <p className="mt-3 text-sm text-ink-2" data-review-room-design-help>{t('review.designHelpRoomNote')}</p>
      {files.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{files.map((attachment) => <AttachmentThumb key={attachment.id} attachment={attachment} named />)}</div>}
    </> : <>
      {snapshot3d && <PieceSnapshot snapshot={snapshot3d} roomLabel={roomLabel} />}
      <div className="mt-3" data-review-room-preview={room.roomType}>
        {entries.length > 0 && <RoomAnswerSummary roomType={room.roomType} answers={room.answers} flowVersion={room.flowVersion} only="main" unit={unit} hideFilePreviews />}
      </div>
      {files.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{files.map((attachment) => <AttachmentThumb key={attachment.id} attachment={attachment} named />)}</div>}
      {hasExtra && <details className="group mt-1 border-t border-border pt-1" data-review-room-more>
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded text-sm font-medium text-walnut focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut [&::-webkit-details-marker]:hidden">
          {t('review.rooms.allAnswers')}<ChevronDown aria-hidden className="h-4 w-4 transition-transform group-open:rotate-180" />
        </summary>
        <RoomAnswerSummary roomType={room.roomType} answers={room.answers} flowVersion={room.flowVersion} attachments={attachments} only="extra" unit={unit} hideFilePreviews />
      </details>}
    </>}
  </section>;
}
