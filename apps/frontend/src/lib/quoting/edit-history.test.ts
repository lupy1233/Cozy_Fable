import { describe, expect, it } from 'vitest';
import { EditHistory, GROUP_MS, HISTORY_MAX, historyKey } from './edit-history';

/* OR-7b: anularea / refacerea din modul 3D */
describe('EditHistory', () => {
  it('anuleaza si reface in ordine; o editare noua goleste refacerea', () => {
    const h = new EditHistory<string>();
    h.record('A');
    h.record('B');
    expect(h.undo('C')).toBe('B');
    expect(h.undo('B')).toBe('A');
    expect(h.undo('A')).toBeNull();
    expect(h.redo('A')).toBe('B');
    expect(h.redo('B')).toBe('C');
    expect(h.redo('C')).toBeNull();
    h.undo('C');
    h.record('B2');
    expect(h.canRedo).toBe(false);
  });

  it('apasarile repetate pe acelasi corp (acelasi grup, sub GROUP_MS) = un singur pas', () => {
    let t = 0;
    const h = new EditHistory<number>(() => t);
    h.record(0, 'nudge:a1');
    t += 100; h.record(1, 'nudge:a1');
    t += 100; h.record(2, 'nudge:a1');
    expect(h.undo(3)).toBe(0);
    expect(h.canUndo).toBe(false);
    // alt corp sau dupa pauza: pas nou
    h.record(10, 'nudge:a1');
    t += GROUP_MS + 1; h.record(11, 'nudge:a1');
    h.record(12, 'nudge:a2');
    expect(h.undo(13)).toBe(12);
    expect(h.undo(12)).toBe(11);
    expect(h.undo(11)).toBe(10);
  });

  it('limita de pasi si golirea', () => {
    const h = new EditHistory<number>();
    for (let i = 0; i < HISTORY_MAX + 5; i++) h.record(i);
    let n = 0;
    let cur = -1;
    while (true) { const p = h.undo(cur); if (p === null) break; cur = p; n++; }
    expect(n).toBe(HISTORY_MAX);
    h.record(1);
    h.clear();
    expect(h.canUndo || h.canRedo).toBe(false);
  });

  it('tastele: Ctrl+Z, Ctrl+Y, Ctrl+Shift+Z; nu in campurile de text', () => {
    const div = document.createElement('div');
    const input = document.createElement('input');
    const k = (key: string, o: Partial<KeyboardEvent> = {}, target: Element = div) => historyKey({ key, ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, target, ...o } as KeyboardEvent);
    expect(k('z')).toBe('undo');
    expect(k('Z', { shiftKey: true })).toBe('redo');
    expect(k('y')).toBe('redo');
    expect(k('z', { ctrlKey: false, metaKey: true })).toBe('undo');
    expect(k('z', {}, input)).toBeNull();
    expect(k('z', { ctrlKey: false })).toBeNull();
    expect(k('x')).toBeNull();
  });
});
