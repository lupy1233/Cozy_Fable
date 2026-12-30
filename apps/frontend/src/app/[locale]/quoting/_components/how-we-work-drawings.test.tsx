import { production } from '@marketplace/pricing';
import { NextIntlClientProvider } from 'next-intl';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { cleanup, render as mount } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import en from '@/messages/en.json';
import ro from '@/messages/ro.json';
import { hasDrawing, HowWeWorkDrawing } from './how-we-work-drawings';
import { W, widthOf } from './how-we-work-drawings-kit';
import { numberText } from './settings-fields';

// Desenele intrebarilor „cum lucrezi?”, luate din registru: fiecare intrebare, fiecare camp, la pornire si la capetele limitelor,
// cu fiecare optiune, in ambele limbi. Textele se masoara din atributele lor (kit-ul tine latimea semnelor din fontul paginii).
type Question = production.Question;
type Field = production.QuestionField;
type RuleKey = production.RuleKey;
type AnyRec = Record<string, unknown>;
const TEXTS = { ro: ro.Quoting.howWeWork.drawings, en: en.Quoting.howWeWork.drawings } as const;
type Lang = keyof typeof TEXTS;
const LANGS = Object.keys(TEXTS) as Lang[];
const { QUESTIONS } = production;

/** intrebarile fara desen, fiecare cu motivul ei; acum toate au */
const WITHOUT_DRAWING: Readonly<Record<string, string>> = {};
/** optiuni care se deseneaza la fel ca alta, fiindca motorul face acelasi lucru: cutia firmei pe glisiere ascunse are cotele glisierei
    Matrix, deci la alta marca gaurile raman dupa sablon */
const SAME_AS: Partial<Record<RuleKey, Readonly<Record<string, string>>>> = { 'runners.ball': { TANDEM_560H: 'TEMPLATE' } };

/* ------------------------------ firma si valorile ------------------------------ */
const put = (o: AnyRec, path: string, v: unknown): AnyRec => production.applyAnswers(o, { production: path.split('.').reduceRight<unknown>((x, k) => ({ [k]: x }), v) as AnyRec });
const spread = ([lo, hi]: readonly [number, number], n: number) => Array.from({ length: n }, (_, i) => Math.round(lo + ((hi - lo) * i) / (n - 1)));
/** capetele limitelor, fiecare optiune, lista cea mai scurta si cea mai lunga, codul cel mai lung */
function valuesOf(f: Field): unknown[] {
  switch (f.kind) {
    case 'NUMBER': return [...f.limits!];
    case 'CHOICE': return [...f.choices!];
    case 'SWITCH': return [true, false];
    case 'NUMBERS': return [[f.limits![0]], spread(f.limits!, f.max!)];
    case 'HINGES': return [[{ maxHeightMm: null, hinges: 1 }], spread(f.limits!, f.max!).map((mm, i, all) => ({ maxHeightMm: i === all.length - 1 ? null : mm, hinges: Math.min(10, i + 3) }))];
    case 'CODE': return ['A', 'ABCDEFGHIJKLMNOPQRSTUVWX'];
    case 'CODES': return [Object.fromEntries(production.PART_CODE_KEYS.map((k, i) => [k, `ABCDEFGHIJKLMNOPQRSTUV${String(i).padStart(2, '0')}`]))];
  }
}
/** ce poate da un camp cat timp se scrie in el: gol, nu e numar, sub minim, de zece ori prea mult, un loc nou inca gol in lista, un rand gol */
function halfTyped(f: Field): unknown[] {
  const [lo, hi] = f.limits ?? [0, 0];
  switch (f.kind) {
    case 'NUMBER': return ['', 'abc', '-', 0, -5, lo / 10, hi * 10, 1_000_000];
    case 'NUMBERS': return [[], [''], ['x', lo], [lo, ''], [hi * 10], [0, lo, hi * 10, 1_000_000], [...spread(f.limits!, f.max! - 1), '']];
    case 'HINGES': return [[], [{ maxHeightMm: '', hinges: '' }], [{ maxHeightMm: 'x', hinges: 2 }, { maxHeightMm: null, hinges: 'x' }], [{ maxHeightMm: hi, hinges: 3 }, { maxHeightMm: lo, hinges: 2 }, { maxHeightMm: '', hinges: 0 }, { maxHeightMm: null, hinges: 100 }], [{ maxHeightMm: hi * 10, hinges: -1 }]];
    case 'CODE': return ['', ' ', 'a b', 'W'.repeat(24)];
    case 'CODES': return [{}, Object.fromEntries(production.PART_CODE_KEYS.map((k) => [k, ''])), Object.fromEntries(production.PART_CODE_KEYS.map((k) => [k, 'W'.repeat(24)]))];
    default: return [null, '', 'NU_EXISTA'];
  }
}
/** toate celelalte raspunsuri ale firmei: la minim, la maxim sau pe ultima optiune */
function firmAt(end: 'min' | 'max' | 'last'): AnyRec {
  const start = production.firmRules({});
  return QUESTIONS.flatMap((q) => q.fields).reduce<AnyRec>((o, f) => {
    if (f.kind === 'NUMBER') return put(o, f.path, f.limits![end === 'min' ? 0 : 1]);
    if (f.kind === 'NUMBERS' || f.kind === 'HINGES') return put(o, f.path, valuesOf(f)[end === 'min' ? 0 : 1]);
    if (end !== 'last') return o;
    return f.kind === 'CHOICE' ? put(o, f.path, f.choices![f.choices!.length - 1]) : f.kind === 'SWITCH' ? put(o, f.path, !production.shownValue(start, f.path)) : o;
  }, {});
}
/** raspunsurile de care depinde campul, ca sa aiba rost */
const conditions = (q: Question, f: Field | null, stored: AnyRec): AnyRec =>
  [q.when, f?.when].reduce<AnyRec>((o, c) => (!c || c.is.includes(production.shownValue(production.firmRules(o), c.path)) ? o : put(o, c.path, c.is[c.path === 'construction.drawers.box' ? 0 : c.is.length - 1])), stored);

/* ------------------------------ desenul ------------------------------ */
const missing: string[] = [];
/* acelasi desen il cer mai multe teste */
const drawn = new Map<string, string>();
function markup(lang: Lang, q: Question, f: Field | null, value?: unknown): string {
  const key = JSON.stringify([lang, q.id, f?.path, value === undefined ? 'START' : [value]]), known = drawn.get(key) ?? render(lang, q, f, value);
  drawn.set(key, known);
  return known;
}
/** ca pe ecran: raspunsul de pe ecran peste ce a raspuns firma, apoi regulile dupa care s-ar lucra; fara valoare = pornirea */
function picture(lang: Lang, q: Question, f: Field | null, value?: unknown, stored: AnyRec = {}, texts: object = TEXTS[lang]) {
  const base = conditions(q, f, stored), before = production.firmRules(base);
  const read = production.readWith(before, f && value !== undefined ? { [f.path]: value } : {});
  const firm = production.firmRules(production.applyAnswers(base, production.answerBody(before, q, read)));
  return (
    <NextIntlClientProvider locale={lang} messages={{ Quoting: { howWeWork: { drawings: texts } } } as never} timeZone="Europe/Bucharest" onError={(e) => { missing.push(e.message); }}>
      <HowWeWorkDrawing id={q.id} path={f?.path ?? null} value={f && value === undefined ? production.shownValue(firm, f.path) : value} rules={firm.rules} construction={firm.construction} />
    </NextIntlClientProvider>
  );
}
const render = (...of: Parameters<typeof picture>): string => renderToStaticMarkup(picture(...of));
let last: { html: string; svg: Element } | null = null;
function read(html: string): Element {
  if (last?.html === html) return last.svg;
  const box = document.createElement('div');
  box.innerHTML = html;
  last = { html, svg: box.firstElementChild! };
  return last.svg;
}
const fields = (q: Question): (Field | null)[] => [null, ...q.fields];

/* ------------------------------ ce se citeste din el ------------------------------ */
interface Rect { x1: number; y1: number; x2: number; y2: number }
interface Written extends Rect { el: Element; text: string }
const attr = (el: Element, name: string): number => Number(el.getAttribute(name));
function writtenOf(el: Element): Written {
  const size = attr(el, 'font-size'), text = el.textContent ?? '', w = widthOf(text, size, el.hasAttribute('font-family')), x = attr(el, 'x'), y = attr(el, 'y'), anchor = el.getAttribute('text-anchor');
  const x1 = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x, own = { x1, x2: x1 + w, y1: y - size * 0.73, y2: y + size * 0.21 };
  /* textul aprins are placuta lui */
  const pill = el.parentElement?.hasAttribute('data-on') ? el.parentElement.querySelector('rect') : null;
  const plate = pill ? { x1: attr(pill, 'x'), y1: attr(pill, 'y'), x2: attr(pill, 'x') + attr(pill, 'width'), y2: attr(pill, 'y') + attr(pill, 'height') } : own;
  return { el, text, x1: Math.min(own.x1, plate.x1), y1: Math.min(own.y1, plate.y1), x2: Math.max(own.x2, plate.x2), y2: Math.max(own.y2, plate.y2) };
}
const overlap = (a: Rect, b: Rect, by = 0.5) => Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1) > by && Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1) > by;
const inside = (a: Rect, b: Rect) => a.x1 >= b.x1 - 0.01 && a.y1 >= b.y1 - 0.01 && a.x2 <= b.x2 + 0.01 && a.y2 <= b.y2 + 0.01;
const round = ({ x1, y1, x2, y2 }: Rect) => [x1, y1, x2, y2].map((v) => Math.round(v)).join(' ');
const lensOf = (el: Element): Rect | null => { const own = el.closest('svg[data-lens]'); return own ? { x1: attr(own, 'x'), y1: attr(own, 'y'), x2: attr(own, 'x') + attr(own, 'width'), y2: attr(own, 'y') + attr(own, 'height') } : null; };

/* o forma plina desenata dupa un text il acopera */
type Point = readonly [number, number];
function outlineOf(el: Element): Point[] {
  if (el.tagName === 'polygon') return (el.getAttribute('points') ?? '').split(' ').map((p) => p.split(',').map(Number) as unknown as Point);
  if (el.tagName === 'circle') { const [x, y, r] = ['cx', 'cy', 'r'].map((n) => attr(el, n)); return Array.from({ length: 12 }, (_, i) => [x! + r! * Math.cos((i * Math.PI) / 6), y! + r! * Math.sin((i * Math.PI) / 6)] as const); }
  const [x, y, w, h] = ['x', 'y', 'width', 'height'].map((n) => attr(el, n));
  return [[x!, y!], [x! + w!, y!], [x! + w!, y! + h!], [x!, y! + h!]];
}
const contains = (shape: readonly Point[], x: number, y: number): boolean => shape.reduce((odd, [x1, y1], i) => { const [x2, y2] = shape[(i + 1) % shape.length]!; return y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1 ? !odd : odd; }, false);
const boxOf = (shape: readonly Point[]): Rect => { const xs = shape.map(([x]) => x), ys = shape.map(([, y]) => y); return { x1: Math.min(...xs), y1: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys) }; };
/* din 2 in 2 px, ca sa se prinda si o gaura mica */
const steps = (from: number, to: number): number[] => Array.from({ length: Math.max(1, Math.floor((to - from) / 2)) + 1 }, (_, i, all = Math.max(1, Math.floor((to - from) / 2))) => from + ((to - from) * i) / all);
function hidden(svg: Element, texts: readonly Written[]): string[] {
  const solid = [...svg.querySelectorAll('polygon, rect, circle')].filter((el) => /^hsl\(var\(--[a-z-]+\)\)$/.test(el.getAttribute('fill') ?? '') && !el.closest('[transform]') && !el.parentElement?.hasAttribute('data-on'))
    .map((el) => { const shape = outlineOf(el); return { el, shape, box: boxOf(shape), lens: lensOf(el) }; });
  return texts.flatMap((t) => {
    const over = solid.find(({ el, shape, box, lens }) => {
      if (!overlap(t, box, 1)) return false;
      /* o gaura si un cuvant nu stau una peste alta, oricare ar fi desenata intai */
      if (el.tagName === 'circle' && attr(el, 'r') <= 5) return true;
      if (!(t.el.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)) return false;
      const ys = steps(t.y1 + (t.y2 - t.y1) * 0.15, t.y1 + (t.y2 - t.y1) * 0.85);
      return steps(t.x1 + 1, t.x2 - 1).some((x) => ys.some((y) => contains(shape, x, y) && (!lens || (x > lens.x1 && x < lens.x2 && y > lens.y1 && y < lens.y2))));
    });
    return over ? [`„${t.text}” sta peste ${over.el.tagName}`] : [];
  });
}

/* o linie desenata dupa un text il taie; linia cotei trece pe sub numarul ei */
function crosses(l: Element, r: Rect): boolean {
  const [x1, y1, x2, y2] = ['x1', 'y1', 'x2', 'y2'].map((n) => attr(l, n)) as [number, number, number, number];
  return Array.from({ length: 41 }, (_, i) => i / 40).some((t) => { const x = x1 + (x2 - x1) * t, y = y1 + (y2 - y1) * t; return x > r.x1 + 1 && x < r.x2 - 1 && y > r.y1 + 1 && y < r.y2 - 1; });
}
function struck(svg: Element, texts: readonly Written[]): string[] {
  const lines = [...svg.querySelectorAll('line')].filter((l) => !l.closest('[transform]'));
  return texts.flatMap((t) => (lines.some((l) => l.closest('svg') === t.el.closest('svg') && !!(t.el.compareDocumentPosition(l) & Node.DOCUMENT_POSITION_FOLLOWING) && crosses(l, t)) ? [`„${t.text}” e taiat de o linie`] : []));
}

const HUES = /^(none|hsl\(var\(--[a-z-]+\)( \/ [\d.]+)?\))$/;
/** tot ce nu are voie sa aiba un desen */
function faults(html: string, lit: boolean): string[] {
  const svg = read(html), out: string[] = [];
  if (/NaN|Infinity|undefined|\bnull\b|\[object/.test(html)) out.push(`valoare stricata: ${/.{0,60}(?:NaN|Infinity|undefined|\bnull\b|\[object).{0,30}/.exec(html)?.[0]}`);
  if (/ (?:width|height|r|rx)="-/.test(html)) out.push('marime negativa');
  out.push(...[...new Set([...html.matchAll(/ (?:fill|stroke)="([^"]*)"/g)].map((m) => m[1]!))].filter((c) => !HUES.test(c)).map((c) => `culoare in afara temei: ${c}`));
  const [, , w, h] = (svg.getAttribute('viewBox') ?? '').split(' ').map(Number), sheet = { x1: 0, y1: 0, x2: w!, y2: h! };
  if (w !== W || !(h! > 60 && h! < 460)) out.push(`foaia are ${w} × ${h}`);
  if (svg.getAttribute('role') !== 'img' || !svg.getAttribute('aria-label')?.trim()) out.push('fara eticheta pentru cititorul de ecran');
  /* cotele cu sageti si diametrele scrise langa o gaura */
  const dims = svg.querySelectorAll('[data-dim]').length + [...svg.querySelectorAll('text')].filter((t) => /Ø\d/.test(t.textContent ?? '') && !t.closest('[data-dim]')).length, shown = svg.querySelectorAll('[data-lit], [data-on]').length;
  if (dims > 4) out.push(`${dims} cote`);
  if (lit !== shown > 0) out.push(lit ? 'nimic aprins' : 'ceva aprins fara camp');
  const texts = [...svg.querySelectorAll('text')].map(writtenOf);
  for (const t of texts) {
    if (!t.text.trim()) out.push('text gol');
    if (attr(t.el, 'font-size') < 11) out.push(`„${t.text}” sub 11 px`);
    if (t.el.closest('[transform]')) out.push(`„${t.text}” intr-un grup mutat: nu se poate masura`);
    const lens = lensOf(t.el);
    if (!inside(t, sheet)) out.push(`„${t.text}” iese din foaie: ${round(t)} din ${w} × ${h}`);
    if (lens && !inside(t, lens)) out.push(`„${t.text}” e taiat de rama detaliului: ${round(t)} in ${round(lens)}`);
  }
  texts.forEach((a, i) => texts.slice(i + 1).forEach((b) => { if (overlap(a, b)) out.push(`„${a.text}” peste „${b.text}”`); }));
  return [...out, ...hidden(svg, texts), ...struck(svg, texts)];
}
/** desenul fara scris: doar formele */
function shapes(html: string): string {
  const svg = read(html).cloneNode(true) as Element;
  svg.removeAttribute('aria-label');
  svg.querySelectorAll('text, [data-on] > rect').forEach((el) => el.remove());
  svg.querySelectorAll('[data-dim]').forEach((el) => el.removeAttribute('data-dim'));
  return svg.outerHTML;
}
const label = (html: string): string => read(html).getAttribute('aria-label') ?? '';
const say = (f: Field | null, value: unknown) => `${f?.path ?? 'fara camp'} = ${JSON.stringify(value ?? 'pornire').slice(0, 60)}`;

describe('fiecare intrebare are desenul ei', () => {
  it('din registru: niciuna fara desen, niciun desen fara intrebare', () => {
    expect(QUESTIONS.map((q) => q.id).filter((id) => !hasDrawing(id))).toEqual(Object.keys(WITHOUT_DRAWING));
    const source = readFileSync(join(__dirname, 'how-we-work-drawings.tsx'), 'utf8'), ids = [...source.matchAll(/'([a-z]+\.[A-Za-z]+)': \w+Scene/g)].map((m) => m[1]!);
    expect(ids.length).toBeGreaterThan(50);
    expect(ids.filter((id) => !production.questionById(id))).toEqual([]);
  });

  it('un id necunoscut nu are desen si nu strica pagina', () => {
    expect(['', 'toString', 'constructor', 'carcass'].filter(hasDrawing)).toEqual([]);
    expect(render('ro', { ...QUESTIONS[0]!, id: 'nu.exista' }, null)).toBe('');
  });

  it.each(QUESTIONS.map((q) => q.id))('%s: la pornire, la minim, la maxim si la fiecare optiune, in ambele limbi', (id) => {
    const q = production.questionById(id)!, bad: string[] = [];
    for (const lang of LANGS) for (const f of fields(q)) for (const value of f ? [undefined, ...valuesOf(f)] : [undefined]) {
      bad.push(...faults(markup(lang, q, f, value), f !== null).map((what) => `${lang} ${say(f, value)}: ${what}`));
    }
    expect([...new Set(bad)]).toEqual([]);
    expect(missing).toEqual([]);
  }, 30_000);

  it.each(['min', 'max', 'last'] as const)('si cand toate celelalte raspunsuri ale firmei stau la capat (%s)', (end) => {
    const firm = firmAt(end);
    const bad = QUESTIONS.flatMap((q) => q.fields.flatMap((f) => [undefined, ...valuesOf(f)].flatMap((value) => faults(render('ro', q, f, value, firm), true).map((what) => `${q.id} ${say(f, value)}: ${what}`))));
    expect([...new Set(bad)]).toEqual([]);
  }, 60_000);
});

describe('desenul spune raspunsul', () => {
  const numbers = QUESTIONS.flatMap((q) => q.fields.filter((f) => f.kind === 'NUMBER').map((f) => ({ q, f })));
  const written = (f: Field, n: number, lang: Lang) => numberText(production.toShown(f, n, (p) => production.startValue(p)), lang);
  const litTexts = (html: string) => [...read(html).querySelectorAll('[data-on] text')].map((t) => t.textContent ?? '');

  it('numarul ales e scris aprins pe cota lui, asa cum se intreaba, si se aude in eticheta', () => {
    const bad = numbers.flatMap(({ q, f }) => f.limits!.flatMap((n) => LANGS.flatMap((lang) => {
      const html = markup(lang, q, f, n), text = written(f, n, lang), has = (s: string) => s.split(/[^\d,.]+/).some((part) => part.replace(/[.,]$/, '') === text);
      return [...(litTexts(html).some(has) ? [] : [`${lang} ${say(f, n)}: aprins ${JSON.stringify(litTexts(html))}, nu ${text}`]), ...(has(label(html)) ? [] : [`${lang} ${say(f, n)}: eticheta „${label(html)}”`])];
    })));
    expect(bad).toEqual([]);
  }, 30_000);

  it('schimbarea valorii muta desenul, nu doar scrisul', () => {
    const bad = QUESTIONS.flatMap((q) => q.fields.flatMap((f) => {
      const values = valuesOf(f).map((v) => (f.kind === 'CHOICE' ? SAME_AS[f.path]?.[v as string] ?? v : v));
      const each = new Map(values.map((v) => { const html = markup('ro', q, f, v); return [JSON.stringify(v), f.kind === 'CODE' || f.kind === 'CODES' ? html : shapes(html)] as const; }));
      return new Set(each.values()).size === each.size ? [] : [`${f.path}: ${[...each.keys()].join(' / ').slice(0, 120)}`];
    }));
    expect(bad).toEqual([]);
  }, 30_000);

  it('optiunile date ca „la fel” chiar se deseneaza la fel', () => {
    for (const [path, same] of Object.entries(SAME_AS)) for (const [one, other] of Object.entries(same!)) {
      const q = production.questionOf(path)!, f = q.fields.find((x) => x.path === path)!;
      expect(shapes(markup('ro', q, f, one))).toBe(shapes(markup('ro', q, f, other)));
    }
  });

  it('cat timp se scrie in camp desenul ramane intreg: nimic stricat, nimic iesit din foaie, nimic suprapus', () => {
    const bad = QUESTIONS.flatMap((q) => q.fields.flatMap((f) => halfTyped(f).flatMap((v) => LANGS.flatMap((lang) => faults(render(lang, q, f, v), true).map((what) => `${lang} ${q.id} ${say(f, v)}: ${what}`)))));
    expect([...new Set(bad)]).toEqual([]);
  }, 60_000);

  it('ce s-a scris gresit pe ecran nu strica desenul; un numar in afara limitelor ramane scris cum e', () => {
    const wrong: unknown[] = ['', 'abc', null, Number.NaN, -5, 1_000_000, [], {}, [Number.NaN, 'x']];
    const bad = QUESTIONS.flatMap((q) => q.fields.flatMap((f) => wrong.flatMap((v) => {
      const html = render('ro', q, f, v), broken = /NaN|Infinity|undefined|\[object| (?:width|height|r|rx)="-/.exec(html)?.[0], far = f.kind === 'NUMBER' && (v === -5 || v === 1_000_000) && !html.includes(written(f, v, 'ro'));
      return [...(broken ? [`${say(f, v)}: ${broken}`] : []), ...(far ? [`${say(f, v)}: numarul nu mai e scris`] : [])];
    })));
    expect(bad).toEqual([]);
  }, 30_000);
});

describe('cat se scrie o lista', () => {
  /* doua bucati cu aceeasi cheie raman amandoua in desen dupa urmatoarea litera, una peste alta */
  it('acelasi numar de doua ori nu lasa bucati vechi in desen', () => {
    const lists = QUESTIONS.flatMap((q) => q.fields.filter((f) => f.kind === 'NUMBERS').map((f) => ({ q, f })));
    expect(lists.length).toBeGreaterThan(2);
    for (const { q, f } of lists) {
      const [lo, hi] = f.limits!, mid = Math.round((lo + hi) / 2), draw = (list: unknown[]) => picture('ro', q, f, list);
      const { rerender, container, unmount } = mount(draw([lo, mid, hi, mid]));
      rerender(draw([lo, mid, hi, lo + 1]));
      const live = container.innerHTML;
      unmount();
      expect([f.path, live === mount(draw([lo, mid, hi, lo + 1])).container.innerHTML]).toEqual([f.path, true]);
      cleanup();
    }
  });
});

describe('textele desenelor', () => {
  it('eticheta difera de la o limba la alta', () => {
    expect(QUESTIONS.filter((q) => { const [a, b] = LANGS.map((lang) => label(markup(lang, q, q.fields[0]!))); return !a || a === b; }).map((q) => q.id)).toEqual([]);
  });

  it('niciun cuvant scris in cod: in afara mesajelor raman doar numere, coduri si semnele masinii', () => {
    /* fiecare mesaj intre semne; ce ramane in afara lor vine din cod */
    const marked = (o: object): object => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'string' ? `«${v}»` : marked(v as object)]));
    const outside = (text: string): string => { const less = text.replace(/«[^«»]*»/g, ''); return less === text ? text.trim() : outside(less); };
    const texts = marked(TEXTS.ro), allowed = new Set([...production.CUT_FORMATS.map((f) => f.ext.toUpperCase()), 'ABCDEFGHIJKLMN', ...Object.values(production.START_LIST_RULES.codes)]);
    const bad = QUESTIONS.flatMap((q) => fields(q).flatMap((f) => {
      const svg = read(render('ro', q, f, undefined, {}, texts));
      return [svg.getAttribute('aria-label') ?? '', ...[...svg.querySelectorAll('text')].map((t) => t.textContent ?? '')].flatMap((text) => {
        const own = outside(text), words = own.match(/\p{L}{2,}/gu) ?? [];
        /* codurile firmei si programul masinii se scriu cu litere de masina de scris */
        const machine = [...svg.querySelectorAll('text[font-family]')].some((t) => t.textContent === text);
        return words.length && !machine && !allowed.has(own) ? [`${q.id}: „${own}”`] : [];
      });
    }));
    expect([...new Set(bad)]).toEqual([]);
  });

  it('latimea socotita a textelor e cea masurata in browser, pe fontul paginii', () => {
    /* DM Sans si IBM Plex Mono, grosimea 600, la 12 px, in Edge */
    const plain = { 'lateralele pe fund': 101.1, 'mm, de la fața corpului': 132, 'Rafix, pe dedesubt': 107.1, 'front and both ends': 114.7, 'the bottom, from below': 136, 1234567890: 70.3, 'Ø4,5': 27.1, '≤ 2400': 40.7 };
    for (const [text, px] of Object.entries(plain)) expect(Math.abs(widthOf(text, 12) / px - 1), text).toBeLessThan(0.04);
    for (const [text, px] of Object.entries({ PL_ST0101: 64.8, '22/1_PREF1': 72 })) expect(Math.abs(widthOf(text, 12, true) / px - 1), text).toBeLessThan(0.02);
  });
});
