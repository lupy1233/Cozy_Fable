import { BadRequestException, HttpException, HttpStatus } from '@nestjs/common';
import { PLATFORM_ROLES } from '@marketplace/pricing';
import { ERROR_CODES, recipeInputSchema, type RecipeInput } from '@marketplace/shared';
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

// If-Match la regulile firmei: `updatedAt` din GET /quoting/rules, cu sau fara ghilimele / W/; "none" = la citire firma nu avea reguli
// salvate (null). Lipsa (undefined) = fara verificare, castiga ultima salvare; un PUT care inlocuieste raspunsurile (`production`) il cere.
export function parseRulesIfMatch(header: string | undefined): string | null | undefined {
  if (header === undefined || header === '') return undefined;
  const m = /^(?:W\/)?"?(none|\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)"?$/.exec(header.trim());
  if (!m) throw new BadRequestException({ code: ERROR_CODES.VALIDATION_ERROR, message: 'If-Match must be the updatedAt of the rules, or "none"' });
  return m[1] === 'none' ? null : m[1];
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

// recipe-cap-warning-amplification-oom (OR-3 runda 5): fiecare linie de reteta trimite la un rol pe care motorul il poate
// pune in pret (PLATFORM_ROLES). Un rol necunoscut nu pune nimic si avertiza o data pe linie si pe eveniment, la fiecare
// corp. Folosit de firma (PUT /quoting/catalog/recipes) si de Admin (retetele platformei).
// unknown-role-check-accepts-cant-roles-never-priced (runda 6): rolurile de cant (EDGE_BAND_*) sunt in PLATFORM_ROLES, dar
// cantul se pune in pret din metri liniari, nu din retete: o linie pe ele nu ar intra niciodata in pret (sau, cu un articol
// suprascris dintr-o alta lista, ar intra pe lista gresita). Niciuna dintre retetele platformei nu le foloseste.
// OR-P: la fel produsele cumparate (PRODUCT_*, lista „produse”): intra in pret ca linie a corpului-produs, nu din retete
const RECIPE_ROLES: readonly string[] = Object.keys(PLATFORM_ROLES).filter((r) => PLATFORM_ROLES[r].list !== 'cant' && PLATFORM_ROLES[r].list !== 'produse');
const RECIPE_ROLE_SET: ReadonlySet<string> = new Set(RECIPE_ROLES);
export function recipeInputOrBadRequest(raw: unknown): RecipeInput {
  const input = zodOrBadRequest(recipeInputSchema, raw, 'recipe');
  const i = input.lines.findIndex((l) => !RECIPE_ROLE_SET.has(l.componentRole));
  if (i >= 0) {
    throw new BadRequestException({
      code: ERROR_CODES.VALIDATION_ERROR,
      message: `Unknown recipe role ${input.lines[i].componentRole}`,
      details: { field: `lines.${i}.componentRole`, reason: 'UNKNOWN_ROLE', allowed: [...RECIPE_ROLES] },
    });
  }
  return input;
}
