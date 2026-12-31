'use client';
import { HouseEditor } from './house-editor';
import { withFrontStyleRule } from '@/components/configurator/piece3d/front-style';
import { useDialogFocus } from '@/hooks/use-dialog-focus';

import {
  defaultPieceConfig,
  editPieceConfig,
  normalizePieceConfig,
  pieceElevation,
  PIECE3D_KINDS,
  STUDIO_MAX_OPENINGS_PER_SCENE,
  STUDIO_MAX_PIECES,
  STUDIO_MAX_PLACEMENTS_PER_SCENE,
  type Piece3dKind,
  type PieceConfig3d,
} from '@marketplace/shared';
import {
  ArrowLeftRight,
  BrickWall,
  Camera,
  Check,
  Copy,
  FolderOpen,
  Eye,
  EyeOff,
  House,
  Minus,
  SlidersHorizontal,
  Sofa,
  GripVertical,
  HelpCircle,
  Loader2,
  Maximize2,
  Minimize2,
  Pencil,
  Plus,
  Redo2,
  RotateCw,
  Ruler,
  Save,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import { useFormatter, useTranslations } from 'next-intl';
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link } from '@/i18n/routing';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { toast } from '@/components/ui/toaster';
import { ApiError } from '@/lib/api';
import { useSlaDateFormat } from '@/lib/sla-deadline';
import { useMe } from '@/hooks/use-auth';
import {
  useDeleteStudioDraft,
  useLoadStudioDraft,
  useSaveStudioDraft,
  useStudioDrafts,
} from '@/hooks/use-studio-drafts';
import { Configurator3dStep } from '@/components/configurator/piece3d/dynamic';
import { stableKey } from '@/stores/snapshot3d';
import { holdStudioWritesUntilPointerUp } from '@/stores/studio-persistence';
import {
  OPENING_DIM_LIMITS,
  openingSize,
  placementHalfExtents,
  STUDIO_MAX_SCENES,
  STUDIO_OPENING_KINDS,
  STUDIO_ROOM_LIMITS,
  useActiveScene,
  useStudioStore,
  wallLength,
  type StudioDropPayload,
  type StudioNotice,
  type StudioOpening,
  type StudioOpeningKind,
  type StudioPiece,
  type StudioPlacement,
  type StudioQuality,
  type StudioRoom,
} from '@/stores/studio-store';
import { cn } from '@/lib/utils';
import { startOwnRoom, useSeenOnFirstChange, useStudioStart } from './first-visit';
import { onFullScreen } from './full-screen';
import { FLOOR_COLORS, FLOOR_PATTERNS, floorStyleOf, floorValue, WALL_COLORS, type FloorPattern } from './palette';
import { OpeningPreview, PiecePreview } from './previews';
import { roomChecks } from './room-checks';
import { isSampleRoom } from './sample-room';
import { SendToQuotingButton } from './send-to-quoting';
import { SendToRequestButton } from './send-to-request';
import { ArOnPhone, ArPiece, ArRoom } from './studio-ar';
import { StudioChecksPanel } from './studio-checks';
import { isDragging, useDraggedSpot, useStudioDrag } from './studio-drag';
import { useSliderKeys } from './slider-keys';
import { StudioFirstCard } from './studio-first-card';
import { photoFile, roomPicture, savePhoto } from './studio-photo';
import { StudioRecoveryNotice } from './studio-recovery';
import { StudioMorePanel, StudioViewBar } from './studio-view-bar';
import { useStudioView } from './studio-view';
import { barAction, barSheet, cellAction, cornerAction, dockAction } from './toolbar-style';
import { StudioTutorial, tutorialTargetFor, type TutorialPhase } from './tutorial';
import { useBars } from './use-bars';

// Studio 3D — "modul Sims" al platformei: joc de amenajare SEPARAT de
// formular. Biblioteca de piese (create cu acelasi configurator 3D ca in
// wizard) + camere multiple (scene) cu usi si ferestre, intre care te plimbi
// din taburi. Butonul "Adauga in cerere" varsa corpurile din camera curenta
// in configurator (cate o camera-piesa cu config3d precompletat).

const RoomCanvas = dynamic(() => import('./room-canvas'), {
  ssr: false,
  loading: () => (
    <div className="grid h-full w-full place-items-center bg-surface-2">
      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
    </div>
  ),
});

// piesa-carcasa → tipul de camera din configurator (flow-urile v3 cu config3d)
const cm = (v: number) => Math.round(v * 100);
// ecranele pe care panourile stau jos, pe toata latimea
const onPhone = () => !!window.matchMedia?.('(max-width: 639.98px)').matches;

// Incuietoare numarata pe scrollul paginii: fullscreen-ul si editorul de piesa
// o pot tine SIMULTAN, iar eliberarile in ORICE ordine (ex. browserul iese
// singur din fullscreen nativ cat timp editorul e inca deschis) nu lasa
// body-ul intepenit pe overflow:hidden, cum o faceau perechile save/restore.
let bodyScrollLocks = 0;
function lockBodyScroll(): () => void {
  if (++bodyScrollLocks === 1) document.body.style.overflow = 'hidden';
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--bodyScrollLocks === 0) document.body.style.overflow = '';
  };
}

interface EditorState {
  pieceId?: string;
  // camera in care intra piesa noua: cea din momentul deschiderii (alta fila o poate sterge intre timp)
  roomId: string;
  kind: Piece3dKind | null;
  name: string;
  config: PieceConfig3d | null;
}

const never = () => () => {};
// o fereastra a kitului deschisa peste Studio (intrebarea de la trimitere, drumul spre telefon, trimiterea in Ofertare): isi tine
// singura starea, deci se intreaba pagina
const kitWindowOpen = () => document.querySelector('[role="dialog"][data-state="open"]') !== null;

// ferestrele Studioului au forma foilor de pe paginile clientului: vin de jos pe telefon, stau in mijloc in rest
const veil = 'fixed inset-0 flex items-end justify-center bg-foreground/45 sm:items-center sm:p-4 motion-safe:animate-in motion-safe:fade-in';
const windowSheet = 'flex w-full flex-col overflow-hidden rounded-t-2xl bg-surface shadow-lg pb-[env(safe-area-inset-bottom)] sm:rounded-xl sm:pb-0';
const windowTitle = 'min-w-0 text-balance break-words font-serif text-2xl leading-[1.2]';
const windowClose = 'grid size-11 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut';

const sizeOf = (c: PieceConfig3d) => `${cm(c.widthM)}×${cm(c.heightM)}×${cm(c.depthM)} cm`;

// amprenta piesei din editor; configuratorul poate rescrie configul la deschidere fara ca omul sa fi schimbat ceva
/** piesa noua, asa cum o tine editorul: trecuta deja prin regulile lui. Altfel s-ar deschide cu o corectura pe care n-a cerut-o nimeni si
 *  ar intreba „inchizi fara sa salvezi?” desi nu s-a atins nimic */
const startConfig = (kind: Piece3dKind) => withFrontStyleRule(kind, editPieceConfig(kind, defaultPieceConfig(kind)));
/** „Camera e goala acum”, cu „Anuleaza”: un singur mesaj, care se inchide cand se deschide editorul */
const EMPTIED_TOAST = 'studio-emptied';
const editorKey = (e: EditorState) => (e.kind ? stableKey([e.name.trim(), normalizePieceConfig(e.kind, e.config ?? defaultPieceConfig(e.kind))]) : '');

const NOTICE_TEXT: Record<StudioNotice, { key: string; max?: number }> = {
  FURNITURE: { key: 'workspace.collisionFurniture' },
  ROOM_BOUNDS: { key: 'workspace.collisionRoomBounds' },
  NO_SPACE: { key: 'workspace.collisionNoSpace' },
  HOUSE_ROOMS: { key: 'workspace.collisionHouseRooms' },
  PIECE_LIMIT: { key: 'workspace.collisionPieceLimit', max: STUDIO_MAX_PIECES },
  PLACEMENT_LIMIT: { key: 'workspace.collisionPlacementLimit', max: STUDIO_MAX_PLACEMENTS_PER_SCENE },
  OPENING_LIMIT: { key: 'workspace.collisionOpeningLimit', max: STUDIO_MAX_OPENINGS_PER_SCENE },
  OPENING_SPACE: { key: 'noSpaceForOpening' },
  SCENE_LIMIT: { key: 'workspace.collisionSceneLimit', max: STUDIO_MAX_SCENES },
};

function PieceEditorDialog({
  editor,
  onChange,
  onSave,
  onClose,
}: {
  editor: EditorState;
  onChange: (patch: Partial<EditorState>) => void;
  onSave: () => void;
  onClose: () => void;
}) {
  const t = useTranslations('Studio');
  const dialogRef = useDialogFocus(onClose);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => lockBodyScroll(), []);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={editor.pieceId ? t('editorEdit') : t('editorNew')}
      ref={dialogRef}
      tabIndex={-1}
      onClick={onClose}
      className={cn(veil, 'z-50')}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={cn(windowSheet, 'max-h-[calc(100dvh-0.75rem)] max-w-5xl sm:max-h-[94vh]')}
      >
        <div className="flex items-center justify-between gap-3 border-b border-border py-2 pl-4 pr-2 sm:pl-6 sm:pr-3">
          <h3 className={windowTitle}>
            {editor.pieceId ? t('editorEdit') : t('editorNew')}
          </h3>
          <button type="button" onClick={onClose} aria-label={t('close')} className={windowClose}>
            <X aria-hidden className="size-5" />
          </button>
        </div>

        <div className="min-h-0 overflow-y-auto overscroll-contain p-4 sm:px-6">
          {editor.kind == null ? (
            <div className="flex flex-col gap-3">
              <p className="text-lead text-muted-foreground">{t('pickKind')}</p>
              {/* cartonasele variantelor: elevatia reala a configului implicit,
                  desenata din modelul parametric — nu iconite generice */}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {PIECE3D_KINDS.map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    onClick={() =>
                      onChange({ kind, config: startConfig(kind), name: t(`kinds.${kind}`) })
                    }
                    className="flex flex-col items-center gap-2 rounded-xl border border-border-2 bg-surface-2/60 px-3 py-4 transition-colors hover:border-walnut/50 hover:bg-walnut-soft/50"
                  >
                    <PiecePreview
                      kind={kind}
                      config={startConfig(kind)}
                      className="h-16 w-full"
                    />
                    <span className="text-sm font-medium">{t(`kinds.${kind}`)}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <div className="max-w-sm">
                <label className="mb-1 block text-sm font-medium" htmlFor="studio-piece-name">
                  {t('nameLabel')}
                </label>
                <Input
                  id="studio-piece-name"
                  value={editor.name}
                  onChange={(e) => onChange({ name: e.target.value })}
                  placeholder={t('namePlaceholder')}
                  maxLength={60}
                />
              </div>
              <Configurator3dStep
                piece={editor.kind}
                value={editor.config ?? undefined}
                onChange={(config) => onChange({ config })}
              />
            </div>
          )}
        </div>

        {editor.kind != null && (
          <div className="flex items-center justify-end gap-2.5 border-t border-border px-4 py-3 sm:px-6">
            <Button variant="outline" size="lg" onClick={onClose}>
              {t('cancel')}
            </Button>
            <Button variant="walnut" size="lg" onClick={onSave} className="max-sm:flex-1">
              {t('save')}
            </Button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

// butoanele cu text din panoul selectiei (piesa sau gol selectat)
const selectionAction = cn(cellAction, 'sm:h-10 sm:border sm:border-border-2 sm:bg-surface sm:px-2');

// Un buton din bara de jos. Pe telefon e o celula (iconita si, sub ea, un singur cuvant), ca toate sa incapa la vedere.
// `short` = cuvantul de pe telefon; `tablet` = si pe tableta, unde textul intreg nu mai incape
function DockButton({ icon: Icon, name, text = name, short = text, tablet = false, className, ...button }: {
  icon: typeof Plus; name: string; text?: string; short?: string; tablet?: boolean;
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'name' | 'type'>) {
  return (
    <button type="button" aria-label={name} title={text} {...button} className={cn(dockAction, className)}>
      <Icon aria-hidden />
      <span className={cn('max-sm:min-w-[2.125rem]', tablet ? 'lg:hidden' : 'sm:hidden')}>{short}</span>
      <span className={tablet ? 'max-lg:hidden' : 'max-sm:hidden'}>{text}</span>
    </button>
  );
}

// actiunile-text ale unui rand din biblioteca (design 2026-11: fara butoane doar-cu-iconita)
const rowAction =
  'inline-flex min-h-8 items-center rounded-sm text-ui font-medium underline-offset-2 max-sm:min-h-11 transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut';

function LibraryRow({
  piece,
  placedCount,
  selected,
  onPlace,
  onEdit,
  onDelete,
  onGrab,
}: {
  piece: StudioPiece;
  // de cate ori e asezata piesa in camera curenta
  placedCount: number;
  // piesa selectata in scena: randul ei e evidentiat
  selected: boolean;
  onPlace: () => void;
  onEdit: () => void;
  onDelete: () => void;
  // ridicarea piesei de pe rand (drag & drop spre camera, feedback PO r4)
  onGrab: (e: React.PointerEvent) => void;
}) {
  const t = useTranslations('Studio');
  return (
    <li
      title={t('dragToPlace')}
      // cu degetul, randul deruleaza lista; piesa se ridica de pe plansa ei (touch-none)
      onPointerDown={(e) => { if (e.pointerType !== 'touch' || (e.target as HTMLElement).closest('[data-grab]')) onGrab(e); }}
      className={cn(
        'cursor-grab select-none rounded-lg border px-2.5 pb-1 pt-2.5 transition-colors',
        selected ? 'border-walnut bg-surface-2' : 'border-border bg-surface hover:border-border-2',
      )}
    >
      <div className="flex items-center gap-3">
      {/* plansa piesei: elevatia reala, in finisajul ei */}
      <span data-grab title={t('dragHandle', { name: piece.name })} className="relative grid h-16 w-16 shrink-0 touch-none place-items-center rounded-md border border-border bg-surface-2 p-1">
        <PiecePreview kind={piece.kind} config={piece.config} className="h-full w-full" />
        <GripVertical aria-hidden className="absolute -left-0.5 top-1/2 hidden h-4 w-4 -translate-y-1/2 text-muted-foreground/70 [@media(pointer:coarse)]:block" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="truncate text-sm font-semibold leading-tight">{piece.name}</p>
        <p className="text-xs tabular-nums text-muted-foreground">
          {t(`kinds.${piece.kind}`)} · {cm(piece.config.widthM)}×{cm(piece.config.heightM)}×
          {cm(piece.config.depthM)} cm
        </p>
        {placedCount > 0 && (
          <p className="inline-flex items-center gap-1 text-xs font-medium text-sage-ink">
            <Check aria-hidden className="h-3 w-3" strokeWidth={3} />
            {t('inRoom', { count: placedCount })}
          </p>
        )}
      </div>
      </div>
        <div className="mt-1 flex flex-wrap justify-between gap-x-3">
          <button type="button" aria-label={t('place')} onClick={onPlace} className={cn(rowAction, 'text-walnut')}>
            {t('place')}
          </button>
          <button type="button" aria-label={t('edit')} onClick={onEdit} className={cn(rowAction, 'text-walnut')}>
            {t('edit')}
          </button>
          <button
            type="button"
            aria-label={t('delete')}
            onClick={onDelete}
            className={cn(rowAction, 'text-muted-foreground hover:text-crimson')}
          >
            {t('delete')}
          </button>
        </div>
    </li>
  );
}

// Fereastra modala compacta a studioului — inlocuieste prompt()/confirm() de
// browser (feedback PO r2, itemul 5): aceeasi identitate ca restul dialogurilor.
function StudioModal({
  label,
  onClose,
  children,
}: {
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialogRef = useDialogFocus(onClose);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={label}
      ref={dialogRef}
      tabIndex={-1}
      onClick={onClose}
      className={cn(veil, 'z-[60]')}
    >
      <div onClick={(e) => e.stopPropagation()} className={cn(windowSheet, 'max-w-md')}>
        <div className="p-5 sm:p-6">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

function ConfirmDialog({
  title,
  body,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onClose,
}: {
  title: string;
  body?: string;
  confirmLabel: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const t = useTranslations('Studio');
  return (
    <StudioModal label={title} onClose={onClose}>
      <h3 className={windowTitle}>{title}</h3>
      {body && <p className="mt-2 text-pretty text-lead text-muted-foreground">{body}</p>}
      <div className="mt-5 flex flex-wrap justify-end gap-2.5">
        <Button variant="outline" size="lg" onClick={onClose}>
          {cancelLabel ?? t('cancel')}
        </Button>
        <Button
          variant="destructive"
          size="lg"
          onClick={() => {
            onConfirm();
            onClose();
          }}
        >
          {confirmLabel}
        </Button>
      </div>
    </StudioModal>
  );
}

function NameDialog({
  title,
  initial,
  submitLabel,
  onSubmit,
  onClose,
}: {
  title: string;
  initial: string;
  submitLabel: string;
  onSubmit: (name: string) => void;
  onClose: () => void;
}) {
  const t = useTranslations('Studio');
  const [name, setName] = useState(initial);
  const submit = () => {
    if (!name.trim()) return;
    onSubmit(name.trim());
    onClose();
  };
  return (
    <StudioModal label={title} onClose={onClose}>
      <h3 className={windowTitle}>{title}</h3>
      <Input
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') submit();
        }}
        maxLength={60}
        className="mt-3"
      />
      <div className="mt-5 flex justify-end gap-2.5">
        <Button variant="outline" size="lg" onClick={onClose}>
          {t('cancel')}
        </Button>
        <Button variant="walnut" size="lg" disabled={!name.trim()} onClick={submit}>
          {submitLabel}
        </Button>
      </div>
    </StudioModal>
  );
}

// Camp numeric compact pentru o distanta in cm (feedback PO r5: cu dragul e
// greu sa nimeresti fix; aici scrii exact cati cm vrei pana la perete).
// Draftul local se comite pe blur/Enter; parintele re-cheieaza campul cand
// valoarea se schimba din alta parte (drag), ca sa ramana sincron.
function GapField({
  label,
  valueM,
  onCommit,
}: {
  label: string;
  valueM: number;
  onCommit: (m: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = (raw: string) => {
    const v = Number(raw);
    if (raw.trim() !== '' && Number.isFinite(v) && v >= 0) onCommit(v / 100);
    setDraft(null);
  };
  // unitatea (cm) sta in titlul grupului de campuri
  return (
    <label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
      <span className="truncate">{label}</span>
      <input
        type="number"
        min={0}
        value={draft ?? String(cm(valueM))}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit((e.target as HTMLInputElement).value);
        }}
        className="h-10 w-full rounded-md border border-border-2 bg-surface px-2.5 max-sm:h-11 max-sm:px-1.5 text-sm tabular-nums text-foreground focus-visible:border-foreground focus-visible:outline-none"
      />
    </label>
  );
}

// Distantele piesei selectate pana la pereti; in timpul tragerii urmeaza piesa (asculta doar previzualizarea ei).
function SelectionGaps({ placement, piece, room, onMove }: {
  placement: StudioPlacement;
  piece: StudioPiece;
  room: StudioRoom;
  onMove: (x: number, z: number) => void;
}) {
  const t = useTranslations('Studio');
  const spot = useDraggedSpot(placement.id) ?? placement;
  const { hx, hz } = placementHalfExtents(piece.config, spot.rotation);
  const { widthM: w, depthM: d } = room;
  return (
    <div className="border-t border-border pt-3 max-sm:pt-1.5">
      <fieldset key={`${placement.id}:${spot.x}:${spot.z}:${spot.rotation}`} className="grid min-w-0 grid-cols-2 gap-2.5 max-sm:grid-cols-4 max-sm:gap-1.5">
        <legend className="label mb-2 max-sm:mb-0.5">{t('gapsLabel')}</legend>
        <GapField label={t('gapLeft')} valueM={spot.x - hx + w / 2} onCommit={(g) => onMove(-w / 2 + g + hx, spot.z)} />
        <GapField label={t('gapRight')} valueM={w / 2 - (spot.x + hx)} onCommit={(g) => onMove(w / 2 - g - hx, spot.z)} />
        <GapField label={t('gapBack')} valueM={spot.z - hz + d / 2} onCommit={(g) => onMove(spot.x, -d / 2 + g + hz)} />
        <GapField label={t('gapFront')} valueM={d / 2 - (spot.z + hz)} onCommit={(g) => onMove(spot.x, d / 2 - g - hz)} />
      </fieldset>
    </div>
  );
}

// Slider compact pentru o dimensiune a golului selectat (cm) — folosit in
// panoul plutitor; variantele ne-ajustabile (min == max) nu primesc slider.
function OpeningDimSlider({
  label,
  min,
  max,
  valueM,
  onValueM,
  onGestureStart,
}: {
  label: string;
  min: number;
  max: number;
  valueM: number;
  onValueM: (v: number) => void;
  onGestureStart?: () => void;
}) {
  const onSliderKey = useSliderKeys(onGestureStart);
  return (
    <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <span className="w-14 truncate text-right">{label}</span>
      <input
        type="range"
        min={cm(min)}
        max={cm(max)}
        step={1}
        value={cm(valueM)}
        onPointerDown={() => { holdStudioWritesUntilPointerUp(); onGestureStart?.(); }}
        onKeyDown={onSliderKey}
        onChange={(e) => onValueM(Number(e.target.value) / 100)}
        className="w-24 accent-[hsl(var(--walnut))] max-sm:!h-11 max-sm:w-auto max-sm:min-w-0 max-sm:flex-1"
      />
      <span className="w-12 tabular-nums">{cm(valueM)} cm</span>
    </label>
  );
}

// pozitia panoului ramane in cadru: minim 4px fata de fiecare margine. Jos stau bara de unelte si, deasupra ei, bara
// vederii: tras sub ea (pe telefon are toata latimea), panoul micsorat nu s-ar mai putea deschide
function clampPanelPos(
  container: HTMLElement,
  panel: HTMLElement | null,
  p: { x: number; y: number },
): { x: number; y: number } {
  if (!panel) return p;
  const x = Math.min(Math.max(p.x, 4), Math.max(4, container.clientWidth - panel.offsetWidth - 4));
  const frame = container.getBoundingClientRect();
  const bar = container.parentElement?.querySelector('[data-studio-slot]')?.getBoundingClientRect();
  const overBar = !!bar && bar.height > 0 && x + panel.offsetWidth > bar.left - frame.left - 8 && x < bar.right - frame.left + 8;
  const bottom = overBar ? Math.max(80, frame.bottom - bar.top + 8) : 80;
  return { x, y: Math.min(Math.max(p.y, 76), Math.max(76, container.clientHeight - panel.offsetHeight - bottom)) };
}

// Cochilia panourilor plutitoare din fereastra 3D (piesa/gol selectat).
// Feedback PO: panoul de sus poate acoperi exact ce vrei sa vezi — manerul
// din stanga il muta oriunde in canvas (dublu-click = inapoi sus-centrat),
// iar pozitia aleasa se pastreaza intre selectii si peste refresh (store).
// Pe telefon vine de jos, in locul barei de vedere, la indemana degetului; strans, ramane o eticheta mica sus.
function FloatingPanel({
  canvasRef,
  title,
  detail,
  children,
  footer,
  minimized,
  onMinimize,
  onHeight,
  stacked = false,
  touring = false,
  barsKey,
}: {
  canvasRef: React.RefObject<HTMLDivElement | null>;
  // se schimba cand apare sau dispare bara vederii: atunci pozitia se verifica din nou
  barsKey: string;
  // ce e selectat; pe telefon tine locul titlului panoului
  title: string;
  detail?: string;
  children: ReactNode;
  // ramane in pagina si cu panoul strans, doar nu se vede (butonul de camera isi tine fisierul gata facut)
  footer?: ReactNode;
  // cat acopera panoul cand vine de jos, pe telefon; 0 in rest
  onHeight?: (px: number) => void;
  minimized: boolean;
  onMinimize: () => void;
  stacked?: boolean;
  // in timpul turului, jos sta cartonasul misiunii: panoul ramane sus
  touring?: boolean;
}) {
  const t = useTranslations('Studio');
  const pos = useStudioStore((s) => s.panelPos);
  const setPos = useStudioStore((s) => s.setPanelPos);
  // pe ecrane mici panoul acopera camera: cat timp tragi ceva, se da la o parte
  const dragging = useStudioDrag(isDragging);
  const ref = useRef<HTMLDivElement>(null);
  const posRef = useRef(pos);
  posRef.current = pos;

  // panoul nu ramane in afara cadrului cand canvasul isi schimba marimea
  // (toggle fullscreen, resize fereastra) sau cand apare cu alta latime
  useEffect(() => {
    const container = canvasRef.current;
    if (!container) return;
    const reclamp = () => {
      const p = posRef.current;
      if (!p) return;
      // un container inca ne-asezat (0x0, ex. in timpul unui remount) ar
      // strivi pozitia in coltul {4,4} — nu re-clampam pe dimensiuni fantoma
      if (container.clientWidth < 50 || container.clientHeight < 50) return;
      const next = clampPanelPos(container, ref.current, p);
      if (next.x !== p.x || next.y !== p.y) setPos(next);
    };
    reclamp();
    const ro = new ResizeObserver(reclamp);
    ro.observe(container);
    if (ref.current) ro.observe(ref.current);
    return () => ro.disconnect();
  }, [canvasRef, setPos, barsKey]);

  const docked = !pos && !minimized && !stacked && !touring;
  useEffect(() => {
    const el = ref.current;
    if (!onHeight || !docked || !el) return;
    const report = () => onHeight(onPhone() ? el.offsetHeight : 0);
    report();
    const ro = new ResizeObserver(report);
    ro.observe(el);
    return () => { ro.disconnect(); onHeight(0); };
  }, [docked, onHeight]);

  const onGripDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const panel = ref.current;
    const container = canvasRef.current;
    if (!panel || !container) return;
    const panelRect = panel.getBoundingClientRect();
    const grab = { dx: e.clientX - panelRect.left, dy: e.clientY - panelRect.top };
    // urmarim DOAR pointerul care a apucat manerul (pe touch, un al doilea
    // deget care roteste camera nu are voie sa smuceasca panoul)
    const pointerId = e.pointerId;
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const c = canvasRef.current;
      if (!c || !ref.current) return;
      const rect = c.getBoundingClientRect();
      setPos(
        clampPanelPos(c, ref.current, {
          x: ev.clientX - rect.left - grab.dx,
          y: ev.clientY - rect.top - grab.dy,
        }),
      );
    };
    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      document.body.style.cursor = '';
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    document.body.style.cursor = 'grabbing';
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <div
      ref={ref}
      style={pos ? { left: pos.x, top: pos.y } : undefined}
      className={cn(
        'absolute z-10 flex max-h-[calc(100%-168px)] w-[17.5rem] max-w-[calc(100%-24px)] items-stretch rounded-xl border border-border bg-surface/95 py-2.5 pl-1 pr-4 shadow-sheet backdrop-blur max-sm:py-1.5 max-sm:pr-2.5',
        !pos && 'right-3 top-20 max-sm:right-2 max-sm:top-[4.75rem] max-sm:max-w-[calc(100%-16px)]',
        !pos && !minimized && 'max-sm:left-2 max-sm:w-auto',
        docked && 'max-sm:bottom-[4.875rem] max-sm:top-auto max-sm:shadow-lg motion-safe:max-sm:animate-in motion-safe:max-sm:fade-in motion-safe:max-sm:slide-in-from-bottom-2',
        /* in turul de invatare cardul misiunii sta jos: panoul se opreste deasupra lui */
        touring && !pos && !minimized && !stacked && 'max-sm:max-h-[calc(100%-22.5rem)]',
        !pos && minimized && 'max-sm:w-auto',
        dragging && 'max-lg:pointer-events-none max-lg:opacity-0',
        stacked && 'max-lg:!left-3 max-lg:!right-3 max-lg:!top-[calc(50%+8px)] max-lg:!w-auto max-lg:max-h-[calc(50%-104px)]',
      )}
    >
      <button
        type="button"
        title={t('movePanel')}
        aria-label={t('movePanel')}
        onPointerDown={onGripDown}
        onDoubleClick={() => setPos(null)}
        className={cn('flex cursor-grab touch-none select-none items-center justify-center rounded-lg px-0.5 max-sm:w-9 text-muted-foreground/60 transition-colors hover:bg-secondary hover:text-foreground', stacked && 'max-lg:hidden')}
      >
        <GripVertical className="h-4 w-4" />
      </button>
      <div className="flex min-w-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain pl-1.5 max-sm:gap-1.5">
        <button type="button" aria-expanded={!minimized} aria-label={t(minimized ? 'workspace.expandSelection' : 'workspace.minimizeSelection')} onClick={onMinimize} className="label flex min-h-8 shrink-0 items-center justify-between gap-4 text-left max-sm:min-h-11">
          <span className="max-sm:hidden">{t('workspace.selection')}</span>
          <span className="min-w-0 truncate text-lead font-semibold normal-case tracking-normal text-foreground sm:hidden">
            {title}
            {detail && !minimized && <span className="ml-2 text-xs font-normal tabular-nums text-muted-foreground">{detail}</span>}
          </span>
          {minimized ? <Plus aria-hidden className="h-4 w-4 shrink-0" /> : <Minus aria-hidden className="h-4 w-4 shrink-0" />}
        </button>
        {!minimized && children}
        {footer && <div hidden={minimized} className="empty:hidden">{footer}</div>}
      </div>
    </div>
  );
}

// Panoul golului selectat: nume + mutare/stergere + dimensiunile ajustabile
// ale variantei (usa: latime/inaltime; fereastra: + parapet; priza: doar cota).
function OpeningToolbar({
  opening,
  room,
  onCycle,
  onRemove,
  onResize,
  onMove,
  onGestureStart,
}: {
  opening: StudioOpening;
  room: StudioRoom;
  onCycle: () => void;
  onRemove: () => void;
  onResize: (patch: { w?: number; h?: number; sill?: number }) => void;
  onMove: (offset: number) => void;
  onGestureStart: () => void;
}) {
  const t = useTranslations('Studio');
  const lim = OPENING_DIM_LIMITS[opening.kind];
  const size = openingSize(opening);
  const adjustable = (r: { min: number; max: number }) => r.max - r.min > 0.001;
  // pozitia pe perete, privind peretele DIN interior: stanga = capatul cu
  // localul negativ (aceeasi conventie pe toti peretii)
  const L = wallLength(room, opening.wall);
  const sign = opening.wall === 'N' || opening.wall === 'E' ? 1 : -1;
  const cx = sign * opening.offset;
  const gapLeft = cx - size.w / 2 + L / 2;
  const gapRight = L / 2 - (cx + size.w / 2);
  const moveToLocal = (cxNew: number) => {
    onGestureStart();
    onMove(cxNew * sign);
  };
  return (
    <>
      <h2 className="heading-card truncate max-sm:sr-only">{t(`openings.${opening.kind}`)}</h2>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          title={`${t('cycleWall')} (R)`}
          aria-label={t('cycleWall')}
          onClick={onCycle}
          className={selectionAction}
        >
          <ArrowLeftRight aria-hidden className="h-3.5 w-3.5 shrink-0" />
          {t('cycleWallShort')}
        </button>
        <button
          type="button"
          title={t('removeOpening')}
          aria-label={t('removeOpening')}
          onClick={onRemove}
          className={cn(selectionAction, 'text-crimson')}
        >
          <Trash2 aria-hidden className="h-3.5 w-3.5 shrink-0" />
          {t('removeShort')}
        </button>
      </div>
      {/* distantele pana la capetele peretelui — editabile exact, la cm */}
      <div className="border-t border-border pt-3 max-sm:pt-1.5">
        <fieldset key={`${opening.id}:${opening.offset}`} className="grid min-w-0 grid-cols-2 gap-2.5 max-sm:gap-1.5">
          <legend className="label mb-2 max-sm:mb-0.5">{t('gapsWallLabel')}</legend>
          <GapField
            label={t('gapLeft')}
            valueM={gapLeft}
            onCommit={(g) => moveToLocal(-L / 2 + g + size.w / 2)}
          />
          <GapField
            label={t('gapRight')}
            valueM={gapRight}
            onCommit={(g) => moveToLocal(L / 2 - g - size.w / 2)}
          />
        </fieldset>
      </div>
      {(adjustable(lim.w) || adjustable(lim.h) || adjustable(lim.sill)) && (
        <div className="flex flex-col gap-1.5">
          {adjustable(lim.w) && (
            <OpeningDimSlider
              label={t('openingWidth')}
              min={lim.w.min}
              max={lim.w.max}
              valueM={size.w}
              onValueM={(w) => onResize({ w })}
              onGestureStart={onGestureStart}
            />
          )}
          {adjustable(lim.h) && (
            <OpeningDimSlider
              label={t('openingHeight')}
              min={lim.h.min}
              max={lim.h.max}
              valueM={size.h}
              onValueM={(h) => onResize({ h })}
              onGestureStart={onGestureStart}
            />
          )}
          {adjustable(lim.sill) && (
            <OpeningDimSlider
              label={opening.kind === 'OUTLET' ? t('outletHeight') : t('openingSill')}
              min={lim.sill.min}
              max={lim.sill.max}
              valueM={size.sill}
              onValueM={(sill) => onResize({ sill })}
              onGestureStart={onGestureStart}
            />
          )}
        </div>
      )}
    </>
  );
}

// Dimensiune de camera cu precizie de 1cm: slider + camp numeric in cm
// (draftul local evita clamp-ul agresiv la fiecare tasta, ca in configurator).
function RoomDimControl({
  label,
  valueM,
  min,
  max,
  onValueM,
  onGestureStart,
}: {
  label: string;
  valueM: number;
  min: number;
  max: number;
  onValueM: (v: number) => void;
  onGestureStart?: () => void;
}) {
  const onSliderKey = useSliderKeys(onGestureStart);
  const [draft, setDraft] = useState<string | null>(null);
  const commit = (raw: string) => {
    const v = Number(raw);
    if (raw.trim() !== '' && Number.isFinite(v) && v > 0) {
      onGestureStart?.();
      onValueM(v / 100);
    }
    setDraft(null);
  };
  return (
    <div className="flex items-center gap-2">
      <span className="w-16 shrink-0 text-xs font-medium">{label}</span>
      <input
        type="range"
        aria-label={label}
        min={cm(min)}
        max={cm(max)}
        step={1}
        value={cm(valueM)}
        onPointerDown={() => { holdStudioWritesUntilPointerUp(); onGestureStart?.(); }}
        onKeyDown={onSliderKey}
        onChange={(e) => onValueM(Number(e.target.value) / 100)}
        className="h-8 min-w-0 flex-1 accent-[hsl(var(--walnut))] max-sm:!h-11"
      />
      <input
        type="number"
        aria-label={`${label} (cm)`}
        min={cm(min)}
        max={cm(max)}
        value={draft ?? String(cm(valueM))}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit((e.target as HTMLInputElement).value);
        }}
        className="h-8 w-16 rounded-md max-sm:h-11 border border-border-2 bg-surface px-1.5 text-right text-xs tabular-nums focus-visible:border-foreground focus-visible:outline-none"
      />
      <span className="text-xs text-muted-foreground">cm</span>
    </div>
  );
}

// Mesajul spune cauza: fara ea, „mai incearca” trimite omul sa repete ceva ce nu poate reusi.
export function draftErrorKey(e: unknown): string {
  if (!(e instanceof ApiError)) return typeof navigator !== 'undefined' && !navigator.onLine ? 'draftErrors.offline' : 'draftError';
  if (e.code === 'STUDIO_DRAFT_NAME_TAKEN') return 'nameTaken';
  if (e.code === 'STUDIO_DRAFT_LIMIT_REACHED') return 'draftLimit';
  if (e.code === 'STUDIO_DRAFT_TOO_LARGE' || e.status === 413) return 'draftErrors.tooLarge';
  if (e.code === 'STUDIO_DRAFT_INVALID' || e.status === 400 || e.status === 422) return 'draftErrors.invalid';
  if (e.status === 401) return 'draftErrors.session';
  if (e.status === 404) return 'draftErrors.missing';
  if (e.status === 429) return 'draftErrors.busy';
  return 'draftError';
}

// Alegere scurta cu text (un singur raspuns), pe randuri care se rup pe ecrane inguste.
function Choices<T extends string>({ label, hint, options, value, text, onChange }: {
  label: string;
  hint?: string;
  options: readonly T[];
  value: T;
  text: (option: T) => string;
  onChange: (option: T) => void;
}) {
  return (
    <fieldset className="flex min-w-0 flex-col items-start gap-2">
      <legend className="label mb-2">{label}</legend>
      <div className="flex flex-wrap gap-1.5">
        {options.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={option === value}
            onClick={() => onChange(option)}
            className={cn(
              'inline-flex min-h-9 items-center rounded-full border px-3 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut max-sm:min-h-11',
              option === value ? 'border-walnut bg-walnut-soft text-walnut-deep' : 'border-border-2 bg-surface text-muted-foreground hover:border-muted-2 hover:text-foreground',
            )}
          >
            {text(option)}
          </button>
        ))}
      </div>
      {hint && <p className="text-xs leading-relaxed text-muted-foreground">{hint}</p>}
    </fieldset>
  );
}

// Drafturile din cont: salvare (nou / actualizare) + lista cu incarcare si
// stergere, intr-un singur dialog. Snapshotul pleaca din studio-store si se
// intoarce prin loadSnapshot; serverul valideaza continutul cu schema shared.
function StudioDraftsDialog({
  loadedDraft,
  onLoaded,
  onClose,
}: {
  loadedDraft: { id: string; name: string } | null;
  onLoaded: (draft: { id: string; name: string } | null) => void;
  onClose: () => void;
}) {
  const t = useTranslations('Studio');
  // g2: data ciornei in limba aplicatiei si ora Romaniei, nu dupa browser
  const fmtDateTime = useSlaDateFormat();
  const dialogRef = useDialogFocus(onClose);
  const me = useMe();
  const drafts = useStudioDrafts();
  const save = useSaveStudioDraft();
  const load = useLoadStudioDraft();
  const removeDraft = useDeleteStudioDraft();
  const [name, setName] = useState(loadedDraft?.name ?? '');
  const [confirmDraft, setConfirmDraft] = useState<{ id: string; name: string } | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const errorToast = (e: unknown) => toast.error(t(draftErrorKey(e)));

  const onSave = (id?: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    save.mutate(
      { id, name: trimmed, data: useStudioStore.getState().snapshot() },
      {
        onSuccess: (dto) => {
          onLoaded({ id: dto.id, name: dto.name });
          toast.success(t('draftSaved'));
        },
        onError: errorToast,
      },
    );
  };

  const onLoad = (id: string) => {
    load.mutate(id, {
      onSuccess: (dto) => {
        const store = useStudioStore.getState();
        store.loadSnapshot(dto.data);
        onLoaded({ id: dto.id, name: dto.name });
        const after = useStudioStore.getState().scenes;
        // ce era in browser a fost inlocuit: un pas inapoi aduce totul la loc, cu tot cu ciorna de dinainte
        toast.success(t('draftLoaded'), {
          duration: 9000,
          action: {
            label: t('undo'),
            onClick: () => {
              if (useStudioStore.getState().scenes !== after) { toast.message(t('clearedChanged')); return; }
              store.undo();
              onLoaded(loadedDraft);
            },
          },
        });
        onClose();
      },
      onError: errorToast,
    });
  };

  const onDelete = (draft: { id: string; name: string }) => {
    removeDraft.mutate(draft.id, {
      onSuccess: () => {
        if (loadedDraft?.id === draft.id) onLoaded(null);
        toast.success(t('draftDeleted'));
      },
      onError: errorToast,
    });
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('myDrafts')}
      ref={dialogRef}
      tabIndex={-1}
      onClick={onClose}
      className={cn(veil, 'z-50')}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={cn(windowSheet, 'max-h-[calc(100dvh-1.5rem)] max-w-lg sm:max-h-[88vh]')}
      >
        <div className="flex items-center justify-between gap-3 pb-1 pl-5 pr-2.5 pt-3 sm:pl-6 sm:pt-4">
          <h3 className={windowTitle}>{t('myDrafts')}</h3>
          <button type="button" onClick={onClose} aria-label={t('close')} className={windowClose}>
            <X aria-hidden className="size-5" />
          </button>
        </div>

        {!me.data ? (
          <div className="flex flex-col items-start gap-4 px-5 pb-5 sm:px-6 sm:pb-6">
            <p className="text-lead text-muted-foreground">{t('loginToSave')}</p>
            <Button asChild variant="walnut" size="lg" className="max-sm:w-full">
              <Link href="/login?redirect=/studio">{t('goToLogin')}</Link>
            </Button>
          </div>
        ) : (
          <div className="flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain px-5 pb-5 pt-1 sm:px-6 sm:pb-6">
            {/* salvarea studioului curent */}
            <div className="flex flex-col gap-2">
              <label className="text-sm font-medium" htmlFor="studio-draft-name">
                {t('draftNameLabel')}
              </label>
              <Input
                id="studio-draft-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('draftNamePlaceholder')}
                maxLength={80}
              />
              <div className="flex flex-wrap gap-2">
                {loadedDraft && (
                  <Button
                    size="lg"
                    variant="walnut"
                    className="max-sm:w-full"
                    disabled={save.isPending || !name.trim()}
                    onClick={() => onSave(loadedDraft.id)}
                  >
                    <Save className="h-4 w-4" />
                    {t('updateDraft', { name: loadedDraft.name })}
                  </Button>
                )}
                <Button
                  size="lg"
                  variant={loadedDraft ? 'outline' : 'walnut'}
                  className="max-sm:w-full"
                  disabled={save.isPending || !name.trim()}
                  onClick={() => onSave()}
                >
                  <Save className="h-4 w-4" />
                  {t('saveAsNew')}
                </Button>
              </div>
            </div>

            <div className="border-t border-border" />

            {/* drafturile existente */}
            {drafts.isLoading ? (
              <div className="grid place-items-center py-6">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              </div>
            ) : !drafts.data || drafts.data.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border-2 p-3 text-sm leading-relaxed text-muted-foreground">
                {t('emptyDrafts')}
              </p>
            ) : (
              <ul className="flex flex-col gap-2">
                {drafts.data.map((draft) => (
                  <li
                    key={draft.id}
                    className="flex items-center gap-2 rounded-xl border border-border-2 bg-surface px-3 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium leading-tight">{draft.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {fmtDateTime(draft.updatedAt)}
                      </p>
                    </div>
                    <Button
                      size="lg"
                      variant="outline"
                      disabled={load.isPending}
                      onClick={() => onLoad(draft.id)}
                    >
                      {t('loadDraft')}
                    </Button>
                    <button
                      type="button"
                      title={t('deleteDraft')}
                      aria-label={t('deleteDraft')}
                      onClick={() => setConfirmDraft({ id: draft.id, name: draft.name })}
                      className="grid size-11 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs leading-relaxed text-muted-foreground">{t('loadWarning')}</p>
          </div>
        )}
      </div>

      {confirmDraft && (
        <ConfirmDialog
          title={t('deleteDraft')}
          body={t('confirmDeleteDraft', { name: confirmDraft.name })}
          confirmLabel={t('delete')}
          onConfirm={() => onDelete(confirmDraft)}
          onClose={() => setConfirmDraft(null)}
        />
      )}
    </div>,
    document.body,
  );
}

export function StudioPage() {
  const t = useTranslations('Studio');
  const format = useFormatter();
  const { data: me } = useMe();
  const [webgl, setWebgl] = useState<boolean | null>(null);
  useEffect(() => {
    try {
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('webgl2');
      setWebgl(Boolean(context));
      context?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch { setWebgl(false); }
  }, []);

  const pieces = useStudioStore((s) => s.pieces);
  const scenes = useStudioStore((s) => s.scenes);
  const houseEnabled = useStudioStore((s) => Boolean(s.house));
  const scene = useActiveScene();
  const transferCount = houseEnabled ? scenes.reduce((n, s) => n + s.placements.length, 0) : scene.placements.length;
  const selectedId = useStudioStore((s) => s.selectedId);
  const selectedOpeningId = useStudioStore((s) => s.selectedOpeningId);
  const savePiece = useStudioStore((s) => s.savePiece);
  const deletePiece = useStudioStore((s) => s.deletePiece);
  const placePiece = useStudioStore((s) => s.placePiece);
  const movePlacement = useStudioStore((s) => s.movePlacement);
  const moveOpening = useStudioStore((s) => s.moveOpening);
  const rotatePlacement = useStudioStore((s) => s.rotatePlacement);
  const duplicatePlacement = useStudioStore((s) => s.duplicatePlacement);
  const removePlacement = useStudioStore((s) => s.removePlacement);
  const clearPlacements = useStudioStore((s) => s.clearPlacements);
  const addOpening = useStudioStore((s) => s.addOpening);
  const cycleOpeningWall = useStudioStore((s) => s.cycleOpeningWall);
  const resizeOpening = useStudioStore((s) => s.resizeOpening);
  const removeOpening = useStudioStore((s) => s.removeOpening);
  const addScene = useStudioStore((s) => s.addScene);
  const renameScene = useStudioStore((s) => s.renameScene);
  const deleteScene = useStudioStore((s) => s.deleteScene);
  const duplicateScene = useStudioStore((s) => s.duplicateScene);
  const setActiveScene = useStudioStore((s) => s.setActiveScene);
  const setRoom = useStudioStore((s) => s.setRoom);
  const setSelected = useStudioStore((s) => s.setSelected);
  const setSelectedOpening = useStudioStore((s) => s.setSelectedOpening);
  const recordHistory = useStudioStore((s) => s.recordHistory);
  const undo = useStudioStore((s) => s.undo);
  const redo = useStudioStore((s) => s.redo);
  const canUndo = useStudioStore((s) => s.history.length > 0);
  const canRedo = useStudioStore((s) => s.future.length > 0);
  // draftul din cont incarcat/salvat ultima data — persistat in store (r2)
  const loadedDraft = useStudioStore((s) => s.accountDraft);
  const setLoadedDraft = useStudioStore((s) => s.setAccountDraft);

  const [editor, setEditor] = useState<EditorState | null>(null);
  const [draftsOpen, setDraftsOpen] = useState(false);
  const [workspaceView, setWorkspaceView] = useState<'room' | 'house'>('room');
  const [houseVisited, setHouseVisited] = useState(false);
  const [toolPanel, setToolPanel] = useState<'library' | 'room' | null>(null);
  const [toolsHidden, setToolsHidden] = useState(false);
  const [selectionMinimized, setSelectionMinimized] = useState(false);
  // pe ecrane mici panoul ar acoperi din nou camera dupa fiecare mutare: ramane strans pana se alege altceva
  const [foldedFor, setFoldedFor] = useState<string | null>(null);
  const foldOnPhone = useCallback((id: string | null) => {
    if (id && window.matchMedia('(max-width: 1023.98px)').matches) setFoldedFor(id);
  }, []);
  useEffect(() => useStudioDrag.subscribe((s) => foldOnPhone(s.openingId ?? s.preview?.placementId ?? null)), [foldOnPhone]);
  // vederea ceruta la vizita de dinainte nu se mai aplica; cea ceruta de acum, cat se incarca scena, da
  useEffect(() => { useStudioView.setState({ camera: null }); }, []);
  // pe telefon panoul piesei vine de jos, poate chiar peste ea: asteapta sa se termine atingerea (si a doua, care deschide usile)
  const held = useStudioDrag((s) => s.held);
  const [panelOut, setPanelOut] = useState(false);
  // la fel la deschiderea usilor: altfel panoul ar acoperi tocmai piesa deschisa
  useEffect(() => useStudioView.subscribe((s, before) => {
    if (s.allOpen !== before.allOpen || s.flipped !== before.flipped) foldOnPhone(useStudioStore.getState().selectedId);
  }), [foldOnPhone]);
  const hydrated = useSyncExternalStore(never, () => true, () => false);
  const selectionId = selectedId ?? selectedOpeningId;
  if (foldedFor !== null && foldedFor !== selectionId) setFoldedFor(null);
  useEffect(() => {
    if (!selectionId) { setPanelOut(false); return; }
    if (panelOut || (held && onPhone())) return;
    if (!onPhone()) { setPanelOut(true); return; }
    const timer = setTimeout(() => setPanelOut(true), 300);
    return () => clearTimeout(timer);
  }, [selectionId, held, panelOut]);
  const selectionFolded = selectionMinimized || foldedFor !== null;
  const toggleSelection = () => { setFoldedFor(null); setSelectionMinimized(!selectionFolded); };
  // sfaturi pentru camera curenta; se calculeaza dupa ce s-a terminat schimbarea, fara sa tina interfata
  const settledScene = useDeferredValue(scene);
  const settledPieces = useDeferredValue(pieces);
  const checks = useMemo(() => roomChecks(settledScene, settledPieces), [settledScene, settledPieces]);
  const [checksOpen, setChecksOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const closeMore = useCallback(() => setMoreOpen(false), []);
  // distantele pana la pereti, in panoul piesei: pe telefon se deschid la cerere
  const [gapsOpen, setGapsOpen] = useState(false);
  const quality = useStudioStore((s) => s.quality);
  const setQuality = useStudioStore((s) => s.setQuality);
  const floorStyle = floorStyleOf(scene.room.floorColor);
  const cutawayWalls = useStudioStore((s) => s.cutawayWalls);
  const setCutawayWalls = useStudioStore((s) => s.setCutawayWalls);
  const persistenceError = useStudioStore((s) => s.persistenceError);
  const collisionReason = useStudioStore((s) => s.collisionReason);
  const collisionToastAt = useRef<{ reason: typeof collisionReason; at: number }>({ reason: null, at: 0 });
  useEffect(() => {
    if (!collisionReason) return;
    if (collisionReason !== collisionToastAt.current.reason || Date.now() - collisionToastAt.current.at > 1600) {
      collisionToastAt.current = { reason: collisionReason, at: Date.now() };
      const { key, max } = NOTICE_TEXT[collisionReason];
      toast.error(t(key, max === undefined ? undefined : { max }));
    }
    useStudioStore.getState().clearCollision();
  }, [collisionReason, t]);
  const showToolPanel = (panel: 'library' | 'room') => {
    /* mesajul „Camera e goală” ar sta peste panou, cu „Anulează” sub deget */
    toast.dismiss(EMPTIED_TOAST);
    setWorkspaceView('room');
    setToolsHidden(false);
    setToolPanel((current) => workspaceView === 'room' && current === panel ? null : panel);
  };
  const showHouse = () => {
    setSelected(null);
    setSelectedOpening(null);
    setHouseVisited(true);
    setWorkspaceView((current) => current === 'house' ? 'room' : 'house');
  };
  const [renameFor, setRenameFor] = useState<string | null>(null);
  const renameOpen = renameFor !== null;
  const [confirmState, setConfirmState] = useState<{
    title: string;
    body?: string;
    confirmLabel?: string;
    cancelLabel?: string;
    onConfirm: () => void;
  } | null>(null);
  // Studioul porneste inainte sa stie limba paginii: prima camera, neatinsa, primeste numele tradus
  const nameFirstRoom = useStudioStore((s) => s.nameFirstRoom);
  useEffect(() => {
    const name = () => nameFirstRoom(t('sceneDefaultName', { n: 1 }));
    // fara localStorage (date de site blocate) nu exista `persist`: Studioul merge mai departe, dar nu salveaza
    const saved = useStudioStore.persist as typeof useStudioStore.persist | undefined;
    if (!saved) useStudioStore.setState({ persistenceError: true });
    if (!saved || saved.hasHydrated()) name();
    return saved?.onFinishHydration(name);
  }, [nameFirstRoom, t]);

  // Prima vizita: camera model si un cartonas cu cele doua gesturi. Cartonasul se inchide din X, la inceputul turului sau singur, la
  // prima schimbare din camera; dupa aceea nu mai revine.
  const start = useStudioStart();
  const tutorialSeen = useStudioStore((s) => s.tutorialSeen);
  const setTutorialSeen = useStudioStore((s) => s.setTutorialSeen);
  const [tutorial, setTutorial] = useState<TutorialPhase>(null);
  const firstCard = start.ready && !tutorialSeen && tutorial === null && scene.placements.length > 0;
  const sample = useMemo(() => firstCard && isSampleRoom({ pieces, scenes }), [firstCard, pieces, scenes]);
  useSeenOnFirstChange(firstCard);
  // turul cu misiuni porneste doar cerut: din cartonas, din „?” sau din „Mai multe”
  const startTour = () => { setTutorialSeen(true); setToolsHidden(false); setTutorial(0); };
  // „Incepe cu o camera goala” din cartonas si „Incep cu camera mea” din intrebarea de la trimitere
  const onOwnRoom = () => {
    const thisRoom = startOwnRoom(t('sceneDefaultName', { n: 1 }));
    setWorkspaceView('room');
    const after = useStudioStore.getState().scenes;
    // in planul casei se poate goli alta camera decat cea de pe ecran, care ramane cum era
    toast.success(thisRoom ? t('first.emptied') : t('first.emptiedHouse'), {
      id: EMPTIED_TOAST,
      duration: 9000,
      // pe telefon deasupra barelor: altfel sta tocmai peste „Piesa”, pasul urmator. In timpul turului acolo e textul misiunii
      className: cn(tutorial === null && 'max-sm:mb-[8.25rem]'),
      action: { label: t('undo'), onClick: () => { if (useStudioStore.getState().scenes === after) undo(); else toast.message(t('clearedChanged')); } },
    });
  };
  const tutTarget = tutorialTargetFor(tutorial);
  const tutorialModalOpen = tutorial === 'finale';
  useEffect(() => {
    if (typeof tutorial !== 'number') return;
    setToolsHidden(false);
    setWorkspaceView('room');
    if (tutTarget === 'newPiece') setToolPanel('library');
    else if (tutTarget === 'room' || tutTarget === 'openings' || tutTarget === 'newScene') setToolPanel('room');
    // pe ecrane mici panourile deschise acopera chiar piesa pe care misiunea o cere mutata
    else if (window.matchMedia?.('(max-width: 1023.98px)').matches) {
      setToolPanel(null);
      const s = useStudioStore.getState();
      foldOnPhone(s.selectedId ?? s.selectedOpeningId);
    }
  }, [tutorial, tutTarget, foldOnPhone]);

  // Ecran complet (feedback PO: prea multe panouri pentru spatiul din pagina):
  // studioul devine un overlay fixed peste tot viewportul (sub dialoguri, care
  // stau la z-50+), iar unde browserul permite cerem si fullscreen nativ —
  // daca refuza (ex. iframe), ramane overlay-ul, tot un castig de spatiu.
  const [fullscreen, setFullscreen] = useState(false);
  const enterFullscreen = useCallback(() => {
    setFullscreen(true);
    document.documentElement.requestFullscreen?.().catch(() => {});
  }, []);
  const exitFullscreen = useCallback(() => {
    setFullscreen(false);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }, []);
  const toggleFullscreen = fullscreen ? exitFullscreen : enterFullscreen;

  // oglinzi pentru listenerul de fullscreenchange (montat o singura data):
  // starea overlay-ului + "e ceva deschis" (selectie/dialog) + momentul unui
  // Esc cheltuit pe altceva decat iesirea din fullscreen
  const fullscreenRef = useRef(fullscreen);
  fullscreenRef.current = fullscreen;
  const fsGuardRef = useRef({ escAt: 0, busy: false });
  fsGuardRef.current.busy = !!(
    editor ||
    draftsOpen ||
    renameOpen ||
    confirmState ||
    tutorialModalOpen ||
    selectedId ||
    selectedOpeningId ||
    checksOpen ||
    moreOpen
  );

  // Browserul iese SINGUR din fullscreen nativ la Esc (necancelabil). Ca sa
  // pastram ordinea "Esc inchide intai selectia/dialogul", la o iesire nativa
  // provocata de un asemenea Esc (sau cu ceva inca deschis — Firefox/Safari
  // inghit keydown-ul) retrogradam la modul overlay in loc sa inchidem tot;
  // abia urmatorul Esc inchide overlay-ul. Sensul invers: daca intrarea
  // nativa aterizeaza dupa ce utilizatorul s-a razgandit (toggle rapid in
  // timpul tranzitiei), reconciliem iesind imediat din nativ.
  useEffect(() => {
    let was = document.fullscreenElement;
    const onChange = () => {
      const g = fsGuardRef.current;
      const next = onFullScreen({
        element: document.fullscreenElement,
        was,
        page: document.documentElement,
        wanted: fullscreenRef.current,
        busy: g.busy || kitWindowOpen() || Date.now() - g.escAt < 500,
        // stratul camerei telefonului (components/ar), pus in pagina la apasare
        camera: !!document.querySelector('.ar-live-root'),
      });
      was = document.fullscreenElement;
      if (next === 'leave') document.exitFullscreen().catch(() => {});
      if (next === 'close') setFullscreen(false);
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  // la parasirea paginii (ex. "Adauga in cerere") nu lasam browserul in
  // fullscreen nativ fara studioul care l-a cerut
  useEffect(
    () => () => {
      if (document.fullscreenElement === document.documentElement) document.exitFullscreen().catch(() => {});
    },
    [],
  );

  // overlay-ul acopera pagina — nu lasam fundalul sa se plimbe sub el
  useEffect(() => {
    if (!fullscreen) return;
    return lockBodyScroll();
  }, [fullscreen]);
  // cadrul ferestrei 3D — reperul fata de care se muta panoul plutitor
  const canvasWrapRef = useRef<HTMLDivElement>(null);
  // cat acopera barele: camera se incadreaza in ce ramane liber
  const slotRef = useRef<HTMLDivElement>(null);
  const bars = useBars(canvasWrapRef, slotRef);
  const [panelHeight, setPanelHeight] = useState(0);
  const tourRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = tourRef.current;
    if (typeof tutorial !== 'number' || !el) return;
    const report = () => setPanelHeight(onPhone() ? el.offsetHeight : 0);
    const ro = new ResizeObserver(report);
    ro.observe(el);
    return () => { ro.disconnect(); setPanelHeight(0); };
  }, [tutorial]);
  // sagetile misca selectia cu 1cm; o rafala de apasari = O intrare de undo
  const nudgeAtRef = useRef(0);
  // toastul de "nu incape" e limitat — sliderele trag continuu de resize
  const blockedAtRef = useRef(0);
  const blockedToast = () => {
    if (Date.now() - blockedAtRef.current < 1600) return;
    blockedAtRef.current = Date.now();
    toast.error(t('resizeBlocked'));
  };

  // drag & drop din paleta (feedback PO r4): ridici o piesa sau un gol si il
  // lasi in camera; ghost-ul = un cartonas-plansa prins cu ac de alama, in
  // limbajul planselor de pe landing. Payload-ul sta in store, drop-ul il
  // face canvas-ul (are camera); pagina deseneaza doar ghost-ul.
  const [ghost, setGhost] = useState<{
    x: number;
    y: number;
    label: string;
    payload: StudioDropPayload;
    // a iesit din panou: pe ecrane mici panoul se da la o parte; cat timp e in el, eliberarea inseamna renuntare
    out: boolean;
  } | null>(null);
  // umbra 3D e in camera: cartonasul de langa cursor nu mai e nevoie
  const ghostInRoom = useStudioDrag((s) => s.preview?.placementId === null);
  const dragStartRef = useRef<{
    pointerId: number;
    x: number;
    y: number;
    label: string;
    payload: StudioDropPayload;
    active: boolean;
    out: boolean;
  } | null>(null);
  const suppressOpeningClickRef = useRef(false);

  const beginPaletteDrag = (e: React.PointerEvent, payload: StudioDropPayload, label: string) => {
    if (e.button !== 0) return;
    // butoanele de actiune ale randului raman butoane, nu manere de drag
    if ((e.target as HTMLElement).closest('button') && payload.type === 'piece') return;
    suppressOpeningClickRef.current = false;
    dragStartRef.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, payload, label, active: false, out: false };
  };

  useEffect(() => {
    const onMove = (ev: PointerEvent) => {
      const d = dragStartRef.current;
      if (!d || ev.pointerId !== d.pointerId) return;
      if (!d.active) {
        // pragul de 6px desparte click-ul obisnuit de ridicare
        if (Math.hypot(ev.clientX - d.x, ev.clientY - d.y) < 6) return;
        d.active = true;
        suppressOpeningClickRef.current = d.payload.type === 'opening';
        useStudioStore.getState().setDropPayload({ ...d.payload, pointerId: d.pointerId });
        document.body.style.cursor = 'grabbing';
      }
      const panel = document.getElementById('studio-tool-panel')?.getBoundingClientRect();
      d.out ||= !panel || ev.clientX < panel.left || ev.clientX > panel.right || ev.clientY < panel.top || ev.clientY > panel.bottom;
      setGhost({ x: ev.clientX, y: ev.clientY, label: d.label, payload: d.payload, out: d.out });
    };
    const stop = () => {
      const d = dragStartRef.current;
      dragStartRef.current = null;
      if (d?.active) {
        document.body.style.cursor = '';
        setGhost(null);
      }
    };
    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== dragStartRef.current?.pointerId) return;
      // vederea 3D asculta inaintea paginii si a asezat deja ce era in mana; cand nu e inca pornita, sau alt deget tine o piesa din
      // camera, nimic nu ramane in mana (altfel camera n-ar mai asculta de niciun deget)
      if (useStudioStore.getState().dropPayload) useStudioStore.getState().setDropPayload(null);
      stop();
    };
    // gest intrerupt (apel, derulare, Esc): nimic nu ramane „in mana”, nici daca vederea 3D nu e pornita
    const onCancel = (ev: Event) => {
      if ('pointerId' in ev && ev.pointerId !== dragStartRef.current?.pointerId) return;
      if (dragStartRef.current?.active) useStudioStore.getState().setDropPayload(null);
      stop();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('studio-drop-cancel', onCancel);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('studio-drop-cancel', onCancel);
    };
  }, []);

  const pieceList = Object.values(pieces).sort((a, b) => b.updatedAt - a.updatedAt);
  const selected = scene.placements.find((p) => p.id === selectedId) ?? null;
  const selectedPiece = selected ? (pieces[selected.pieceId] ?? null) : null;
  const selectedOpening = scene.openings.find((o) => o.id === selectedOpeningId) ?? null;

  // scurtaturi de joc: R = rotire piesa / mutare gol pe alt perete,
  // Delete = scoate, Escape = deselectare
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inField =
        !!target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      // Esc "cheltuit" pe altceva (editor, dialog, selectie, camp focusat) e
      // memorat: iesirea din fullscreen nativ provocata de acelasi Esc nu
      // trebuie sa inchida si overlay-ul (vezi listenerul de fullscreenchange)
      if (e.key === 'Escape' && (e.defaultPrevented || inField || fsGuardRef.current.busy)) {
        fsGuardRef.current.escAt = Date.now();
      }
      // peste o fereastra deschisa nu lucreaza nici anularea browserului: ar aduce inapoi marimea scrisa in panoul din spatele ei
      if (!editor && !inField && (e.ctrlKey || e.metaKey) && /^[yz]$/i.test(e.key) && kitWindowOpen()) e.preventDefault();
      // dialogurile turului isi asculta singure Esc-ul; restul scurtaturilor
      // (Delete/R/sageti) n-au voie sa actioneze in scena din spatele lor
      if (e.defaultPrevented || tutorialModalOpen || draftsOpen || renameOpen || confirmState) return;
      if (editor || kitWindowOpen()) return;
      if (inField) return;
      const s = useStudioStore.getState();
      // undo/redo global (Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y)
      if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) {
        e.preventDefault();
        if (e.shiftKey) s.redo();
        else s.undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === 'y' || e.key === 'Y')) {
        e.preventDefault();
        s.redo();
        return;
      }
      // F = ecran complet on/off (scurtatura de joc, in familia lui R);
      // nu din dialoguri si nu pe auto-repeat (tinuta apasata, ar stroboscopa)
      if (
        (e.key === 'f' || e.key === 'F') &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.repeat &&
        !draftsOpen &&
        !renameOpen &&
        !confirmState
      ) {
        toggleFullscreen();
        return;
      }
      // vederea si uneltele camerei: C = incadreaza, 1/2/3 = pozitii, M = magnet, O = usi
      if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat && workspaceView === 'room') {
        const view = useStudioView.getState();
        const key = e.key.toLowerCase();
        const look = ({ c: 'fit', 1: 'corner', 2: 'front', 3: 'top' } as const)[key as 'c' | '1' | '2' | '3'];
        if (look) { view.look(look); return; }
        if (key === 'l') { view.nextLight(); return; }
        if (key === 'm') { s.setMagnet(!s.magnet); return; }
        if (key === 'o') { if (s.selectedId) view.togglePiece(s.selectedId); else view.setAllOpen(!view.allOpen); return; }
      }
      // sagetile = mutare fina la 1cm (Shift = 5cm) — precizia pe care dragul
      // nu o poate garanta (feedback PO r5); rafala = o intrare de undo
      const arrow = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key);
      const nudge = () => {
        if (Date.now() - nudgeAtRef.current > 800) s.recordHistory();
        nudgeAtRef.current = Date.now();
      };
      const step = e.shiftKey ? 0.05 : 0.01;
      const active = s.scenes.find((sc) => sc.id === s.activeSceneId);
      if (s.selectedId) {
        if (e.key === 'r' || e.key === 'R') rotatePlacement(s.selectedId);
        else if (e.key === 'Delete' || e.key === 'Backspace') removePlacement(s.selectedId);
        else if (e.key === 'Escape') setSelected(null);
        else if (arrow) {
          const p = active?.placements.find((pl) => pl.id === s.selectedId);
          if (!p) return;
          e.preventDefault();
          nudge();
          const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
          const dz = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
          movePlacement(p.id, p.x + dx, p.z + dz);
        }
      } else if (s.selectedOpeningId) {
        if (e.key === 'r' || e.key === 'R') cycleOpeningWall(s.selectedOpeningId);
        else if (e.key === 'Delete' || e.key === 'Backspace') removeOpening(s.selectedOpeningId);
        else if (e.key === 'Escape') setSelectedOpening(null);
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          const o = active?.openings.find((op) => op.id === s.selectedOpeningId);
          if (!o) return;
          e.preventDefault();
          nudge();
          // stanga/dreapta privind peretele din interior (local -x = stanga)
          const sign = o.wall === 'N' || o.wall === 'E' ? 1 : -1;
          const delta = (e.key === 'ArrowLeft' ? -1 : 1) * step * sign;
          moveOpening(o.id, o.offset + delta);
        }
      } else if (e.key === 'Escape' && moreOpen) {
        setMoreOpen(false);
      } else if (e.key === 'Escape' && checksOpen) {
        setChecksOpen(false);
      } else if (
        e.key === 'Escape' &&
        fullscreen &&
        !draftsOpen &&
        !renameOpen &&
        !confirmState
      ) {
        // Esc inchide intai selectia/dialogul; abia fara ele iese din fullscreen
        exitFullscreen();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editor, fullscreen, draftsOpen, renameOpen, confirmState, tutorialModalOpen, toggleFullscreen, exitFullscreen, rotatePlacement, removePlacement, cycleOpeningWall, removeOpening, setSelected, setSelectedOpening, movePlacement, moveOpening, workspaceView, checksOpen, moreOpen]);

  // piesa asa cum era la deschiderea editorului (sau la alegerea tipului)
  const editorStartRef = useRef('');
  const startEditor = (next: EditorState) => {
    // mesajul ar sta peste lista de corpuri si peste „Salveaza piesa”, cu „Anuleaza” tocmai sub deget; sageata din bara ramane
    toast.dismiss(EMPTIED_TOAST);
    editorStartRef.current = editorKey(next);
    setEditor(next);
  };
  const openNewPiece = () => {
    // biblioteca plina se spune inainte, nu dupa ce omul a construit piesa
    if (Object.keys(pieces).length >= STUDIO_MAX_PIECES) { useStudioStore.getState().notify('PIECE_LIMIT'); return; }
    startEditor({ kind: null, name: '', config: null, roomId: scene.id });
  };
  const openEditPiece = (piece: StudioPiece) =>
    startEditor({ pieceId: piece.id, kind: piece.kind, name: piece.name, config: piece.config, roomId: scene.id });
  const changeEditor = (patch: Partial<EditorState>) => {
    if (!editor) return;
    if (patch.kind && patch.kind !== editor.kind) startEditor({ ...editor, ...patch });
    else setEditor((prev) => (prev ? { ...prev, ...patch } : prev));
  };
  const closeEditor = () => {
    if (!editor || editorKey(editor) === editorStartRef.current) { setEditor(null); return; }
    setConfirmState({
      title: t('editorUnsavedTitle'),
      body: t('editorUnsavedBody', { name: editor.name.trim() || t(`kinds.${editor.kind}`) }),
      confirmLabel: t('editorDiscard'),
      cancelLabel: t('editorKeep'),
      onConfirm: () => setEditor(null),
    });
  };

  const saveEditor = () => {
    if (!editor || editor.kind == null) return;
    const saved = savePiece({
      id: editor.pieceId,
      name: editor.name.trim() || t(`kinds.${editor.kind}`),
      kind: editor.kind,
      config: editor.config ?? defaultPieceConfig(editor.kind),
    });
    if (!saved) return;
    // piesa noua intra direct in camera — sa se vada imediat rezultatul
    if (!editor.pieceId && editor.roomId === scene.id) placePiece(saved.id);
    setEditor(null);
  };

  const onDeletePiece = (piece: StudioPiece) =>
    setConfirmState({
      title: t('delete'),
      body: t('confirmDeletePiece', { name: piece.name }),
      onConfirm: () => deletePiece(piece.id),
    });

  const onAddScene = () => {
    const taken = new Set(scenes.map((sc) => sc.name));
    let n = scenes.length + 1;
    while (taken.has(t('sceneDefaultName', { n }))) n++;
    addScene(t('sceneDefaultName', { n }));
  };
  // golirea se face pe loc, cu o cale de intoarcere la vedere
  const onClearRoom = () => {
    const count = scene.placements.length;
    clearPlacements();
    const after = useStudioStore.getState().scenes;
    toast.success(t('clearedRoom', { count }), {
      id: EMPTIED_TOAST,
      duration: 9000,
      action: {
        label: t('undo'),
        onClick: () => {
          if (useStudioStore.getState().scenes === after) undo();
          else toast.message(t('clearedChanged'));
        },
      },
    });
  };
  // Peretele nu coboara sub mobila sau sub usi: se opreste la limita si spune care e piesa.
  const onWallHeight = (value: number) => {
    let limit = 0, reason = '';
    for (const p of scene.placements) {
      const piece = pieces[p.pieceId];
      const top = piece ? pieceElevation(piece.config) + piece.config.heightM : 0;
      if (top > limit) { limit = top; reason = t('wallTooLow', { name: piece.name, height: cm(top) }); }
    }
    for (const o of scene.openings) {
      const { h, sill } = openingSize(o), top = sill + h;
      if (top > limit) { limit = top; reason = t('wallTooLowOpening', { name: t(`openings.${o.kind}`), height: cm(top) }); }
    }
    if (value < limit - 1e-6 && Date.now() - blockedAtRef.current > 1600) {
      blockedAtRef.current = Date.now();
      toast.error(reason);
    }
    setRoom({ wallHeightM: Math.max(value, Math.ceil(limit * 100 - 1e-6) / 100) });
  };
  const onDuplicateScene = () => duplicateScene(scene.id, t('sceneCopyName', { name: scene.name }));
  const onDeleteScene = () =>
    setConfirmState({
      title: t('deleteScene'),
      body: t('confirmDeleteScene', { name: scene.name }),
      onConfirm: () => deleteScene(scene.id),
    });
  const onAddOpening = (kind: StudioOpeningKind) => {
    if (!addOpening(kind)) toast.error(t('noSpaceForOpening'));
  };

  // poza camerei, fara nimic ales in ea
  const takePhoto = async () => {
    setSelected(null);
    setSelectedOpening(null);
    try {
      await new Promise((next) => { requestAnimationFrame(() => requestAnimationFrame(next)); });
      const metres = (v: number) => format.number(v, { maximumFractionDigits: 2 });
      const picture = roomPicture({ name: scene.name, size: t('photo.size', { width: metres(scene.room.widthM), depth: metres(scene.room.depthM) }) });
      if (!picture) throw new Error('no 3D view');
      await savePhoto(picture, photoFile(scene.name));
    } catch { toast.error(t('photo.failed')); }
  };

  return (
    <div className={cn('flex flex-col gap-2', fullscreen && 'fixed inset-0 z-40 bg-background p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]')}>
      <section
        aria-label={t('workspace.label')}
        data-testid="studio-workspace"
        className={cn('relative isolate h-[calc(100dvh-90px)] min-h-[520px] w-full overflow-hidden rounded-xl border border-border-2 bg-[#f7f3ec] shadow-sm sm:h-[calc(100dvh-112px)]', fullscreen && 'h-full min-h-0 flex-1')}
      >
        <div ref={canvasWrapRef} className={cn('absolute inset-0', workspaceView !== 'room' && 'invisible pointer-events-none', tutTarget === 'orbit' && 'tut-pulse')} aria-hidden={workspaceView !== 'room'} inert={workspaceView !== 'room'}>
            {/* pana se stie ce camera se vede (a omului sau cea model), vederea 3D nu porneste */}
            {webgl === true && start.ready ? <RoomCanvas
              className="h-full w-full"
              cutaway={cutawayWalls}
              checks={toolsHidden ? undefined : checks}
              bars={bars}
              cover={Math.max(0, panelHeight - bars.slot)}
              glide={start.furnished}
              resting={workspaceView === 'house' || editor !== null}
            /> : <div role="status" className="grid h-full w-full place-items-center bg-surface-2 p-6 text-center text-muted-foreground">
              {webgl === false ? t('roomViewer.webglMissing') : <Loader2 aria-hidden="true" className="h-6 w-6 animate-spin" />}
            </div>}

            {/* panoul piesei selectate: actiuni + distantele pana la pereti,
                editabile la cm (feedback PO r5 — dragul nu nimereste fix) */}
            {!toolsHidden && panelOut && selected && selectedPiece && (
              <FloatingPanel touring={typeof tutorial === 'number'} canvasRef={canvasWrapRef} title={selectedPiece.name} detail={sizeOf(selectedPiece.config)} minimized={selectionFolded} onMinimize={toggleSelection} onHeight={setPanelHeight} stacked={toolPanel !== null} barsKey={`${toolPanel}${toolsHidden}${tutorial}${selectionFolded}`}
                footer={<ArPiece scene={scene} pieces={pieces} placementId={selected.id} />}>
              <div className="min-w-0 max-sm:sr-only">
                <h2 className="heading-card truncate">{selectedPiece.name}</h2>
                <p className="text-xs tabular-nums text-muted-foreground">
                  {t(`kinds.${selectedPiece.kind}`)} · {sizeOf(selectedPiece.config)}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2 max-sm:flex max-sm:gap-0">
                <button
                  type="button"
                  title={t('edit')}
                  aria-label={t('edit')}
                  onClick={() => openEditPiece(selectedPiece)}
                  className={selectionAction}
                >
                  <Pencil aria-hidden className="h-3.5 w-3.5 shrink-0" />
                  {t('edit')}
                </button>
                <button
                  type="button"
                  title={`${t('rotate')} (R)`}
                  aria-label={t('rotate')}
                  onClick={() => rotatePlacement(selected.id)}
                  className={cn(selectionAction, tutTarget === 'rotate' && 'tut-pulse')}
                >
                  <RotateCw aria-hidden className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('rotate')}<span className="max-sm:hidden"> (R)</span></span>
                </button>
                <button
                  type="button"
                  title={t('duplicate')}
                  aria-label={t('duplicate')}
                  onClick={() => duplicatePlacement(selected.id)}
                  className={selectionAction}
                >
                  <Copy aria-hidden className="h-3.5 w-3.5 shrink-0" />
                  {t('duplicate')}
                </button>
                <button
                  type="button"
                  title={t('remove')}
                  aria-label={t('remove')}
                  onClick={() => removePlacement(selected.id)}
                  className={cn(selectionAction, 'text-crimson')}
                >
                  <Trash2 aria-hidden className="h-3.5 w-3.5 shrink-0" />
                  {t('removeShort')}
                </button>
                <button type="button" aria-expanded={gapsOpen} aria-controls="studio-gaps" onClick={() => setGapsOpen((open) => !open)} className={cn(selectionAction, 'sm:hidden')}>
                  <Ruler aria-hidden />
                  {t('distances')}
                </button>
              </div>
              <div id="studio-gaps" className={cn(!gapsOpen && 'max-sm:hidden')}>
                <SelectionGaps
                  placement={selected}
                  piece={selectedPiece}
                  room={scene.room}
                  onMove={(x, z) => {
                    recordHistory();
                    movePlacement(selected.id, x, z);
                  }}
                />
              </div>
              </FloatingPanel>
            )}

            {/* panoul golului selectat (usa/fereastra/priza) cu dimensiuni */}
            {!toolsHidden && panelOut && !selected && selectedOpening && (
              <FloatingPanel touring={typeof tutorial === 'number'} canvasRef={canvasWrapRef} title={t(`openings.${selectedOpening.kind}`)} minimized={selectionFolded} onMinimize={toggleSelection} onHeight={setPanelHeight} stacked={toolPanel !== null} barsKey={`${toolPanel}${toolsHidden}${tutorial}${selectionFolded}`}>
                <OpeningToolbar
                  opening={selectedOpening}
                  room={scene.room}
                  onCycle={() => cycleOpeningWall(selectedOpening.id)}
                  onRemove={() => removeOpening(selectedOpening.id)}
                  onResize={(patch) => {
                    if (!resizeOpening(selectedOpening.id, patch)) blockedToast();
                  }}
                  onMove={(offset) => moveOpening(selectedOpening.id, offset)}
                  onGestureStart={recordHistory}
                />
              </FloatingPanel>
            )}

            {/* indiciul de camera goala dispare la PRIMUL lucru asezat —
                inclusiv usi/ferestre/prize — si cat timp tragi ceva din paleta */}
            {start.ready && scene.placements.length === 0 && scene.openings.length === 0 && !ghost && (
              <div className="pointer-events-none absolute inset-x-4 bottom-36 flex justify-center">
                <span className="max-w-sm rounded-xl bg-surface/90 px-4 py-2 text-center text-sm text-ink-2 shadow-sm">
                  {t('emptyRoomHint')}
                </span>
              </div>
            )}


        </div>
        {houseVisited && <div className={cn('absolute inset-0', workspaceView !== 'house' && 'invisible pointer-events-none')} aria-hidden={workspaceView !== 'house'} inert={workspaceView !== 'house'}>
          <HouseEditor toolsHidden={toolsHidden} cutaway={cutawayWalls} resting={workspaceView !== 'house' || editor !== null} />
        </div>}

        <div className={cn('absolute inset-x-2 top-2 z-20 flex min-h-12 items-center gap-1 p-1 sm:inset-x-3 sm:top-3 sm:gap-3 sm:p-1.5', barSheet, toolsHidden && 'hidden')}>
          <h1 className="sr-only font-serif text-xl lg:not-sr-only lg:shrink-0 lg:px-2">{t('title')}</h1>
          <label htmlFor="studio-active-room" className="label hidden shrink-0 xl:block">{t('workspace.activeRoom')}</label>
          {/* id-ul primei camere difera intre server si browser, iar hidratarea nu repara valorile din lista: se face din nou */}
          <Select key={hydrated ? 'browser' : 'server'} id="studio-active-room" aria-label={t('workspace.activeRoom')} value={scene.id} onChange={(e) => { setActiveScene(e.target.value); }} className="min-w-0 max-w-44 flex-1 text-sm font-medium max-sm:h-11 max-sm:border-transparent max-sm:bg-transparent max-sm:pl-1.5 max-sm:pr-5 max-sm:text-base max-sm:[&+svg]:right-0 text-ellipsis sm:max-w-56">
            {scenes.map((sc) => <option key={sc.id} value={sc.id}>{sc.name}</option>)}
          </Select>
          {/* butoanele au si text, nu doar iconita; textul apare de la latimea la care incape pe un rand */}
          <div className="ml-auto flex shrink-0 items-center sm:gap-0.5">
              <button
                type="button"
                title={`${t('undo')} (Ctrl+Z)`}
                aria-label={t('undo')}
                disabled={!canUndo}
                onClick={undo}
                className={cn(
                  barAction,
                  // nu pulsam un buton stins — cardul misiunii explica intai
                  tutTarget === 'undo' && canUndo && 'tut-pulse',
                )}
              >
                <Undo2 aria-hidden className="h-4 w-4 shrink-0" />
                <span className="hidden xl:inline">{t('undo')}</span>
              </button>
              <button
                type="button"
                title={`${t('redo')} (Ctrl+Shift+Z)`}
                aria-label={t('redo')}
                disabled={!canRedo}
                onClick={redo}
                className={barAction}
              >
                <Redo2 aria-hidden className="h-4 w-4 shrink-0" />
                <span className="hidden xl:inline">{t('redo')}</span>
              </button>
              <button
                type="button"
                title={`${t(fullscreen ? 'exitFullscreen' : 'fullscreen')} (F)`}
                aria-label={t(fullscreen ? 'exitFullscreen' : 'fullscreen')}
                onClick={toggleFullscreen}
                // pe telefon sta in bara de jos: sus trebuie sa incapa numele camerei
                className={cn(barAction, 'max-sm:hidden')}
              >
                {fullscreen ? <Minimize2 aria-hidden className="h-4 w-4 shrink-0" /> : <Maximize2 aria-hidden className="h-4 w-4 shrink-0" />}
                <span className="hidden min-[1400px]:inline">{t(fullscreen ? 'exitFullscreen' : 'fullscreen')}</span>
              </button>
              <button
                type="button"
                title={t('tutorial.replay')}
                aria-label={t('tutorial.replay')}
                onClick={startTour}
                className={cn(barAction, 'max-sm:hidden')}
              >
                <HelpCircle aria-hidden className="h-4 w-4 shrink-0" />
                <span className="hidden min-[1400px]:inline">{t('tutorial.replay')}</span>
              </button>

            <span className="mx-1 hidden h-6 w-px bg-border sm:block" aria-hidden="true" />
          <button type="button" aria-label={t('myDrafts')} title={t('myDrafts')} onClick={() => setDraftsOpen(true)} className={cn(barAction, 'sm:mr-1')}>
            <FolderOpen aria-hidden className="h-4 w-4 shrink-0" />
            <span className="hidden lg:inline">{t('myDrafts')}</span>
            {loadedDraft && (
              <span className="hidden max-w-[120px] truncate font-normal text-muted-foreground xl:inline">
                · {loadedDraft.name}
              </span>
            )}
          </button>
          <SendToQuotingButton />
          <SendToRequestButton count={transferCount} onOwnRoom={onOwnRoom} />

          </div>
        </div>

        {workspaceView === 'room' && !toolsHidden && toolPanel && <aside
          id="studio-tool-panel"
          aria-label={t(toolPanel === 'library' ? 'library' : 'workspace.roomTools')}
          className={cn('absolute bottom-24 left-3 top-20 z-10 flex w-[min(300px,calc(100%-24px))] flex-col overflow-hidden rounded-xl border border-border bg-surface/95 shadow-sheet backdrop-blur-md', (selectedId || selectedOpeningId) && 'max-lg:bottom-[calc(50%+8px)]', ghost?.out && 'max-lg:pointer-events-none max-lg:opacity-0')}
        >
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border py-2 pl-4 pr-2">
            <div className="flex min-w-0 items-baseline gap-2.5">
              <h2 className="heading-card truncate">{t(toolPanel === 'library' ? 'library' : 'workspace.roomTools')}</h2>
              {toolPanel === 'library' && <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{pieceList.length}/{STUDIO_MAX_PIECES}</span>}
            </div>
            <Button size="sm" variant="ghost" aria-label={t('workspace.minimizePanel')} title={t('workspace.minimizePanel')} className="shrink-0 px-2 max-sm:h-11" onClick={() => { setToolPanel(null); document.getElementById(`studio-${toolPanel}-toggle`)?.focus(); }}><Minus aria-hidden />{t('workspace.minimizeShort')}</Button>
          </div>
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain p-3.5">
            {toolPanel === 'library' ? <>
              <Button variant="outline" size="lg" onClick={openNewPiece} className={cn('h-11 shrink-0', tutTarget === 'newPiece' && 'tut-pulse')}><Plus aria-hidden />{t('newPiece')}</Button>
          {pieceList.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border-2 p-3 text-sm leading-relaxed text-muted-foreground">
              {t('libraryEmpty')}
            </p>
          ) : (
            <ul
              className={cn(
                'flex flex-col gap-2.5',
                // in fullscreen lista foloseste toata inaltimea coloanei
                fullscreen && 'lg:min-h-0 lg:max-h-none lg:flex-1',
              )}
            >
              {pieceList.map((piece) => (
                <LibraryRow
                  key={piece.id}
                  piece={piece}
                  placedCount={scene.placements.filter((p) => p.pieceId === piece.id).length}
                  selected={selectedPiece?.id === piece.id}
                  onPlace={() => placePiece(piece.id)}
                  onEdit={() => openEditPiece(piece)}
                  onDelete={() => onDeletePiece(piece)}
                  onGrab={(e) =>
                    beginPaletteDrag(e, { type: 'piece', pieceId: piece.id }, piece.name)
                  }
                />
              ))}
            </ul>
          )}
          <p className="mt-auto border-t border-dashed border-border-2 pt-3.5 text-xs leading-relaxed text-muted-foreground">{t(houseEnabled ? 'house.sendHint' : 'sendHint')}</p>

            </> : <>
              {/* camerele: alegi camera, apoi actiunile ei cu text (redenumeste / duplica / sterge) */}
              <div className="flex flex-col gap-2">
                <span className="label">{t('sceneChipsLabel')}</span>
                <div className="flex flex-wrap gap-1.5">
                  {scenes.map((sc) =>
                    sc.id === scene.id ? (
                      <span
                        key={sc.id}
                        aria-current="true"
                        className="inline-flex min-h-9 items-center rounded-full border border-walnut bg-walnut-soft px-3.5 max-sm:min-h-11 text-sm font-medium text-walnut-deep"
                      >
                        {sc.name}
                      </span>
                    ) : (
                      <button
                        key={sc.id}
                        type="button"
                        onClick={() => setActiveScene(sc.id)}
                        className="inline-flex min-h-9 items-center rounded-full border border-border-2 bg-surface px-3.5 max-sm:min-h-11 text-sm text-muted-foreground transition-colors hover:border-muted-2 hover:text-foreground"
                      >
                        {sc.name}
                      </button>
                    ),
                  )}
                  {scenes.length < STUDIO_MAX_SCENES && (
                    <button
                      type="button"
                      onClick={onAddScene}
                      className={cn(
                        'inline-flex min-h-9 items-center gap-1 rounded-full border border-dashed border-muted-2 px-3.5 max-sm:min-h-11 text-sm text-muted-foreground transition-colors hover:border-walnut/60 hover:text-walnut',
                        tutTarget === 'newScene' && 'tut-pulse',
                      )}
                    >
                      <Plus aria-hidden className="h-3.5 w-3.5" />
                      {t('newScene')}
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-x-3.5 gap-y-0.5">
                  <button type="button" title={t('renameScene')} aria-label={t('renameScene')} onClick={() => setRenameFor(scene.id)} className={cn(rowAction, 'gap-1 text-walnut')}>
                    <Pencil aria-hidden className="h-3.5 w-3.5" />
                    {t('renameShort')}
                  </button>
                  {scenes.length < STUDIO_MAX_SCENES && (
                    <button type="button" title={t('duplicateScene')} aria-label={t('duplicateScene')} onClick={onDuplicateScene} className={cn(rowAction, 'gap-1 text-walnut')}>
                      <Copy aria-hidden className="h-3.5 w-3.5" />
                      {t('duplicate')}
                    </button>
                  )}
                  {scenes.length > 1 && (
                    <button type="button" title={t('deleteScene')} aria-label={t('deleteScene')} onClick={onDeleteScene} className={cn(rowAction, 'gap-1 text-muted-foreground hover:text-crimson')}>
                      <Trash2 aria-hidden className="h-3.5 w-3.5" />
                      {t('delete')}
                    </button>
                  )}
                </div>
              </div>
            <RoomDimControl
              label={t('width')}
              valueM={scene.room.widthM}
              min={STUDIO_ROOM_LIMITS.width.min}
              max={STUDIO_ROOM_LIMITS.width.max}
              onValueM={(v) => setRoom({ widthM: v })}
              onGestureStart={recordHistory}
            />
            <RoomDimControl
              label={t('depth')}
              valueM={scene.room.depthM}
              min={STUDIO_ROOM_LIMITS.depth.min}
              max={STUDIO_ROOM_LIMITS.depth.max}
              onValueM={(v) => setRoom({ depthM: v })}
              onGestureStart={recordHistory}
            />
            <RoomDimControl
              label={t('wallHeight')}
              valueM={scene.room.wallHeightM}
              min={STUDIO_ROOM_LIMITS.wallHeight.min}
              max={STUDIO_ROOM_LIMITS.wallHeight.max}
              onValueM={onWallHeight}
              onGestureStart={recordHistory}
            />
            <div className="flex flex-col items-start gap-2">
              <span className="label">{t('openingsLabel')}</span>
              <div
                className={cn(
                  'flex flex-wrap items-stretch gap-1.5',
                  tutTarget === 'openings' && 'tut-pulse rounded-lg',
                )}
              >
                {/* elevatiile variantelor: click = asezare automata,
                    tragere = asezare exact pe peretele tinta */}
                {STUDIO_OPENING_KINDS.map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    title={t(`openings.${kind}`)}
                    aria-label={t(`openings.${kind}`)}
                    onPointerDown={(e) =>
                      beginPaletteDrag(e, { type: 'opening', kind }, t(`openings.${kind}`))
                    }
                    onClick={(e) => {
                      const dragged = suppressOpeningClickRef.current;
                      suppressOpeningClickRef.current = false;
                      if (dragged && e.detail > 0) return;
                      onAddOpening(kind);
                    }}
                    className="flex w-[4.75rem] cursor-grab touch-none flex-col items-center gap-1 rounded-md border border-border-2 bg-surface px-1 py-1.5 transition-colors hover:border-walnut/50"
                  >
                    <OpeningPreview kind={kind} className="h-8 w-9" />
                    <span className="text-xs leading-tight text-muted-foreground">{t(`openings.${kind}`)}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-col items-start gap-2">
              <span className="label">{t('walls')}</span>
              <div className="flex flex-wrap items-center gap-1.5">
                {WALL_COLORS.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    title={t(`wallColours.${s.id}`)}
                    aria-label={`${t('walls')}: ${t(`wallColours.${s.id}`)}`}
                    aria-pressed={scene.room.wallColor === s.id}
                    onClick={() => {
                      recordHistory();
                      setRoom({ wallColor: s.id });
                    }}
                    className={cn(
                      'h-8 w-8 rounded-full border transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut max-sm:h-11 max-sm:w-11',
                      scene.room.wallColor === s.id
                        ? 'scale-110 border-walnut ring-2 ring-walnut/30'
                        : 'border-border-2 hover:scale-105',
                    )}
                    style={{ backgroundColor: s.color }}
                  />
                ))}
              </div>
            </div>
            <div className="flex flex-col items-start gap-2">
              <span className="label">{t('floor')}</span>
              <div className="flex flex-wrap items-center gap-1.5">
                {FLOOR_COLORS.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    title={t(`floorColours.${s.id}`)}
                    aria-label={`${t('floor')}: ${t(`floorColours.${s.id}`)}`}
                    aria-pressed={floorStyle.swatch === s.id}
                    onClick={() => {
                      recordHistory();
                      setRoom({ floorColor: floorValue(s.id, floorStyle.pattern) });
                    }}
                    className={cn(
                      'h-8 w-8 rounded-full border transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut max-sm:h-11 max-sm:w-11',
                      floorStyle.swatch === s.id
                        ? 'scale-110 border-walnut ring-2 ring-walnut/30'
                        : 'border-border-2 hover:scale-105',
                    )}
                    style={{ backgroundColor: s.color }}
                  />
                ))}
              </div>
            </div>
            <Choices<FloorPattern>
              label={t('floorPattern')}
              options={FLOOR_PATTERNS}
              value={floorStyle.pattern}
              text={(p) => t(`floorPatterns.${p}`)}
              onChange={(p) => {
                recordHistory();
                setRoom({ floorColor: floorValue(floorStyle.swatch, p) });
              }}
            />
            <Choices<StudioQuality>
              label={t('quality.label')}
              hint={t('quality.hint')}
              options={['auto', 'quality', 'fast']}
              value={quality}
              text={(q) => t(`quality.${q}`)}
              onChange={setQuality}
            />
            <div className="mt-auto flex flex-col items-start gap-1 border-t border-dashed border-border-2 pt-3">
              {scene.placements.length > 0 && (
                <button
                  type="button"
                  onClick={onClearRoom}
                  className={cn(rowAction, 'text-muted-foreground hover:text-crimson')}
                >
                  {t('clearRoom')}
                </button>
              )}
              <button type="button" onClick={startTour} className={cn(rowAction, 'gap-1.5 text-walnut')}>
                <HelpCircle aria-hidden className="h-3.5 w-3.5" />
                {t('tutorial.replay')}
              </button>
            </div>

            </>}
          </div>
        </aside>}

        <div className={cn('pointer-events-none absolute bottom-24 right-3 z-20 w-[min(320px,calc(100%-24px))] max-sm:inset-x-2 max-sm:bottom-[4.875rem] max-sm:w-auto', toolsHidden && 'hidden')}>
          <div ref={tourRef} className="pointer-events-auto"><StudioTutorial phase={tutorial} onPhase={setTutorial} canvasRef={canvasWrapRef} /></div>
        </div>
        {/* Deasupra barei de jos: „Vezi in camera ta”, apoi cartonasul primei vizite sau bara vederii. Ascuns, nu scos: butonul de
            camera isi tine fisierul gata facut. Pe ecrane mici, un panou deschis ia locul lor. */}
        <div className={cn(
          'pointer-events-none absolute inset-x-2 bottom-[4.875rem] z-10 flex flex-col items-center gap-2 sm:bottom-[5.25rem]',
          toolPanel && 'max-lg:hidden lg:left-[20.25rem] lg:right-[12rem]', typeof tutorial === 'number' && 'max-lg:hidden', selectionId && panelOut && !selectionFolded && 'max-sm:hidden',
          (workspaceView !== 'room' || toolsHidden || ghost) && 'hidden',
        )}>
          {checksOpen && <StudioChecksPanel checks={checks} scene={scene} pieces={pieces} onSelect={(id) => { setSelected(id); foldOnPhone(id); }} onClose={() => setChecksOpen(false)} />}
          {moreOpen && <StudioMorePanel checkCount={checks.length} onChecks={() => { setChecksOpen(true); foldOnPhone(selectionId); }} onPhoto={takePhoto} onTour={startTour} onClose={closeMore} />}
          {/* pe un telefon tinut culcat stau pe acelasi rand: unul peste altul ar acoperi toata camera */}
          <div ref={slotRef} data-studio-slot className="group/slot relative flex w-full flex-col items-center gap-2 [@media(min-width:640px)_and_(max-height:480px)]:flex-row [@media(min-width:640px)_and_(max-height:480px)]:justify-center">
            {/* de la inceput pe ecran, si peste cartonas: pentru el deschide omul Studioul pe telefon. Ramane acelasi buton cand cartonasul
                se inchide, ca sa isi pastreze fisierul gata facut */}
            <ArRoom scene={scene} pieces={pieces} />
            {firstCard && (
              <StudioFirstCard sample={sample} signedIn={Boolean(me)} onEmpty={onOwnRoom} onDrafts={() => setDraftsOpen(true)} onTour={startTour} onClose={() => setTutorialSeen(true)}
                className={cn('pointer-events-auto w-full max-w-md lg:absolute lg:bottom-full lg:left-1 lg:mb-2 lg:w-[23rem]', toolPanel && 'lg:hidden')} />
            )}
            <StudioViewBar checkCount={checks.length} checksOpen={checksOpen} moreOpen={moreOpen} className={cn(firstCard && 'max-lg:hidden')}
              onChecks={() => { setChecksOpen((open) => !open); foldOnPhone(selectionId); }} onMore={() => { toast.dismiss(EMPTIED_TOAST); setMoreOpen((open) => !open); setChecksOpen(false); }} />
          </div>
        </div>
        {/* pe calculator, in colt: poza si drumul spre telefon; pe ecrane mici sunt in „Mai multe” si in butonul de camera. Sub panoul
            piesei alese (z-10), care poate fi mutat pana aici; pe un laptop scund panoul deschis are nevoie de tot locul */}
        <div className={cn('absolute bottom-[5.25rem] right-3 z-[5] hidden flex-col gap-2 [&>button]:justify-start', workspaceView === 'room' && !toolsHidden && !ghost && typeof tutorial !== 'number' && 'lg:flex',
          selectionId && panelOut && !selectionFolded && 'lg:[@media(max-height:819.98px)]:hidden')}>
          <button type="button" title={t('photo.hint')} onClick={takePhoto} className={cornerAction}>
            <Camera aria-hidden className="size-4 shrink-0 text-walnut" />
            {t('photo.save')}
          </button>
          <ArOnPhone onDrafts={() => setDraftsOpen(true)} />
        </div>
        <StudioRecoveryNotice />
        {persistenceError && <p role="alert" className="absolute inset-x-4 top-[4.75rem] z-[5] rounded-lg bg-surface p-3 text-sm text-crimson">{t('house.persistenceError')}</p>}

        <div className="pointer-events-none absolute inset-x-2 bottom-2 z-20 flex justify-center sm:inset-x-3 sm:bottom-3">
          {/* bara de jos: toate butoanele au text; pe telefon sunt celule egale si incap toate, fara derulare */}
          <div className={cn('pointer-events-auto flex max-w-full items-center overflow-x-auto p-1 sm:gap-1 sm:p-1.5', barSheet, !toolsHidden && 'max-sm:w-full')}>
            {/* aceeasi cheie: „Ascunde” si „Arată” sunt acelasi buton, deci focusul ramane pe el */}
            {toolsHidden ? (
              <DockButton key="tools" icon={Eye} name={t('workspace.showTools')} onClick={() => setToolsHidden(false)} className="max-sm:h-11 max-sm:flex-row max-sm:gap-2 max-sm:px-3 max-sm:text-sm" />
            ) : <>
              <DockButton icon={Plus} name={t('newPiece')} short={t('newPieceShort')} onClick={openNewPiece} className="text-walnut-deep sm:border sm:border-walnut/45 sm:px-4" />
              <DockButton icon={Sofa} name={t('workspace.furniture')} id="studio-library-toggle" aria-expanded={toolPanel === 'library' && workspaceView === 'room'} aria-controls="studio-tool-panel" onClick={() => showToolPanel('library')} />
              <DockButton icon={SlidersHorizontal} name={t('workspace.room')} id="studio-room-toggle" aria-expanded={toolPanel === 'room' && workspaceView === 'room'} aria-controls="studio-tool-panel" onClick={() => showToolPanel('room')} />
              <DockButton icon={House} name={t('workspace.house')} aria-pressed={workspaceView === 'house'} onClick={showHouse} />
              <DockButton icon={BrickWall} name={t('workspace.wallMode')} text={t(cutawayWalls ? 'workspace.cutawayWalls' : 'workspace.fullWalls')} short={t('dock.walls')} aria-pressed={!cutawayWalls} onClick={() => setCutawayWalls(!cutawayWalls)} />
              <DockButton key="tools" icon={EyeOff} name={t('workspace.hideTools')} short={t('dock.hide')} tablet onClick={() => setToolsHidden(true)} />
              <DockButton icon={fullscreen ? Minimize2 : Maximize2} name={t(fullscreen ? 'exitFullscreen' : 'fullscreen')} short={t('dock.screen')} onClick={toggleFullscreen} className="max-[359px]:hidden sm:hidden" />
            </>}
          </div>
        </div>
      </section>

      {editor && (
        <PieceEditorDialog
          editor={editor}
          onChange={changeEditor}
          onSave={saveEditor}
          onClose={closeEditor}
        />
      )}

      {draftsOpen && (
        <StudioDraftsDialog
          loadedDraft={loadedDraft}
          onLoaded={setLoadedDraft}
          onClose={() => setDraftsOpen(false)}
        />
      )}

      {renameFor !== null && (
        <NameDialog
          title={t('renameScene')}
          initial={scene.name}
          submitLabel={t('save')}
          onSubmit={(name) => renameScene(renameFor, name)}
          onClose={() => setRenameFor(null)}
        />
      )}

      {confirmState && (
        <ConfirmDialog
          title={confirmState.title}
          body={confirmState.body}
          confirmLabel={confirmState.confirmLabel ?? t('delete')}
          cancelLabel={confirmState.cancelLabel}
          onConfirm={confirmState.onConfirm}
          onClose={() => setConfirmState(null)}
        />
      )}

      {/* ghost-ul de drag: cartonas-plansa "ridicat" de pe masa, prins cu ac
          de alama (rombul de pe landing) — urmareste cursorul */}
      {ghost && !ghostInRoom &&
        createPortal(
          <div
            className="pointer-events-none fixed z-[70]"
            style={{ left: ghost.x + 14, top: ghost.y + 10 }}
          >
            <div className="relative flex -rotate-2 items-center gap-2 rounded-lg border border-border-2 bg-surface/95 py-1.5 pl-2 pr-3 shadow-lg backdrop-blur">
              <span className="absolute -top-1 left-1/2 h-2 w-2 -translate-x-1/2 rotate-45 bg-[#b08d57]" />
              {ghost.payload.type === 'piece' && pieces[ghost.payload.pieceId] ? (
                <PiecePreview
                  kind={pieces[ghost.payload.pieceId].kind}
                  config={pieces[ghost.payload.pieceId].config}
                  className="h-9 w-9"
                />
              ) : ghost.payload.type === 'opening' ? (
                <OpeningPreview kind={ghost.payload.kind} className="h-9 w-9" />
              ) : null}
              <span className="max-w-[130px] truncate text-xs font-medium">{ghost.label}</span>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
