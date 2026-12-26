import type { CutMark } from '@/lib/quoting/production-model';

// docs/23 — piesele care nu se taie asa cum sunt desenate, marcate pe placa: hasura sub text si un semn in colt, deci nu doar
// culoarea. Desenul vine gata din @marketplace/pricing; semnele se pun intre dreptunghiul si textul fiecarei piese (testul
// cade daca motorul schimba forma piesei).

const PIECE = /(<g data-part="([^"]*)"><title>[^<]*<\/title><rect x="(-?[\d.]+)" y="(-?[\d.]+)" width="([\d.]+)" height="([\d.]+)"[^>]*\/>)((?:<text [^>]*>[^<]*<\/text>)*)/g;
const TEXT = /<text x="(-?[\d.]+)" y="(-?[\d.]+)" font-size="([\d.]+)"([^>]*)>([^<]*)<\/text>/g;
const INK: Record<CutMark, string> = { ERROR: 'hsl(var(--crimson))', WARN: 'hsl(var(--amber))' };
const PAPER = 'hsl(var(--card))';
const n = (x: number): string => String(Math.round(x * 100) / 100);

// eroarea are hasura in doua directii, cealalta doar intr-una
function hatch(id: string, mark: CutMark, px: number): string {
  const step = n(8 * px);
  const line = (d: string) => `<path d="${d}" fill="none" stroke="${INK[mark]}" stroke-width="${n(1.6 * px)}" stroke-opacity="0.5"/>`;
  return `<pattern id="${id}" width="${step}" height="${step}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">${line(`M0 0V${step}`)}${mark === 'ERROR' ? line(`M0 0H${step}`) : ''}</pattern>`;
}

// semnele paginii (cerc cu x, triunghi cu !), desenate pe 16 × 16 pixeli de ecran
const SIGN: Record<CutMark, string> = {
  ERROR: `<circle cx="8" cy="8" r="6.8" fill="${INK.ERROR}" stroke="${PAPER}" stroke-width="1.2"/><path d="M5.6 5.6l4.8 4.8M10.4 5.6l-4.8 4.8" stroke="${PAPER}" stroke-width="1.7" stroke-linecap="round"/>`,
  WARN: `<path d="M8 1.4L15.2 14.4H0.8Z" fill="${INK.WARN}" stroke="${PAPER}" stroke-width="1.2" stroke-linejoin="round"/><path d="M8 6v4M8 12.2v0.1" stroke="${PAPER}" stroke-width="1.7" stroke-linecap="round"/>`,
};

/** marimea semnului, in pixeli de ecran: sta in coltul din stanga sus, langa codul scris in mijloc, niciodata peste el
    (latimea textului e socotita ca in motor); 0 = nu are loc, ramane hasura */
function signSize(texts: string, x: number, y: number, w: number, h: number, px: number): number {
  let left = w;
  let top = h;
  for (const [, tx, ty, font, rest, words] of texts.matchAll(TEXT)) {
    const long = words.length * Number(font) * 0.29;
    const tall = Number(font) * 0.55;
    const turned = rest.includes('rotate(');
    left = Math.min(left, Number(tx) - x - (turned ? tall : long));
    top = Math.min(top, Number(ty) - y - (turned ? long : tall));
  }
  return [16, 11, 9].find((s) => (s + 3) * px <= Math.max(left, top) && (s + 4) * px <= Math.min(w, h)) ?? 0;
}

/** `px` = cati mm de placa are un pixel de ecran; `key` = un nume unic in pagina (hasurile sunt chemate dupa id) */
export function markPieces(svg: string, markOf: (partId: string) => CutMark | null, px: number, key: string): string {
  const used = new Set<CutMark>();
  const drawn = svg.replace(PIECE, (all: string, piece: string, id: string, x: string, y: string, w: string, h: string, texts: string) => {
    const mark = markOf(id);
    if (!mark) return all;
    used.add(mark);
    const size = signSize(texts, Number(x), Number(y), Number(w), Number(h), px);
    const sign = size ? `<g transform="translate(${n(Number(x) + 2 * px)} ${n(Number(y) + 2 * px)}) scale(${n((size / 16) * px)})">${SIGN[mark]}</g>` : '';
    return `${piece}<g data-cut-mark="${mark}" pointer-events="none"><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#${key}-${mark})"/>${sign}</g>${texts}`;
  });
  if (!used.size) return svg;
  return drawn.replace(/<svg [^>]*>/, (open) => `${open}<defs>${[...used].map((m) => hatch(`${key}-${m}`, m, px)).join('')}</defs>`);
}
