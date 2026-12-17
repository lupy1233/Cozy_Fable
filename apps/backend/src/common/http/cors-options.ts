import type { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface';

// Optiunile CORS ale API-ului (main.ts), separate ca sa poata fi testate.
// OR-4: `Retry-After` e expus, ca frontendul (alt origin in dezvoltare) sa respecte asteptarea la 429
// (calculul pe server al ofertarii, limita pe membru); fara expunere, browserul ascunde antetul de JS.
export const CORS_EXPOSED_HEADERS = ['Retry-After'];

export function corsOptions(allowedOrigins: ReadonlySet<string>): CorsOptions {
  return {
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.has(origin)) callback(null, true);
      else callback(new Error('CORS origin denied'));
    },
    credentials: true,
    exposedHeaders: CORS_EXPOSED_HEADERS,
  };
}
