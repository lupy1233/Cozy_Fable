import { checkAttachmentFile } from '@marketplace/shared';
import { rejection, type RejectedUpload, type UploadRejectReason } from './attachment-reject';

export * from './attachment-reject';

// Verificarea locala per fisier (tip cu extensie, gol, 25 MB) — aceleasi limite ca serverul.
export function localRejectReason(file: File): UploadRejectReason | null {
  const check = checkAttachmentFile(file);
  return check.ok ? null : check.reason;
}

// Imparte fisierele in acceptate / refuzate; peste locurile ramase → LIMIT.
export function splitFiles(
  files: readonly File[],
  slotsLeft: number,
): { accepted: File[]; rejected: RejectedUpload[] } {
  const accepted: File[] = [];
  const rejected: RejectedUpload[] = [];
  for (const file of files) {
    const reason = localRejectReason(file);
    if (reason) rejected.push(rejection(file, reason));
    else if (accepted.length >= slotsLeft) rejected.push(rejection(file, 'LIMIT'));
    else accepted.push(file);
  }
  return { accepted, rejected };
}
