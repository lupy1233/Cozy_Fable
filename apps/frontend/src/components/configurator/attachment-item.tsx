'use client';

import { attachmentKind, type AttachmentDto } from '@marketplace/shared';
import { FileArchive, FileText, FileWarning, Image as ImageIcon, Loader2, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { cn } from '@/lib/utils';

// Afisarea atasamentelor (feedback PO item 10): statusul de scanare NU se mai
// arata clientului cand fisierul e in regula — apare doar un indicator discret
// cat dureaza scanarea si o EROARE clara daca fisierul e respins (BLOCKED).
// ZIP-urile primesc iconita lor si raman fara preview (invarianta 3.4).

export function AttachmentKindIcon({
  mimeType,
  className,
}: {
  mimeType: string;
  className?: string;
}) {
  const kind = attachmentKind(mimeType);
  const Icon = kind === 'image' ? ImageIcon : kind === 'zip' ? FileArchive : FileText;
  return <Icon className={className ?? 'h-4 w-4'} />;
}

// b5 pas 4: marimea reala — „sub 1 KB” in loc de „0 KB”, MB peste 1 MB.
export function fileSizeLabel(bytes: number, underKb: string): string {
  if (bytes < 1024) return underKb;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// Rand de fisier in listele de upload (pasul Fisiere + schita per camera).
// `name`: textul randului, cand numele fisierului nu e pus de client (poza 3D facuta de aplicatie).
export function AttachmentRow({
  attachment,
  name = attachment.filename,
  onRemove,
}: {
  attachment: AttachmentDto;
  name?: string;
  onRemove?: () => void;
}) {
  const t = useTranslations('Configurator');
  const blocked = attachment.status === 'BLOCKED';
  const scanning = attachment.status === 'PENDING_SCAN' || attachment.status === 'PENDING_UPLOAD';

  return (
    <li className={cn('flex min-h-14 items-center justify-between gap-3 rounded-lg py-1.5 pl-4 pr-1.5', blocked ? 'bg-crimson-soft' : 'bg-surface-2 shadow-well')}>
      <span className="flex min-w-0 items-center gap-3 text-sm">
        {blocked ? (
          <FileWarning aria-hidden className="h-5 w-5 shrink-0 text-crimson" />
        ) : (
          <AttachmentKindIcon mimeType={attachment.mimeType} className="h-5 w-5 shrink-0 text-walnut" />
        )}
        <span className="min-w-0">
          <span className="block truncate font-medium">{name}</span>
          <span className="flex items-center gap-2 text-xs tabular-nums text-muted-foreground">
            <span>{fileSizeLabel(attachment.sizeBytes, t('uploads.sizeUnderKb'))}</span>
            {scanning && (
              <span className="inline-flex items-center gap-1">
                <Loader2 aria-hidden className="h-3 w-3 animate-spin" />
                {t('uploads.scanning')}
              </span>
            )}
          </span>
          {blocked && <span className="mt-0.5 block text-ui text-crimson">{t('uploads.blockedNotice')}</span>}
        </span>
      </span>
      {onRemove && (
        <button type="button" onClick={onRemove} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-walnut-soft hover:text-walnut-deep focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut" aria-label={t('uploads.removeFile', { name })}>
          <X aria-hidden className="h-4 w-4" />
        </button>
      )}
    </li>
  );
}

// Preview compact pentru sumar/detaliu: thumbnail pentru imagini (cand exista
// URL servibil), iconita de tip pentru PDF/ZIP, eroare pentru BLOCKED.
// `named` (paginile clientului): ce nu e poza sta pe un rand lizibil, cu numele intreg si marimea.
export function AttachmentThumb({ attachment, named = false }: { attachment: AttachmentDto; named?: boolean }) {
  const t = useTranslations('Configurator');
  const kind = attachmentKind(attachment.mimeType);
  const blocked = attachment.status === 'BLOCKED';
  const [failedUrl, setFailedUrl] = useState<string>();
  const safeUrl = attachment.status === 'SAFE' ? attachment.downloadUrl : undefined;

  if (named && !(kind === 'image' && safeUrl && failedUrl !== safeUrl)) {
    const scanning = attachment.status === 'PENDING_UPLOAD' || attachment.status === 'PENDING_SCAN';
    const box = cn('flex min-h-14 w-full min-w-0 items-center gap-3 rounded-lg px-4 py-2 text-sm sm:w-auto sm:max-w-xs', blocked ? 'bg-crimson-soft' : 'bg-surface-2 shadow-well');
    const Icon = scanning ? Loader2 : FileWarning;
    const line = (
      <>
        {scanning || blocked ? (
          <Icon aria-hidden className={cn('h-5 w-5 shrink-0', scanning ? 'animate-spin text-walnut motion-reduce:animate-none' : 'text-crimson')} />
        ) : (
          <AttachmentKindIcon mimeType={attachment.mimeType} className="h-5 w-5 shrink-0 text-walnut" />
        )}
        <span className="min-w-0">
          <span className="block truncate font-medium">{attachment.filename}</span>
          <span className={cn('block text-xs tabular-nums', blocked ? 'text-crimson' : 'text-muted-foreground')}>
            {scanning ? t('uploads.scanning') : blocked ? t('uploads.blockedShort') : fileSizeLabel(attachment.sizeBytes, t('uploads.sizeUnderKb'))}
          </span>
        </span>
      </>
    );
    return safeUrl ? (
      <a href={safeUrl} target="_blank" rel="noreferrer" title={attachment.filename} className={cn(box, 'transition-colors hover:bg-walnut-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut')}>
        {line}
      </a>
    ) : (
      <span role={scanning ? 'status' : undefined} title={attachment.filename} className={box}>
        {line}
      </span>
    );
  }

  if (attachment.status === 'PENDING_UPLOAD' || attachment.status === 'PENDING_SCAN') {
    return <span role="status" aria-label={`${attachment.filename}: ${t('uploads.scanning')}`} className="flex h-16 w-16 flex-col items-center justify-center gap-1 rounded-md border border-border bg-surface-2 px-1 text-center text-micro text-muted-foreground">
      <Loader2 aria-hidden className="h-5 w-5 animate-spin" />{t('uploads.scanning')}
    </span>;
  }

  if (blocked) {
    return (
      <span
        title={attachment.filename}
        className="flex h-16 w-16 flex-col items-center justify-center gap-1 rounded-md border border-crimson/40 bg-crimson/5 text-crimson"
      >
        <FileWarning className="h-5 w-5" />
        <span className="px-1 text-center text-micro font-medium leading-tight">
          {t('uploads.blockedShort')}
        </span>
      </span>
    );
  }

  if (kind === 'image' && safeUrl && failedUrl !== safeUrl) {
    const img = (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={safeUrl}
        onError={() => setFailedUrl(safeUrl)}
        alt={attachment.filename}
        loading="lazy"
        className={cn('border border-border object-cover', named ? 'h-20 w-20 rounded-lg' : 'h-16 w-16 rounded-md')}
      />
    );
    return (
      <a
        href={safeUrl}
        target="_blank"
        rel="noreferrer"
        title={attachment.filename}
        className="transition-opacity hover:opacity-85"
      >
        {img}
      </a>
    );
  }

  const body = (
    <span
      title={attachment.filename}
      className="flex h-16 w-16 flex-col items-center justify-center gap-1 rounded-md border border-border bg-surface-2 text-muted-foreground"
    >
      <AttachmentKindIcon mimeType={attachment.mimeType} className="h-5 w-5" />
      <span className="w-full truncate px-1 text-center font-mono text-micro">
        {attachment.filename.replace(/^(.{8}).+(\.[^.]+)$/, '$1…$2')}
      </span>
    </span>
  );
  return safeUrl ? (
    <a
      href={safeUrl}
      target="_blank"
      rel="noreferrer"
      className="transition-opacity hover:opacity-85"
    >
      {body}
    </a>
  ) : (
    body
  );
}
