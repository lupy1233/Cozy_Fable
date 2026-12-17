import { ApiError } from '@/lib/api';

// PL-3: textul erorii la aprobare / respingere / modificare, dupa cod (cheile din AdminInspiration)
export function inspirationReviewErrorKey(err: unknown): 'review.changed' | 'review.locked' | 'actionError' {
  if (err instanceof ApiError && err.code === 'CONCURRENT_MODIFICATION') return 'review.changed';
  if (err instanceof ApiError && err.code === 'INSPIRATION_COMPANY_PHOTO_LOCKED') return 'review.locked';
  return 'actionError';
}
