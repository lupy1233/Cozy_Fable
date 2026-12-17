/* OR-7b (docs/20 §OR-7b, regula 8) — anularea si refacerea editarilor facute in modul 3D al spatiului de lucru.
   Pastreaza ciornele de dinaintea fiecarei editari (cel mult HISTORY_MAX). O editare cu `group` egal cu al celei de dinainte,
   in GROUP_MS, se uneste cu ea (apasarile repetate de sageti pe acelasi corp = un singur pas). Traieste in afara React;
   se goleste la iesirea din 3D, la conflictul de salvare si la reincarcarea ciornei de pe server. */

export const HISTORY_MAX = 100;
export const GROUP_MS = 800;

export class EditHistory<D> {
  private past: D[] = [];
  private future: D[] = [];
  private lastGroup: string | null = null;
  private lastAt = -Infinity;
  private listeners = new Set<() => void>();
  private version = 0;

  constructor(private readonly now: () => number = () => Date.now()) {}

  /** `before` = ciorna de dinaintea editarii (cea primita de functia de editare) */
  record(before: D, group?: string | null): void {
    const t = this.now();
    const merge = !!group && group === this.lastGroup && t - this.lastAt <= GROUP_MS && this.past.length > 0;
    if (!merge) {
      this.past.push(before);
      if (this.past.length > HISTORY_MAX) this.past.shift();
    }
    this.future = [];
    this.lastGroup = group ?? null;
    this.lastAt = t;
    this.emit();
  }

  /** ciorna la care se intoarce (cea de acum trece in refacere); null = nimic de anulat */
  undo(current: D): D | null {
    const prev = this.past.pop();
    if (prev === undefined) return null;
    this.future.push(current);
    this.lastGroup = null;
    this.emit();
    return prev;
  }

  redo(current: D): D | null {
    const next = this.future.pop();
    if (next === undefined) return null;
    this.past.push(current);
    this.lastGroup = null;
    this.emit();
    return next;
  }

  clear(): void {
    if (!this.past.length && !this.future.length) return;
    this.past = [];
    this.future = [];
    this.lastGroup = null;
    this.emit();
  }

  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  getSnapshot = () => this.version;

  private emit() {
    this.version++;
    for (const fn of this.listeners) fn();
  }
}

/** Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z (si Cmd pe Mac); nu cand scrie omul intr-un camp (acolo anularea e a campului) */
export function historyKey(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey' | 'target'>): 'undo' | 'redo' | null {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return null;
  const t = e.target as (Element & { isContentEditable?: boolean }) | null;
  if (t && typeof t.closest === 'function' && (t.closest('input, textarea, select, [contenteditable="true"]') || t.isContentEditable)) return null;
  const k = e.key.toLowerCase();
  if (k === 'z') return e.shiftKey ? 'redo' : 'undo';
  if (k === 'y' && !e.shiftKey) return 'redo';
  return null;
}
