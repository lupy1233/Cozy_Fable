/* Erorile de intrare ale motorului: intr-un fisier separat ca sa le poata arunca si motorul v2 (engine.js),
   fara import circular prin index.ts. Backendul le transforma in 400 VALIDATION_ERROR, cu codul in details.pricing.
   Aceeasi lista e in @marketplace/shared (PRICING_INPUT_ERROR_CODES), pentru frontend; un test din backend le compara. */
export const PRICING_ERROR_CODES = [
  'TODAY_REQUIRED',
  'NEGATIVE_DISCOUNT',
  'INVALID_DISCOUNT',
  'INSTALL_METHOD_CONFLICT',
  /* OR-3: catalogul firmei nu are nicio placa pentru corpuri (firma noua, catalog gol) */
  'NO_SHEET_MATERIAL',
  /* OR-3 runda 2: prea multe piese pentru nesting intr-un singur calcul (MAX_NESTED_PIECES) */
  'TOO_MANY_PIECES',
  /* OR-3 runda 3: usi / sertare / polite peste limita pe corp (MAX_CABINET_COUNT) */
  'CABINET_COUNT_TOO_LARGE',
  /* OR-3 runda 4: doua camere cu acelasi id (corpurile s-ar calcula si costurile s-ar aduna o data pe fiecare intrare) */
  'DUPLICATE_ROOM_ID',
  /* OR-3 runda 5: retetele rezolvate au peste MAX_RECIPE_LINES de linii (fiecare corp le parcurge pe toate) */
  'TOO_MANY_RECIPE_LINES',
] as const;
export type PricingErrorCode = (typeof PRICING_ERROR_CODES)[number];

export class PricingInputError extends Error {
  readonly code: PricingErrorCode;

  constructor(code: PricingErrorCode, message: string) {
    super(message);
    this.name = 'PricingInputError';
    this.code = code;
  }
}
