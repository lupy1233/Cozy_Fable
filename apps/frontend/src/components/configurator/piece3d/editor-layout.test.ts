import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isNarrow, layoutFor, LOW_WINDOW_PX } from './editor-layout';

// Asezarea dupa latimea editorului: formular 280 / 353 / 576 / 664 / 704 px, Studio 361 / 992 px.
describe('layoutFor', () => {
  it.each([[280, 'phone'], [353, 'phone'], [361, 'phone'], [576, 'tablet'], [664, 'tablet'], [704, 'wide'], [992, 'large']] as const)('%d px → %s', (width, layout) => {
    expect(layoutFor(width)).toBe(layout);
  });

  // telefonul tinut pe lat: modelul lipit deasupra acoperea toate campurile, deci stau alaturi
  it.each([[480, 320, 'phone'], [528, 320, 'wide'], [560, 340, 'wide'], [630, 340, 'wide'], [630, 480, 'tablet'], [576, 768, 'tablet'], [704, 340, 'wide']] as const)('%d px intr-o fereastra inalta de %d px → %s', (width, height, layout) => {
    expect(layoutFor(width, height)).toBe(layout);
  });

  // acelasi prag e scris si in clasele CSS: ale modelului si ale locului lui, cat se incarca
  it.each(['editor-stage.tsx', 'editor-placeholder.tsx'])('%s: fereastra scunda din CSS e aceeasi cu cea de aici', (file) => {
    const limits = [...readFileSync(join(__dirname, file), 'utf8').matchAll(/max-height:(\d+)px/g)].map((m) => Number(m[1]));
    expect(limits.length).toBeGreaterThan(0);
    expect(new Set(limits)).toEqual(new Set([LOW_WINDOW_PX - 1]));
  });

  it('latime necunoscuta: toate partile deschise', () => {
    expect(layoutFor(0)).toBe('wide');
    expect(isNarrow('wide')).toBe(false);
    expect(isNarrow('tablet')).toBe(true);
  });
});
