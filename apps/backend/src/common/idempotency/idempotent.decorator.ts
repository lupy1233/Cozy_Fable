import { SetMetadata } from '@nestjs/common';

export const IDEMPOTENT_KEY = 'isIdempotent';

// Marcheaza un POST critic ca necesitand header Idempotency-Key (invarianta 3.2).
// IdempotencyInterceptor preia cheia, deduplica 24h si returneaza raspunsul cached.
// keepResponse: false (OR-5, citirea AI): rezultatul nu se pastreaza in idempotency_keys (doar chitanta); o reluare cu
// aceeasi cheie primeste 409, nu raspunsul — continutul trimis / primit de la AI nu se stocheaza (docs/19 §3.11).
export interface IdempotentOptions {
  transactional?: boolean;
  keepResponse?: boolean;
}
export const Idempotent = (options?: IdempotentOptions) => SetMetadata(IDEMPOTENT_KEY, options ?? true);
