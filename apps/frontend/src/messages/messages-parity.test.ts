import { describe, expect, it } from 'vitest';
import en from './en.json';
import ro from './ro.json';

// OR-4 2d (livrabilul 7): ro.json si en.json au exact aceleasi chei, iar fiecare text are aceleasi argumente ICU
// ({name}, {count, plural, ...}) — o cheie lipsa sau un argument uitat se vede abia la rulare, in limba cealalta.
type Tree = { [k: string]: string | Tree };
const flat = (o: Tree, prefix = '', out: Record<string, string> = {}): Record<string, string> => {
  for (const [k, v] of Object.entries(o)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') out[key] = v;
    else flat(v, key, out);
  }
  return out;
};
// argumentele unui mesaj ICU: „{name}”, „{count, plural, …}”, „{n, number}”. Argumentele se deschid pe adancime para
// (0, 2, …); acoladele de pe adancime impara sunt ramurile unui plural / select („one {Un articol}”), adica text
function icuArgs(text: string): string[] {
  const out = new Set<string>();
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    // apostroful pune intre ghilimele doar inaintea unei acolade (ICU: „'{nu}'” e text)
    if (ch === "'" && (text[i + 1] === '{' || text[i + 1] === '}')) {
      const end = text.indexOf("'", i + 1);
      if (end > i) i = end;
      continue;
    }
    if (ch === '{') {
      if (depth % 2 === 0) {
        const m = /^\{\s*([A-Za-z_]\w*)\s*[,}]/.exec(text.slice(i));
        if (m) out.add(m[1]);
      }
      depth++;
    } else if (ch === '}') depth--;
  }
  return [...out].sort();
}

const R = flat(ro as unknown as Tree);
const E = flat(en as unknown as Tree);

describe('mesajele RO / EN', () => {
  it('aceleasi chei in ambele limbi', () => {
    expect(Object.keys(R).filter((k) => !(k in E))).toEqual([]);
    expect(Object.keys(E).filter((k) => !(k in R))).toEqual([]);
  });

  it('aceleasi argumente ICU in fiecare text', () => {
    // o limba poate alege forma dupa un numar pe care cealalta nu-l scrie („Mai sunt {a}” ↔ „{a} left”): argumentul in
    // plus e doar selectorul unui plural / select; orice alt argument diferit e o greseala
    const selectors = (t: string) => new Set([...t.matchAll(/\{\s*([A-Za-z_]\w*)\s*,\s*(?:plural|select|selectordinal)\b/g)].map((m) => m[1]));
    const differs = (k: string) => {
      const r = icuArgs(R[k]);
      const e = icuArgs(E[k]);
      const sr = selectors(R[k]);
      const se = selectors(E[k]);
      return r.some((a) => !e.includes(a) && !sr.has(a)) || e.some((a) => !r.includes(a) && !se.has(a));
    };
    const diff = Object.keys(R)
      .filter((k) => k in E && differs(k))
      .map((k) => `${k}: ${icuArgs(R[k]).join()} ≠ ${icuArgs(E[k]).join()}`);
    expect(diff).toEqual([]);
  });

  it('argumentele se citesc corect (inclusiv cele din plural si textul literal)', () => {
    expect(icuArgs('Gata {done} din {total}.')).toEqual(['done', 'total']);
    expect(icuArgs('{count, plural, one {Un articol} other {# de articole {x}}}')).toEqual(['count', 'x']);
    expect(icuArgs("Scrie '{nu}' aici")).toEqual([]);
    expect(icuArgs('{n, plural, one {Salvat} other {Salvate}} azi')).toEqual(['n']);
    expect(icuArgs("Firma's {name}")).toEqual(['name']);
  });

  it('textele englezesti din Ofertare nu au litere romanesti', () => {
    const bad = Object.keys(E).filter((k) => /^(Quoting|QuotingOnboarding|Nav)\./.test(k) && /[ăâîșțşţĂÂÎȘȚ]/.test(E[k]));
    expect(bad).toEqual([]);
  });
});
