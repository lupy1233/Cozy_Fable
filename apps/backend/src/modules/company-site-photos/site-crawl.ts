import type { CompanySiteFailure } from '@marketplace/shared';
import { detectImageMime, imageDimensions } from '../uploads/image-sanitizer';
import { SiteFetchError, type SiteFetcher, type SiteFetchResult } from './site-fetch';
import { extractPageLinks, imageKey, siteOf } from './site-html';

// D-E15-3: limitele unei cautari. Se citeste pe rand (o singura conexiune odata), ca sa nu incarcam site-ul firmei.
export const SITE_CRAWL_LIMITS = {
  pages: 10, // in afara de pagina data
  imageRequests: 100,
  newPhotos: 40,
  htmlBytes: 2 * 1024 * 1024,
  imageBytes: 10 * 1024 * 1024,
  totalImageBytes: 150 * 1024 * 1024,
  requestTimeoutMs: 15_000,
  totalTimeoutMs: 4 * 60_000,
  minWidth: 600,
  minHeight: 400,
} as const;

export class SiteCrawlError extends Error {
  constructor(public readonly failure: CompanySiteFailure) {
    super(`Company site not readable (${failure})`);
  }
}

export interface FoundImage {
  url: string;
  bytes: Buffer;
  mimeType: string;
}

async function readPage(fetcher: SiteFetcher, url: string, site: string, signal: AbortSignal): Promise<SiteFetchResult> {
  const page = await fetcher.get(url, {
    maxBytes: SITE_CRAWL_LIMITS.htmlBytes,
    timeoutMs: SITE_CRAWL_LIMITS.requestTimeoutMs,
    accept: 'text/html,application/xhtml+xml',
    signal,
  });
  // acordul e pentru site-ul scris de firma: o pagina mutata pe alt domeniu nu se citeste
  if (siteOf(new URL(page.url).hostname) !== site) throw new SiteCrawlError('OTHER_SITE');
  if (!/^(?:text\/html|application\/xhtml\+xml)\b/.test(page.contentType)) throw new SiteCrawlError('NOT_A_PAGE');
  return page;
}

async function readHome(fetcher: SiteFetcher, websiteUrl: string, site: string, signal: AbortSignal): Promise<SiteFetchResult> {
  try {
    try {
      return await readPage(fetcher, websiteUrl, site, signal);
    } catch (error) {
      // adresa scrisa fara „http” se incearca intai pe https; un site vechi poate raspunde doar pe http
      if (!websiteUrl.startsWith('https:') || !(error instanceof SiteFetchError) || error.reason !== 'UNREACHABLE') throw error;
      return await readPage(fetcher, websiteUrl.replace(/^https:/, 'http:'), site, signal);
    }
  } catch (error) {
    if (error instanceof SiteFetchError) {
      throw new SiteCrawlError(error.reason === 'BLOCKED_ADDRESS' ? 'BLOCKED_ADDRESS' : 'UNREACHABLE');
    }
    throw error;
  }
}

/**
 * Pozele mari de pe site, pe rand (cel care cere hotaraste cand se opreste). Pagina data trebuie sa se poata citi
 * (altfel SiteCrawlError); o pagina sau o poza care nu merge mai departe se sare.
 * `known` = cheile (imageKey) deja aduse, care nu se mai descarca.
 */
export async function* crawlSite(
  fetcher: SiteFetcher,
  websiteUrl: string,
  known: ReadonlySet<string>,
  signal: AbortSignal,
): AsyncGenerator<FoundImage> {
  const site = siteOf(new URL(websiteUrl).hostname);
  const home = await readHome(fetcher, websiteUrl, site, signal);
  const first = extractPageLinks(home.body.toString('utf8'), home.url);

  const images: string[] = [];
  // un Set pastreaza ordinea si sare peste adresele deja puse la rand; paginile gasite pe drum se adauga la coada
  const queue = new Set(first.pages);
  const visited = new Set([home.url, websiteUrl]);
  let read = 0;
  for (const url of queue) {
    if (read >= SITE_CRAWL_LIMITS.pages || signal.aborted) break;
    if (visited.has(url)) continue;
    visited.add(url);
    read += 1;
    try {
      const page = await readPage(fetcher, url, site, signal);
      visited.add(page.url);
      const links = extractPageLinks(page.body.toString('utf8'), page.url);
      images.push(...links.images);
      for (const next of links.pages) if (queue.size < 500) queue.add(next);
    } catch (error) {
      if (!(error instanceof SiteFetchError) && !(error instanceof SiteCrawlError)) throw error;
    }
  }
  // intai paginile de portofoliu, apoi pagina data (bannere)
  images.push(...first.images);

  // o miniatura respinsa nu opreste varianta mare, gasita pe alta pagina: cheia se retine doar la poza buna
  const taken = new Set(known);
  const tried = new Set<string>();
  let requests = 0;
  let bytes = 0;
  for (const url of images) {
    if (signal.aborted || requests >= SITE_CRAWL_LIMITS.imageRequests || bytes >= SITE_CRAWL_LIMITS.totalImageBytes) return;
    const key = imageKey(new URL(url));
    if (taken.has(key) || tried.has(url)) continue;
    tried.add(url);
    requests += 1;
    let body: Buffer;
    try {
      const result = await fetcher.get(url, {
        maxBytes: SITE_CRAWL_LIMITS.imageBytes,
        timeoutMs: SITE_CRAWL_LIMITS.requestTimeoutMs,
        accept: 'image/webp,image/jpeg,image/png',
        signal,
      });
      body = result.body;
    } catch (error) {
      if (error instanceof SiteFetchError) continue;
      throw error;
    }
    bytes += body.length;
    // tipul se ia din continut, nu din ce spune site-ul
    const mimeType = detectImageMime(body);
    if (!mimeType) continue;
    const size = await imageDimensions(body);
    if (!size || size.width < SITE_CRAWL_LIMITS.minWidth || size.height < SITE_CRAWL_LIMITS.minHeight) continue;
    taken.add(key);
    yield { url, bytes: body, mimeType };
  }
}
