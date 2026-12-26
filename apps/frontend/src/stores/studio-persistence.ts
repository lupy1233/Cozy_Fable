import { readStudioDraftData, repairStudioDraftData, type StudioRepairReport } from '@marketplace/shared';
import type { PersistStorage, StateStorage, StorageValue } from 'zustand/middleware';

// copia originala a unei ciorne reparate; se scrie inainte de orice suprascriere
export const STUDIO_COPY_KEY = 'mm_studio_v3_copie';

export interface StudioRecovery {
  report: StudioRepairReport;
}

const RECOVERY_COUNTS = ['pieces', 'placements', 'openings', 'scenes', 'sizes', 'names'] as const;

// anuntul reparatiei ramane pe disc pana il inchide omul; citit inapoi doar daca are forma lui
export function readStudioRecovery(value: unknown): StudioRecovery | null {
  const report = (value as StudioRecovery | null | undefined)?.report as Partial<StudioRepairReport> | undefined;
  if (!report || typeof report !== 'object') return null;
  const count = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : 0);
  const counts = Object.fromEntries(RECOVERY_COUNTS.map((key) => [key, count(report[key])])) as Record<(typeof RECOVERY_COUNTS)[number], number>;
  return { report: { ...counts, house: report.house === true } };
}

// Cheie noua: taburile vechi continua sa scrie doar copia lor v1/v2.
// Copia istorica ramane disponibila pentru recuperare si rollback.
export function studioVersionedStorage(storage: StateStorage, onError: () => void, onRecovery?: (recovery: StudioRecovery) => void): StateStorage {
  let blocked = false;
  const fail = () => { blocked = true; onError(); };
  const write = (operation: () => unknown) => {
    if (blocked) return;
    try {
      const result = operation();
      if (result) return Promise.resolve(result).catch(() => { fail(); });
    } catch { fail(); }
  };
  return {
    getItem: async (name) => {
      try {
        const current = await storage.getItem(name);
        const raw = current ?? await storage.getItem('mm_studio_v1');
        if (!raw) return null;
        const envelope = JSON.parse(raw);
        if (![1, 2, 3].includes(envelope.version)) throw new Error('Unsupported version');
        let state = envelope.state;
        if (envelope.version === 1) state = {
          ...state,
          scenes: [{ id: 'legacy-room', name: 'Camera 1', room: { widthM: 4.2, depthM: 3.4, wallHeightM: 2.6, wallColor: 'VAR', floorColor: 'STEJAR', ...(state.room ?? {}) }, placements: state.placements ?? [], openings: [] }],
          activeSceneId: 'legacy-room',
        };
        const draft = { version: envelope.version === 3 ? 3 : 2, pieces: state.pieces ?? {}, scenes: state.scenes, activeSceneId: state.activeSceneId, ...(state.house ? { house: state.house } : {}) };
        let data;
        try {
          data = readStudioDraftData(draft, true);
        } catch (error) {
          const repaired = repairStudioDraftData(draft);
          if (!repaired) throw error;
          // intai copia originala: daca ea nu se poate scrie, nu suprascriem nimic (ramane blocat, ca pana acum)
          // fara legatura cu ciorna din cont: aceea dispare la deconectare, deci nu ramane nici in copie
          await storage.setItem(STUDIO_COPY_KEY, JSON.stringify({ ...envelope, state: { ...envelope.state, accountDraft: undefined } }));
          data = repaired.data;
          onRecovery?.({ report: repaired.report });
        }
        return JSON.stringify({ version: 3, state: {
          ...state, ...data,
          // un plan de casa care n-a mai putut fi reparat nu ramane nici in memorie
          house: data.house,
          recovery: readStudioRecovery(state.recovery),
          // „pereti intregi” era implicit si se salva la oricine; ramane doar pentru cine l-a ales
          cutawayWalls: state.wallsChosen === true ? state.cutawayWalls === true : true,
          wallsChosen: state.wallsChosen === true,
          magnet: state.magnet !== false,
          quality: state.quality === 'quality' || state.quality === 'fast' ? state.quality : 'auto',
        } });
      } catch {
        fail();
        // Arunca pentru ca rehidratarea sa nu considere datele absente.
        throw new Error('Studio data is preserved but cannot be read by this version');
      }
    },
    setItem: (name, value) => write(() => storage.setItem(name, value)),
    removeItem: (name) => write(() => storage.removeItem(name)),
  };
}

// --- Scrierea in timpul unui gest ---------------------------------------------------------------
// Cat timp un gest tine scrierile, se pastreaza doar ultima stare; ea ajunge pe disc o singura data, la sfarsit.
let holds = 0;
let pending: (() => unknown) | null = null;

function flushStudioWrites(): void {
  const write = pending;
  pending = null;
  write?.();
}

// un gest e in curs in fila asta
export const studioWritesHeld = (): boolean => holds > 0;

export function holdStudioWrites(): () => void {
  holds++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holds--;
    if (holds === 0) flushStudioWrites();
  };
}

// Gestul se termina oriunde ar cadea degetul: tine scrierile pana la pointerup / pointercancel.
export function holdStudioWritesUntilPointerUp(): void {
  const release = holdStudioWrites();
  const end = () => {
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    window.removeEventListener('blur', end);
    // dupa ascultatorii gestului (ultima schimbare intra in aceeasi scriere)
    queueMicrotask(release);
  };
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
  window.addEventListener('blur', end);
}

if (typeof window !== 'undefined') {
  // fila inchisa sau trimisa in fundal in mijlocul gestului
  window.addEventListener('pagehide', flushStudioWrites);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushStudioWrites(); });
}

// Aceleasi referinte = nimic nou de scris (selectie, mesaje, panouri). Planul casei e refacut la fiecare citire a starii.
function sameState(a: Record<string, unknown> | null, b: Record<string, unknown>): boolean {
  if (!a) return false;
  return Object.keys(b).every((key) => a[key] === b[key] || (key === 'house' && JSON.stringify(a[key]) === JSON.stringify(b[key])));
}

// Pana cand ciorna de pe disc ajunge in memorie nu se scrie nimic: starea de pornire e o camera goala.
let loading = false;
export function setStudioLoading(value: boolean): void { loading = value; }

// Ultima stare aflata pe disc, asa cum o are fila asta in memorie.
let last: Record<string, unknown> | null = null;
// Dupa ce fila a preluat desenul din cealalta, dar si-a pastrat camera si panoul, ea tot nu are nimic nou de scris:
// altfel prima schimbare marunta (un mesaj inchis) ar trimite celeilalte file un ecou, iar aceea inapoi, la nesfarsit.
export function setStudioSaved(state: Record<string, unknown>): void { last = state; }

export function studioPersistStorage<S>(getStorage: () => StateStorage): PersistStorage<S> | undefined {
  let storage: StateStorage;
  try { storage = getStorage(); } catch { return undefined; }
  last = null;
  return {
    getItem: async (name) => {
      const raw = await storage.getItem(name);
      if (!raw) return null;
      const value = JSON.parse(raw) as StorageValue<S>;
      // ce tocmai s-a citit nu se scrie inapoi neschimbat (cealalta fila ar primi ecoul propriei salvari)
      last = value.state as Record<string, unknown>;
      return value;
    },
    setItem: (name, value) => {
      const state = value.state as Record<string, unknown>;
      if (loading || sameState(last, state)) return;
      last = state;
      const write = () => storage.setItem(name, JSON.stringify(value));
      if (holds > 0) { pending = write; return; }
      pending = null;
      return write();
    },
    removeItem: (name) => { last = null; pending = null; return storage.removeItem(name); },
  };
}
