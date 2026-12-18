// D-E15-3: ce poze si ce pagini se vad intr-o pagina HTML a firmei. Rezultatul sunt doar ADRESE candidate: textul paginii
// nu se pastreaza si nu se afiseaza, iar fiecare adresa trece separat prin verificarile din site-fetch.ts.
// Fara biblioteca de HTML: expresiile de mai jos au lungime marginita si nu se intorc peste text (timp liniar).

const TAG = /<(img|source|a|meta|base)\b([^<>]{0,8000})>/gi;
const ATTRIBUTE = /(?<![\w:-])([a-z][\w:-]{0,40})\s{0,20}=\s{0,20}(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;
const IMAGE_PATH = /\.(?:jpe?g|png|webp)$/i;
const OTHER_FILE = /\.(?:pdf|zip|rar|docx?|xlsx?|mp4|webm|mov|mp3|svg|gif|css|js|json|xml|ico|avif)$/i;
// elemente de pagina, nu lucrari
const DECORATION = /(?:^|[-_./])(?:logo|sigla|icons?|favicon|sprite|avatar|placeholder|spinner|loader|flag|anpc|sol|visa|mastercard)(?:[-_./\d]|$)/i;
const WORK_PAGE = /portofoliu|portfolio|proiect|project|lucrar|galeri|gallery|realizar|mobil|bucatar|dressing|living|dormitor/i;

const ENTITIES: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' };
function decodeEntities(text: string): string {
  return text.replace(/&(?:#(\d{1,6})|#x([0-9a-f]{1,5})|(amp|quot|apos|lt|gt));/gi, (_m, dec, hex, name) => {
    if (name) return ENTITIES[String(name).toLowerCase()];
    const code = dec ? Number(dec) : parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}

function attributes(source: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of source.matchAll(ATTRIBUTE)) {
    const name = m[1].toLowerCase();
    if (!out.has(name)) out.set(name, decodeEntities(m[2] ?? m[3] ?? m[4] ?? '').trim());
  }
  return out;
}

// srcset: varianta cea mai mare („poza-1600.jpg 1600w”)
function largestFromSrcset(srcset: string | undefined): string | null {
  if (!srcset) return null;
  let best: { url: string; size: number } | null = null;
  for (const part of srcset.split(/,\s+/).slice(0, 50)) {
    const [url, descriptor] = part.trim().split(/\s+/);
    const size = Number.parseFloat(descriptor ?? '1') || 1;
    if (url && (!best || size > best.size)) best = { url, size };
  }
  return best?.url ?? null;
}

function resolveUrl(raw: string | null | undefined, base: string): URL | null {
  if (!raw || raw.length > 2000 || /^(?:data|blob|javascript|mailto|tel):/i.test(raw)) return null;
  try {
    const url = new URL(raw, base);
    url.hash = '';
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

// aceeasi poza la alta marime (WordPress: poza-300x200.jpg, ?w=300) = o singura propunere. Cand poza e aleasa prin
// parametri (/_next/image?url=…, poza.php?id=7), parametrii raman in cheie, fara cei de marime.
const SIZE_PARAMS = ['w', 'h', 'q', 'width', 'height', 'quality'];
export function imageKey(url: URL): string {
  const path = `${siteOf(url.hostname)}${url.pathname.replace(/-\d{2,5}x\d{2,5}(?=\.\w+$)/, '').toLowerCase()}`;
  if (IMAGE_PATH.test(url.pathname)) return path;
  const params = new URLSearchParams(url.search);
  for (const name of SIZE_PARAMS) params.delete(name);
  return `${path}?${params.toString()}`;
}

export function siteOf(hostname: string): string {
  return hostname.toLowerCase().replace(/^www\./, '');
}

export interface PageLinks {
  images: string[];
  pages: string[];
}

export function extractPageLinks(html: string, pageUrl: string): PageLinks {
  const images = new Map<string, { url: string; rank: number }>();
  const pages = new Map<string, { url: string; work: boolean }>();
  let base = pageUrl;
  const site = siteOf(new URL(pageUrl).hostname);

  const addImage = (url: URL | null, rank: number) => {
    if (!url || DECORATION.test(decodeURIComponentSafe(url.pathname)) || OTHER_FILE.test(url.pathname)) return;
    const key = imageKey(url);
    const known = images.get(key);
    if (!known) images.set(key, { url: url.href, rank });
    // pastram locul din pagina, dar adresa variantei mai mari
    else if (rank > known.rank) images.set(key, { url: url.href, rank });
  };

  for (const m of html.matchAll(TAG)) {
    const tag = m[1].toLowerCase();
    const attrs = attributes(m[2]);
    if (tag === 'base') {
      base = resolveUrl(attrs.get('href'), pageUrl)?.href ?? base;
    } else if (tag === 'meta') {
      if (attrs.get('property') === 'og:image') addImage(resolveUrl(attrs.get('content'), base), 1);
    } else if (tag === 'a') {
      const url = resolveUrl(attrs.get('href'), base);
      if (!url) continue;
      // legatura catre poza mare (galerii de tip lightbox)
      if (IMAGE_PATH.test(url.pathname)) addImage(url, 4);
      else if (siteOf(url.hostname) === site && !OTHER_FILE.test(url.pathname)) {
        const key = `${url.pathname.replace(/\/+$/, '')}${url.search}`;
        if (!pages.has(key)) pages.set(key, { url: url.href, work: WORK_PAGE.test(decodeURIComponentSafe(url.pathname)) });
      }
    } else {
      const set = largestFromSrcset(attrs.get('srcset') ?? attrs.get('data-srcset') ?? attrs.get('data-lazy-srcset'));
      addImage(resolveUrl(set, base), 3);
      if (tag === 'img') {
        addImage(resolveUrl(attrs.get('data-src') ?? attrs.get('data-lazy-src') ?? attrs.get('data-original'), base), 2);
        addImage(resolveUrl(attrs.get('src'), base), 1);
      }
    }
  }

  const ordered = [...pages.values()];
  return {
    images: [...images.values()].map((i) => i.url),
    // intai paginile care par portofoliu
    pages: [...ordered.filter((p) => p.work), ...ordered.filter((p) => !p.work)].map((p) => p.url),
  };
}

function decodeURIComponentSafe(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}
