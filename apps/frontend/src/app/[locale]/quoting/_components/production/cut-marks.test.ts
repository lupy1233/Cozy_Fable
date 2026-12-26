import { production } from '@marketplace/pricing';
import { describe, expect, it } from 'vitest';
import { sampleProduction } from '@/lib/quoting/production-fixture';
import type { CutMark } from '@/lib/quoting/production-model';
import { markPieces } from './cut-marks';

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
