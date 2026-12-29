import { production } from '@marketplace/pricing';
import { describe, expect, it } from 'vitest';
import { cutProject } from '@/lib/quoting/cut-fixture';
import { sampleProduction } from '@/lib/quoting/production-fixture';
import type { CutMark } from '@/lib/quoting/production-model';
import { drawCuts, dropSmallTexts, markPieces } from './cut-marks';

// docs/23: hasura si semnul se pun pe desenul motorului; semnul are voie doar pe langa codul piesei
const SIZES = [[2260, 891], [703, 550], [453, 400], [400, 453], [500, 300], [290, 564], [82, 400]] as const;
const MARKS: (CutMark | null)[] = ['ERROR', 'WARN', 'WARN', 'WARN', 'WARN', 'WARN', 'WARN'];

function drawing(widthPx: number) {
  const { model, plan } = sampleProduction();
  const base = plan.materials[0].sheets[0];
  let y = 10;
  const pieces = SIZES.map(([l, w], k) => {
    const piece = { partId: `C${k + 1}-01`, x: 10, y, l, w, rotated: false };
    y += w + 4;
    return piece;
  });
  const sheet = { ...base, width: y + 10, pieces, offcuts: [], cuts: [] };
  const px = (sheet.length * 1.06) / widthPx;
  const plain = production.cutSheetSvg(model, plan.materials[0], sheet, { widthPx, theme: 'screen' });
  const svg = markPieces(plain, (id) => MARKS[Number(id.slice(1, 2)) - 1], px, 'k');
  const box = document.createElement('div');
  box.innerHTML = svg;
  return { plain, svg, px, box };
}

describe('semnele de pe placa', () => {
  it.each([330, 720, 1200])('la %i px latime: semnul nu trece peste codul piesei si nu iese din ea', (widthPx) => {
    const { box, px } = drawing(widthPx);
    let signs = 0;
    for (const [k, [l, w]] of SIZES.entries()) {
      const g = box.querySelector(`[data-part="C${k + 1}-01"]`)!;
      expect(g.querySelector('[data-cut-mark]')?.getAttribute('data-cut-mark')).toBe(MARKS[k]);
      const sign = g.querySelector('[data-cut-mark] > g');
      if (!sign) continue;
      signs += 1;
      const [, tx, ty, scale] = /translate\(([-\d.]+) ([-\d.]+)\) scale\(([\d.]+)\)/.exec(sign.getAttribute('transform')!)!.map(Number);
      const rect = g.querySelector('rect')!;
      const [x, y] = ['x', 'y'].map((a) => Number(rect.getAttribute(a)));
      const right = tx + 16 * scale;
      const bottom = ty + 16 * scale;
      expect(right, `${l} × ${w}`).toBeLessThanOrEqual(x + l);
      expect(bottom, `${l} × ${w}`).toBeLessThanOrEqual(y + w);
      for (const text of g.querySelectorAll('text')) {
        const size = Number(text.getAttribute('font-size'));
        const half = [text.textContent!.length * size * 0.29, size * 0.55];
        if (text.getAttribute('transform')) half.reverse();
        const clear = right <= Number(text.getAttribute('x')) - half[0] || bottom <= Number(text.getAttribute('y')) - half[1];
        expect(clear, `${l} × ${w}: ${text.textContent}`).toBe(true);
      }
      expect(px).toBeGreaterThan(0);
    }
    // si pe telefon, piesele obisnuite au semnul; fasia de 82 mm ramane doar cu hasura
    expect(signs).toBeGreaterThanOrEqual(5);
  });

  it('hasurile exista o singura data, cate una de fel; un desen fara piese marcate ramane neatins', () => {
    const { box, plain } = drawing(720);
    expect([...box.querySelectorAll('pattern')].map((p) => p.id).sort()).toEqual(['k-ERROR', 'k-WARN']);
    expect(markPieces(plain, () => null, 4, 'k')).toBe(plain);
  });
});

/* ---- taieturile desenate peste plan ---- */
type Box = { what: string; x: number; y: number; w: number; h: number };
/** cutia unui text (mijlocul si jumatatile), cu aceeasi socoteala ca in motor */
const textBox = (t: Element): Box => {
  const size = Number(t.getAttribute('font-size'));
  const half = [t.textContent!.length * size * 0.29, size * 0.55];
  if (t.getAttribute('transform')) half.reverse();
  return { what: t.textContent!, x: Number(t.getAttribute('x')), y: Number(t.getAttribute('y')), w: half[0], h: half[1] };
};
const apart = (a: Box, b: Box): boolean => Math.abs(a.x - b.x) >= a.w + b.w - 0.02 || Math.abs(a.y - b.y) >= a.h + b.h - 0.02;

describe('taieturile numerotate', () => {
  const { dto } = cutProject();
  const plan = dto.plan.materials[0];
  const draw = (sheet: production.CutSheet, widthPx: number) => {
    const px = (sheet.length * 1.06) / widthPx;
    const plain = production.cutSheetSvg(dto.model, plan, sheet, { widthPx, theme: 'screen' });
    const box = document.createElement('div');
    box.innerHTML = drawCuts(plain, sheet, px);
    return { px, plain, box };
  };

  it.each([330, 720, 1200])('la %i px latime: numerele sunt cele ale motorului si nu acopera niciun cod, nicio cota si niciun alt numar', (widthPx) => {
    for (const sheet of plan.sheets) {
      const { box, px } = draw(sheet, widthPx);
      const steps = production.sawSteps(sheet, dto.plan.settings);
      const chips = [...box.querySelectorAll('[data-cut-no]')];
      const shown = chips.map((c) => Number(c.getAttribute('data-cut-no')));
      const known = steps.flatMap((s) => (s.number === null ? [] : [s.number]));
      expect(shown.length).toBeGreaterThan(0);
      expect(shown).toEqual([...new Set(shown)].sort((a, b) => a - b));
      expect(shown.every((k) => known.includes(k))).toBe(true);
      // fiecare taietura isi are linia, si cand numarul ei nu incape
      const lines = [...box.querySelectorAll('[data-cuts] > path')].filter((p) => !p.getAttribute('stroke')!.includes('--adm-sheet'));
      expect(lines).toHaveLength(sheet.cuts.length);
      const boxes = chips.map((c): Box => {
        const r = c.querySelector('rect')!;
        const [x, y, w, h] = ['x', 'y', 'width', 'height'].map((a) => Number(r.getAttribute(a)));
        expect(Number(c.querySelector('text')!.getAttribute('font-size')) / px).toBeCloseTo(12, 1);
        return { what: c.textContent!, x: x + w / 2, y: y + h / 2, w: w / 2, h: h / 2 };
      });
      const words = [...box.querySelectorAll('text')].filter((t) => !t.closest('[data-cut-no]')).map(textBox);
      boxes.forEach((a, i) => {
        for (const b of [...words, ...boxes.slice(i + 1)]) expect(apart(a, b), `numarul ${a.what} peste „${b.what}”`).toBe(true);
      });
    }
  });

  it('numarul sta pe linia taieturii lui; o placa fara taieturi ramane neatinsa', () => {
    const [sheet] = plan.sheets;
    const { box, plain, px } = draw(sheet, 1200);
    const numbered = sheet.cuts.filter((c) => c.stage > 0);
    for (const chip of box.querySelectorAll('[data-cut-no]')) {
      const cut = numbered[Number(chip.getAttribute('data-cut-no')) - 1];
      const text = chip.querySelector('text')!;
      const at = cut.axis === 'X' ? sheet.width - Number(text.getAttribute('y')) : Number(text.getAttribute('x'));
      expect(Math.abs(at - cut.at)).toBeLessThan(0.1 + px * 0.01);
    }
    expect(drawCuts(plain, { ...sheet, cuts: [] }, px)).toBe(plain);
  });

  it('un cod sub 12 px nu se mai scrie; celelalte texte raman la fel', () => {
    const [sheet] = plan.sheets;
    const { plain, px } = draw(sheet, 330);
    // la 330 px motorul scrie cu 11 px: niciunul nu ramane; la litere mai mari, raman toate
    const count = (svg: string) => (svg.match(/<text /g) ?? []).length;
    expect(count(plain)).toBeGreaterThan(0);
    expect(count(dropSmallTexts(plain, px))).toBe(0);
    expect(dropSmallTexts(plain, px * (11 / 13.7))).toContain('C1-05');
    expect(dropSmallTexts(plain, px / 4)).toBe(plain);
  });
});
