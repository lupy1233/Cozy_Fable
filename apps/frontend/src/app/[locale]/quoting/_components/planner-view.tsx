'use client';

import { buildScene, sceneView, type ScenePlacement } from '@marketplace/pricing';
import type { QuotingDraft } from '@marketplace/shared';
import dynamic from 'next/dynamic';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Camera, List, Loader2, Plus, Redo2, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toaster';
import { probeWebGl } from '@/components/production3d/webgl';
import type { Scene3dStats, ScenePreset, SceneQuality, SceneSnapshotFn } from '@/components/quoting3d/scene-canvas';
import { LostPicture } from '@/components/quoting3d/lost-picture';
import type { PlannerDragStats, PlannerPick } from '@/components/quoting3d/planner-canvas';
import type { EditHistory } from '@/lib/quoting/edit-history';
import {
  PLANNER_KEY_STEP_BIG_MM, PLANNER_KEY_STEP_MM, commitAdd, commitMove, commitSettle, nudge, overlappingKeys, plannerState, resolveMove,
  sideSummary, type PlannerScene,
} from '@/lib/quoting/planner';
import { workspaceSceneInput, workspaceVisuals } from '@/lib/quoting/scene-3d';
import type { QuotingCatalogItem, WorkspaceCabinetView } from '@/lib/quoting/types';
import { CABINET_TYPE_DEFS, addCabinet, roomAccepts, zoneOf, type OwnRules } from '@/lib/quoting/workspace-model';
import { PlannerChat } from './planner-chat';
import { useCabinetTypeName } from './type-names';

/* OR-7b (docs/20 §OR-7b) — planificatorul 3D: in locul listei, langa panoul corpului (care ramane in dreapta, cu zonele OR-Z).
   - clic pe corp = corpul se deschide in panou; tragerea il muta pe perete (magnet, fara suprapuneri), sagetile cu 10 / 100 mm;
   - fiecare mutare / adaugare e O editare a ciornei (locul, capetele, umplerile, perechile), deci pretul din bara de sus si
     lista se schimba in acelasi pas, iar anularea o ia inapoi intreaga;
   - doar citire (abonament expirat, Silver): se vede, se alege corpul (panoul e si el doar citire), nu se trage si nu se adauga. */

const PlannerCanvas = dynamic(() => import('@/components/quoting3d/planner-canvas'), {
  ssr: false,
  loading: () => <div className="grid h-full place-items-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>,
});

const PRESETS: ScenePreset[] = ['front', 'corner', 'top'];
type Edit = (fn: (d: QuotingDraft) => QuotingDraft, group?: string | null) => void;

export interface PlannerViewProps {
  draft: QuotingDraft;
  cabinets: readonly WorkspaceCabinetView[] | undefined;
  catalog: readonly QuotingCatalogItem[];
  readOnly: boolean;
  edit: Edit;
  history: EditHistory<QuotingDraft>;
  onUndo: () => void;
  onRedo: () => void;
  activeId: string | null;
  /** `quiet` = doar alege corpul (tragerea), fara sa deschida panoul pe ecranul ingust */
  onOpenCabinet: (id: string, quiet?: boolean) => void;
  onExit: () => void;
  /** OR-7c: proiectul (pentru chatul AI pe 3D); fara el chatul nu apare */
  projectId?: string;
  /** regulile firmei, pentru corpul adaugat aici */
  own?: OwnRules;
}

export function PlannerView({ draft, cabinets, catalog, readOnly, edit, history, onUndo, onRedo, activeId, onOpenCabinet, onExit, projectId, own }: PlannerViewProps) {
  const t = useTranslations('Planner3d');
  const ts = useTranslations('Scene3d');
  const typeName = useCabinetTypeName();
  const [webgl] = useState(() => probeWebGl());
  /* `run` se schimba la „Încearcă din nou”: imaginea se face de la capat */
  const [picture, setPicture] = useState({ run: 0, lost: false });
  const onContext = useCallback((alive: boolean) => setPicture((s) => ({ ...s, lost: !alive })), []);
  const [roomIndex, setRoomIndex] = useState(0);
  const [preset, setPreset] = useState<ScenePreset>('corner');
  const [presetNonce, setPresetNonce] = useState(0);
  const [quality, setQuality] = useState<SceneQuality>('quality');
  const [byCategory, setByCategory] = useState(false);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [addTip, setAddTip] = useState('');
  const snapshot = useRef<SceneSnapshotFn | null>(null);
  const onSnapshot = useCallback((fn: SceneSnapshotFn) => { snapshot.current = fn; }, []);
  const capture = () => {
    const url = snapshot.current?.();
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = `proiect-3d-${ri + 1}.png`;
    a.click();
  };
  useSyncExternalStore(history.subscribe, history.getSnapshot, history.getSnapshot);

  // scena din ciorna de ACUM (locurile) si din ultimul calcul (desenul corpurilor): o mutare se vede imediat
  const scene = useMemo<PlannerScene | null>(() => {
    if (!cabinets) return null;
    const input = workspaceSceneInput(draft, cabinets);
    return { rooms: buildScene(input.rooms, input.cabinets), cabinets: input.cabinets };
  }, [draft, cabinets]);
  const visuals = useMemo(() => workspaceVisuals(catalog), [catalog]);
  const view = useMemo(() => (scene ? sceneView(scene.rooms, visuals) : null), [scene, visuals]);
  const rooms = scene?.rooms ?? [];
  const ri = Math.min(roomIndex, Math.max(0, rooms.length - 1));
  const room = rooms[ri];
  useEffect(() => {
    if (roomIndex >= rooms.length && rooms.length) setRoomIndex(0);
  }, [roomIndex, rooms.length]);
  // corpurile din „Alte corpuri” (fara camera) nu au pereti de planificat
  const canEdit = !readOnly && !!room && room.id !== '';
  const st = useMemo(() => (scene && room && room.id ? plannerState(scene, draft, room.id) : null), [scene, room, draft]);

  const picks = useMemo<PlannerPick[]>(() => {
    if (!st) return [];
    const movable = new Map(st.pr.items.map((it) => [it.key, it.movable && !st.settled.has(it.key)] as const));
    const attached = new Map<string, number[]>();
    for (const it of st.drawn) if (it.host && it.index >= 0) attached.set(it.host, [...(attached.get(it.host) ?? []), it.index]);
    return st.drawn.filter((it) => it.index >= 0).map((it) => ({ index: it.index, key: it.key, box: it.box, movable: canEdit && (movable.get(it.key) ?? false), placement: it.placement, attached: attached.get(it.key) }));
  }, [st, canEdit]);
  const warnKeys = useMemo(() => {
    if (!st) return new Set<string>();
    const s = overlappingKeys({ ...st.pr, items: st.drawn });
    for (const k of st.settled.keys()) s.add(k);
    return s;
  }, [st]);
  const summary = useMemo(() => (st ? sideSummary(st.pr) : null), [st]);

  // corpul deschis in panou (din lista sau din 3D) e si cel ales in 3D
  useEffect(() => {
    if (!activeId) return;
    setSelectedKey((k) => (k && k.startsWith(`${activeId}:`) ? k : `${activeId}:0`));
  }, [activeId]);

  const select = useCallback((key: string, dragged = false) => {
    setSelectedKey(key);
    onOpenCabinet(key.slice(0, key.lastIndexOf(':')), dragged);
  }, [onOpenCabinet]);

  const resolve = useCallback((key: string, point: { x: number; z: number }) => (st && canEdit ? resolveMove(st.pr, key, point, 'drag')?.placement ?? null : null), [st, canEdit]);

  const commit = useCallback((key: string, placement: ScenePlacement, group: string | null = null): boolean => {
    if (!scene || !room || !canEdit) return false;
    let ok = false;
    edit((d) => {
      const s2 = plannerState(scene, d, room.id);
      const out = s2 ? commitMove(d, s2, key, placement) : null;
      if (!out) return d;
      ok = true;
      return out;
    }, group);
    if (!ok) toast.error(t('refused'));
    return ok;
  }, [scene, room, canEdit, edit, t]);

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!canEdit || !st || !selectedKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    const it = st.pr.items.find((i) => i.key === selectedKey);
    if (!it || !it.movable) return;
    e.preventDefault();
    // spre dreapta / stanga corpului, privit din fata lui
    const step = (e.shiftKey ? PLANNER_KEY_STEP_BIG_MM : PLANNER_KEY_STEP_MM) * (e.key === 'ArrowRight' ? 1 : -1);
    const r = it.placement.rot;
    const flip = it.placement.mirror ? -1 : 1;
    const ax = { x: Math.round(Math.cos((r * Math.PI) / 180)) * flip, z: -Math.round(Math.sin((r * Math.PI) / 180)) * flip };
    const res = nudge(st.pr, selectedKey, step * (Math.abs(ax.x) > 0.5 ? ax.x : ax.z));
    if (!res) return;
    const p = res.placement;
    if (Math.abs(p.x - it.placement.x) < 0.05 && Math.abs(p.z - it.placement.z) < 0.05) return; // lipit deja de obstacol
    commit(selectedKey, p, `nudge:${selectedKey}`);
  };

  // tipurile de pe perete pe care le primeste camera (jos / sus / coloane), dupa nume
  const types = useMemo(() => {
    const cam = room ? draft.camere.find((c) => c.id === room.id) : undefined;
    if (!cam) return [];
    return Object.keys(CABINET_TYPE_DEFS)
      .filter((tip) => roomAccepts(cam, tip) && ['base', 'wall', 'tall'].includes(zoneOf({ tip })))
      .map((tip) => ({ tip, name: typeName(tip) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'ro'));
  }, [room, draft.camere, typeName]);
  useEffect(() => {
    if (types.length && !types.some((x) => x.tip === addTip)) setAddTip(types[0].tip);
  }, [types, addTip]);

  const add = () => {
    if (!scene || !room || !canEdit || !addTip) return;
    let id: string | null = null;
    let placed = false;
    edit((d) => {
      const out = addCabinet(d, addTip, room.id, own);
      if (!out.id) return d;
      id = out.id;
      const s2 = plannerState(scene, out.draft, room.id);
      const withPlace = s2 ? commitAdd(out.draft, s2, out.id, selectedKey) : null;
      placed = !!withPlace;
      return withPlace ?? out.draft;
    });
    if (!id) return;
    if (!placed) toast.error(t('noSpace'));
    setSelectedKey(`${id}:0`);
    onOpenCabinet(id);
  };

  const settle = () => {
    if (!scene || !room || !canEdit) return;
    edit((d) => {
      const s2 = plannerState(scene, d, room.id);
      return s2 && s2.settled.size ? commitSettle(d, s2) : d;
    });
  };

  // masurarea pe placa video (raportul OR-7b): doar in dezvoltare
  const onStats = useCallback((s: Scene3dStats) => {
    if (process.env.NODE_ENV !== 'production') (window as unknown as { __scene3d?: Scene3dStats }).__scene3d = s;
  }, []);
  const onDragStats = useCallback((s: () => PlannerDragStats) => {
    if (process.env.NODE_ENV !== 'production') (window as unknown as { __plannerDrag?: () => PlannerDragStats }).__plannerDrag = s;
  }, []);

  const chip = (active: boolean) =>
    `inline-flex min-h-8 items-center gap-1 rounded-full border px-2.5 text-xs transition-colors max-lg:min-h-11 disabled:opacity-40 ${active ? 'border-walnut bg-walnut text-white' : 'border-border-2 bg-surface text-foreground hover:bg-walnut-soft'}`;
  const selectedName = selectedKey && st ? st.pr.items.find((i) => i.key === selectedKey) : null;

  return (
    // sub lg rama se deruleaza: pe un telefon scurt, chatul de sub scena ramanea in afara ei, de neatins cu degetul.
    // relative: textele doar pentru cititorul de ecran din ea ar lungi altfel pagina, care ar aluneca sub deget
    <section className="relative flex min-h-0 flex-col overflow-hidden rounded-lg border border-border bg-surface max-lg:overflow-y-auto max-lg:[&>*]:shrink-0" aria-label={t('title')} data-testid="planner">
      <div className="flex flex-wrap items-center gap-1.5 border-b border-border px-2 py-1.5" data-testid="planner-toolbar">
        <Button type="button" size="sm" variant="outline" onClick={onExit} data-testid="planner-exit" title={t('exitHint')}>
          <List className="h-4 w-4" aria-hidden />
          {t('exit')}
        </Button>
        {rooms.length > 1 && (
          <div className="flex flex-wrap gap-1" role="tablist" aria-label={ts('rooms')}>
            {rooms.map((r, i) => (
              <button key={r.id || i} type="button" role="tab" aria-selected={i === ri} className={chip(i === ri)}
                onClick={() => { setRoomIndex(i); setPresetNonce((n) => n + 1); }} data-testid={`planner-room-${i}`}>
                {r.name || ts('rooms')}
              </button>
            ))}
          </div>
        )}
        <div className="flex gap-1" role="group" aria-label={ts('views')}>
          {PRESETS.map((p) => (
            <button key={p} type="button" className={chip(preset === p)} aria-pressed={preset === p} onClick={() => { setPreset(p); setPresetNonce((n) => n + 1); }} data-testid={`planner-preset-${p}`}>
              {ts(`preset.${p}`)}
            </button>
          ))}
        </div>
        <div className="flex gap-1" role="group" aria-label={ts('quality.label')}>
          {(['fast', 'quality'] as const).map((q) => (
            <button key={q} type="button" className={chip(quality === q)} aria-pressed={quality === q} onClick={() => { if (q === quality) return; setQuality(q); setPicture((s) => ({ ...s, lost: false })); }} data-testid={`planner-quality-${q}`}>
              {ts(`quality.${q}`)}
            </button>
          ))}
        </div>
        <button type="button" className={chip(byCategory)} aria-pressed={byCategory} onClick={() => setByCategory((v) => !v)} data-testid="planner-colors-category">
          {ts('colors.category')}
        </button>
        <button type="button" className={chip(false)} onClick={capture} disabled={!webgl || picture.lost} data-testid="planner-capture">
          <Camera className="h-3.5 w-3.5" aria-hidden />
          {t('capture')}
        </button>
        {!readOnly && (
          <>
            <div className="flex gap-1" role="group" aria-label={t('history')}>
              <button type="button" className={chip(false)} onClick={onUndo} disabled={!history.canUndo} title={t('undoHint')} aria-label={t('undo')} data-testid="planner-undo">
                <Undo2 className="h-3.5 w-3.5" aria-hidden />
              </button>
              <button type="button" className={chip(false)} onClick={onRedo} disabled={!history.canRedo} title={t('redoHint')} aria-label={t('redo')} data-testid="planner-redo">
                <Redo2 className="h-3.5 w-3.5" aria-hidden />
              </button>
            </div>
            {canEdit && types.length > 0 && (
              <div className="flex items-center gap-1">
                <select className="h-8 max-w-[11rem] rounded-md border border-border-2 bg-surface px-1.5 text-xs" value={addTip} onChange={(e) => setAddTip(e.target.value)} aria-label={t('addType')} data-testid="planner-add-type">
                  {types.map((x) => <option key={x.tip} value={x.tip}>{x.name}</option>)}
                </select>
                <button type="button" className={chip(false)} onClick={add} data-testid="planner-add">
                  <Plus className="h-3.5 w-3.5" aria-hidden />
                  {t('add')}
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {canEdit && st && st.settled.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b border-border bg-amber-50 px-3 py-1.5 text-xs" data-testid="planner-unplaced">
          <span>{t('unplaced', { n: st.settled.size })}</span>
          <button type="button" className={chip(false)} onClick={settle} data-testid="planner-settle">{t('settle')}</button>
        </div>
      )}
      {readOnly && (
        <div className="border-b border-border bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground" data-testid="planner-readonly">{t('readOnly')}</div>
      )}

      <div
        // pe o fereastra scunda scena e mai mica de 280 px: pe telefonul tinut pe lat, ca degetul sa aiba loc langa ea (ea opreste orice
        // deslizare); pe laptop, ca raspunsul din chat sa se vada
        className="relative min-h-[min(280px,calc(100dvh-240px))] flex-1 bg-[#f7f3ec] lg:min-h-[clamp(120px,calc(100dvh-400px),280px)] outline-none focus-visible:ring-2 focus-visible:ring-walnut"
        tabIndex={0}
        onKeyDown={onKeyDown}
        aria-label={canEdit ? t('canvasHint') : t('canvasHintReadOnly')}
        data-testid="planner-stage"
      >
        {!view || !room ? (
          <div className="grid h-full place-items-center p-6 text-center text-sm text-muted-foreground" data-testid="planner-empty">{cabinets ? ts('empty') : <Loader2 className="h-6 w-6 animate-spin" />}</div>
        ) : !webgl ? (
          <div className="grid h-full place-items-center p-6 text-center text-sm text-muted-foreground" data-testid="planner-no-webgl">{ts('noWebgl')}</div>
        ) : (
          <PlannerCanvas key={picture.run} view={view} roomIndex={ri} preset={preset} presetNonce={presetNonce} quality={quality} byCategory={byCategory}
            picks={picks} selectedKey={selectedKey} warnKeys={warnKeys} editable={canEdit} onSelect={select} resolve={resolve}
            onCommit={(k, p) => commit(k, p)} onStats={onStats} onSnapshot={onSnapshot} onDragStats={onDragStats} onContext={onContext} />
        )}
        {picture.lost && <LostPicture onRetry={() => setPicture((s) => ({ run: s.run + 1, lost: false }))} />}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-border px-3 py-1.5 text-xs" data-testid="planner-footer">
        <span className="text-muted-foreground">{canEdit ? t('hint') : t('hintReadOnly')}</span>
        {summary && (
          <span className="flex gap-3 font-mono" data-testid="planner-summary">
            <span title={t('endPanelsHint')}>{t('endPanels', { n: summary.endPanels })}</span>
            <span title={t('fillersHint')}>{t('fillers', { n: summary.fillers })}</span>
            <span title={t('pairsHint')}>{t('pairs', { n: summary.pairs })}</span>
          </span>
        )}
        {selectedName && selectedName.movable && canEdit && <span className="sr-only" aria-live="polite">{t('selected')}</span>}
      </div>
      {projectId && <PlannerChat projectId={projectId} draft={draft} roomId={room && room.id ? room.id : null} readOnly={readOnly} edit={edit} />}
    </section>
  );
}
