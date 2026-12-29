import type { production } from '@marketplace/pricing';
import type { CutMark } from '@/lib/quoting/production-model';

// docs/23 — ce se adauga pe desenul unei placi, care vine gata din @marketplace/pricing. Piesele care nu se taie asa cum sunt
// desenate au hasura sub text si un semn in colt, deci nu doar culoarea; semnele se pun intre dreptunghiul si textul fiecarei
// piese (testul cade daca motorul schimba forma piesei). Taieturile sunt linii subtiri, cu numere mici care nu acopera nimic.

const PIECE = /(<g data-part="([^"]*)"><title>[^<]*<\/title><rect x="(-?[\d.]+)" y="(-?[\d.]+)" width="([\d.]+)" height="([\d.]+)"[^>]*\/>)((?:<text [^>]*>[^<]*<\/text>)*)/g;
const TEXT = /<text x="(-?[\d.]+)" y="(-?[\d.]+)" font-size="([\d.]+)"([^>]*)>([^<]*)<\/text>/g;
const INK: Record<CutMark, string> = { ERROR: 'var(--adm-bad)', WARN: 'var(--adm-warning)' };
const PAPER = 'var(--adm-sheet)';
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

/** cutia unui text scris de motor (latimea e socotita ca in motor): mijlocul si jumatatile ei */
function textBox([, x, y, font, rest, words]: RegExpMatchArray): { x: number; y: number; w: number; h: number } {
  const long = words.length * Number(font) * 0.29;
  const tall = Number(font) * 0.55;
  const turned = rest.includes('rotate(');
  return { x: Number(x), y: Number(y), w: turned ? tall : long, h: turned ? long : tall };
}

/** un cod scris sub 12 px nu se citeste: piesa ramane fara el, iar codul ei e in lista de sub placa si la apasare */
export const dropSmallTexts = (svg: string, px: number): string => svg.replace(TEXT, (all: string, _x: string, _y: string, font: string) => (Number(font) < 11.6 * px ? '' : all));

/** marimea semnului, in pixeli de ecran: sta in coltul din stanga sus, langa codul scris in mijloc, niciodata peste el;
    0 = nu are loc, ramane hasura */
function signSize(texts: string, x: number, y: number, w: number, h: number, px: number): number {
  let left = w;
  let top = h;
  for (const found of texts.matchAll(TEXT)) {
    const text = textBox(found);
    left = Math.min(left, text.x - text.w - x);
    top = Math.min(top, text.y - text.h - y);
  }
  return [16, 11, 9].find((s) => (s + 3) * px <= Math.max(left, top) && (s + 4) * px <= Math.min(w, h)) ?? 0;
}

/** desenul fara numele lui: motorul scrie acolo a cata asezare din plan e, iar pagina numara placile ca pe etichete. Numele il are
    grupul in care sta desenul */
export const withoutName = (svg: string): string => svg.replace(/ role="img" aria-label="[^"]*"/, ' aria-hidden="true"');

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

/* ------------------------------ taieturile ------------------------------ */
const CUT = 'var(--adm-action)';
const NUMBER_PX = 12;
/** latimea textelor e doar socotita: un pic de loc in plus pe orizontala */
const AIR = 3;
/** liniile taieturilor, sub numerele lor. Numerele sunt cele ale motorului (dreptarea capetelor nu are numar). Un numar se
    scrie doar unde nu acopera un cod, o cota sau alt numar; toate se vad in „Pe rând” */
export function drawCuts(svg: string, sheet: Pick<production.CutSheet, 'width' | 'cuts'>, px: number): string {
  const taken = [...svg.matchAll(TEXT)].map(textBox);
  const lines: string[] = [];
  const numbers: string[] = [];
  let k = 0;
  for (const cut of sheet.cuts) {
    const flat = cut.axis === 'X';
    // de la un capat la altul, in cotele desenului (placa sta cu originea jos)
    const point = (part: number, past = 0): { x: number; y: number } => {
      const along = cut.from + (cut.to - cut.from) * part + past * px;
      return flat ? { x: along, y: sheet.width - cut.at } : { x: cut.at, y: sheet.width - along };
    };
    const [a, b] = [point(0), point(1)];
    const d = `M${n(a.x)} ${n(a.y)}L${n(b.x)} ${n(b.y)}`;
    const thick = cut.stage === 0 ? 0.8 : cut.stage === 1 ? 1.8 : 1.2;
    // dunga deschisa de sub linie: taietura se vede si langa piesa aleasa, care e inchisa la culoare
    if (cut.stage !== 0) lines.push(`<path d="${d}" stroke="${PAPER}" stroke-width="${n((thick + 2) * px)}"/>`);
    lines.push(`<path d="${d}" stroke="${CUT}" stroke-width="${n(thick * px)}"${cut.stage === 0 ? ` stroke-dasharray="${n(3 * px)} ${n(3 * px)}"` : ''}/>`);
    if (cut.stage === 0) continue;
    k += 1;
    const half = { w: ((String(k).length * NUMBER_PX * 0.6 + 6) / 2) * px, h: ((NUMBER_PX + 3) / 2) * px };
    // fasiile au numarul in afara placii, la stanga; celelalte pe linia lor, incepand de la capete
    const places = [...(flat && cut.from < 30 * px ? [point(0, -13)] : []), ...[0.06, 0.94, 0.2, 0.8, 0.35, 0.65, 0.5].map((p) => point(p))];
    const free = places.find((at) => taken.every((t) => Math.abs(t.x - at.x) >= t.w + half.w + AIR * px || Math.abs(t.y - at.y) >= t.h + half.h));
    if (!free) continue;
    taken.push({ ...free, ...half });
    numbers.push(
      `<g data-cut-no="${k}"><rect x="${n(free.x - half.w)}" y="${n(free.y - half.h)}" width="${n(half.w * 2)}" height="${n(half.h * 2)}" rx="${n(4 * px)}" fill="${PAPER}" stroke="${CUT}" stroke-width="${n(0.8 * px)}"/><text x="${n(free.x)}" y="${n(free.y)}" font-size="${n(NUMBER_PX * px)}" fill="${CUT}" text-anchor="middle" dominant-baseline="central" font-weight="650">${k}</text></g>`,
    );
  }
  if (!lines.length) return svg;
  return svg.replace(/<\/svg>\s*$/, `<g data-cuts="1" fill="none" pointer-events="none">${lines.join('')}${numbers.join('')}</g></svg>`);
}
