import { BadRequestException, HttpException, HttpStatus } from '@nestjs/common';
import { ERROR_CODES } from '@marketplace/shared';
import type { ZodType, ZodTypeDef } from 'zod';

// Invarianta 3.3: ziua de azi in calendarul Bucurestiului (motorul nu citeste ceasul: primeste data).
export function bucharestToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

// If-Match: revizia ciornei, cu sau fara ghilimele / W/ (ETag slab). Lipsa → 428.
export function parseIfMatch(header: string | undefined): number {
  if (header === undefined || header === '') {
    throw new HttpException(
      { code: ERROR_CODES.VALIDATION_ERROR, message: 'If-Match header (draft revision) is required' },
      HttpStatus.PRECONDITION_REQUIRED,
    );
  }
  const m = /^(?:W\/)?"?(\d{1,9})"?$/.exec(header.trim());
  if (!m) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_ERROR, message: 'If-Match must be the draft revision number' });
  return Number(m[1]);
}

// class-validator nu coboara in JSON: corpurile JSON se valideaza cu schemele zod din shared (ca la studio).
export function zodOrBadRequest<T>(schema: ZodType<T, ZodTypeDef, unknown>, raw: unknown, what: string, code: string = ERROR_CODES.VALIDATION_ERROR): T {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new BadRequestException({
      code,
      message: `Invalid ${what}`,
      details: { issues: parsed.error.issues.slice(0, 20).map((i) => ({ path: i.path.join('.'), message: i.message })) },
    });
  }
  return parsed.data;
}
