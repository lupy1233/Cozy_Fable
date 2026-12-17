import { describe, expect, it } from 'vitest';
import { ApiError } from '@/lib/api';
import en from '../../../../messages/en.json';
import ro from '../../../../messages/ro.json';
import { inspirationReviewErrorKey } from './review-error';

// revizia PL-3: aprobarea pe o versiune veche (409) si poza blocata a firmei au text propriu, in RO si EN
describe('inspirationReviewErrorKey', () => {
  it('mapeaza codurile pe cheile AdminInspiration; restul → mesajul general', () => {
    expect(inspirationReviewErrorKey(new ApiError('CONCURRENT_MODIFICATION', 409, 'x'))).toBe('review.changed');
    expect(inspirationReviewErrorKey(new ApiError('INSPIRATION_COMPANY_PHOTO_LOCKED', 409, 'x'))).toBe('review.locked');
    expect(inspirationReviewErrorKey(new ApiError('VALIDATION_ERROR', 400, 'x'))).toBe('actionError');
    expect(inspirationReviewErrorKey(new Error('retea'))).toBe('actionError');
    expect(inspirationReviewErrorKey(undefined)).toBe('actionError');
  });

  it('cheile exista in ambele limbi', () => {
    for (const msgs of [ro, en]) {
      const a = msgs.AdminInspiration as unknown as { actionError: string; review: { changed: string; locked: string } };
      expect(a.actionError).toBeTruthy();
      expect(a.review.changed).toBeTruthy();
      expect(a.review.locked).toBeTruthy();
    }
  });
});
