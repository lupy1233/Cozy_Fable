import { describe, expect, it } from 'vitest';
import { isNarrow, layoutFor } from './editor-layout';

// Asezarea dupa latimea editorului: formular 280 / 353 / 576 / 664 / 704 px, Studio 361 / 992 px.
describe('layoutFor', () => {
  it.each([[280, 'phone'], [353, 'phone'], [361, 'phone'], [576, 'tablet'], [664, 'tablet'], [704, 'wide'], [992, 'large']] as const)('%d px → %s', (width, layout) => {
    expect(layoutFor(width)).toBe(layout);
  });

  it('latime necunoscuta: toate partile deschise', () => {
    expect(layoutFor(0)).toBe('wide');
    expect(isNarrow('wide')).toBe(false);
    expect(isNarrow('tablet')).toBe(true);
  });
});
