// Cursul de referinta BNR (fluxul zilnic nbrfxrates.xml). Forma verificata pe fluxul real
// (2026-12-10):
//   <Cube date="2026-12-09"> ... <Rate currency="EUR">5.3494</Rate>
//   <Rate currency="HUF" multiplier="100">1.4520</Rate> ... </Cube>
// Valoarea = lei pentru `multiplier` unitati (implicit 1). Citim doar euro, cu un parser ingust:
// fara dependinta de XML si fara sa interpretam altceva din document.

export interface BnrEurRate {
  /** lei pentru 1 EUR, cum il publica BNR (4 zecimale) */
  rate: number;
  /** data cursului (atributul Cube@date), YYYY-MM-DD */
  date: string;
}

// Limite de bun-simt: in afara lor valoarea nu e un curs euro–leu, ci un flux stricat.
export const EUR_RON_RATE_MIN = 1;
export const EUR_RON_RATE_MAX = 20;

export function isPlausibleEurRonRate(rate: number): boolean {
  return Number.isFinite(rate) && rate >= EUR_RON_RATE_MIN && rate <= EUR_RON_RATE_MAX;
}

// Fluxul real are ~2 KB; orice e mult peste nu e fluxul BNR.
export const BNR_FEED_MAX_CHARS = 200_000;

function isRealDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

/** Cursul EUR din fluxul BNR sau null daca documentul nu are forma asteptata. */
export function parseBnrEurRate(xml: string): BnrEurRate | null {
  if (typeof xml !== 'string' || xml.length === 0 || xml.length > BNR_FEED_MAX_CHARS) return null;
  // Fluxul zilnic are un singur Cube; daca ar fi mai multe, il luam pe cel cu data cea mai noua.
  let best: BnrEurRate | null = null;
  const cubes = xml.matchAll(/<Cube\s+date="(\d{4}-\d{2}-\d{2})"\s*>([\s\S]*?)<\/Cube>/g);
  for (const [, date, body] of cubes) {
    if (!isRealDate(date)) continue;
    const eur = body.match(/<Rate\s+currency="EUR"(?:\s+multiplier="(\d{1,6})")?\s*>\s*(\d{1,6}(?:\.\d{1,8})?)\s*<\/Rate>/);
    if (!eur) continue;
    const multiplier = eur[1] ? Number(eur[1]) : 1;
    if (!Number.isFinite(multiplier) || multiplier <= 0) continue;
    const rate = Math.round((Number(eur[2]) / multiplier) * 10_000) / 10_000;
    if (!isPlausibleEurRonRate(rate)) continue;
    if (!best || date > best.date) best = { rate, date };
  }
  return best;
}
