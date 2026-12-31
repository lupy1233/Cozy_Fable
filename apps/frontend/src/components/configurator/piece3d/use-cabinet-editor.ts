'use client';

import {
  applyPieceEditRules,
  editPieceConfig,
  explainPieceCleanup,
  initialPieceConfig,
  isPieceConfig3d,
  normalizePieceConfig,
  PIECE3D_RULES,
  releaseRuleDrawerLocks,
  resolvePieceLayout,
  type Piece3dColumn,
  type Piece3dFeature,
  type Piece3dKind,
  type Piece3dZone,
  type Piece3dZoneFill,
  type Piece3dZoneType,
  type PieceConfig3d,
} from '@marketplace/shared';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isInEditSession } from '@/stores/configurator-store';
import { stableKey } from '@/stores/snapshot3d';
import { withFrontStyleRule } from './front-style';
import { useCabinetFronts } from './use-cabinet-fronts';
import { zoneKey, type SnapshotFn, type ZoneRef } from './zone-ref';

// Starea editorului de corpuri (dulap, biblioteca, birou, comode, noptiera): configuratia salvata,
// intentia omului, selectia, fronturile deschise, captura PNG si toate schimbarile posibile.
// Fara nimic de desenat: panourile (dimensiuni, interior, aspect, campuri clasice) o folosesc.

export interface Configurator3dStepUIProps {
  piece: Piece3dKind;
  value: unknown;
  onChange: (value: PieceConfig3d) => void;
  // primeste PNG-ul scenei (debounced), folosit la publicare pentru imaginea piesei (R4)
  onSnapshot?: (dataUrl: string | null) => void;
  // etapa 10: campurile 3D optionale declarate de pasul curent (Configurator3dStep.features);
  // lipsa = niciunul → comenzile noi nu apar (versiunile vechi, Studio)
  features?: readonly Piece3dFeature[];
}

export type EditorMode = '3d' | 'fields';

// count implicit la schimbarea tipului/interiorului unei zone
const DEFAULT_DRAWERS = 2;
const DEFAULT_SHELVES = 3;

// b7: stableKey (din stores/snapshot3d) = cheie de comparatie independenta de ordinea
// cheilor (raspunsul salvat poate trece prin validare / store, care pot reordona campurile)

export type CabinetEditor = NonNullable<ReturnType<typeof useCabinetEditor>>;

export function useCabinetEditor(
  { piece, value, onChange, onSnapshot }: Configurator3dStepUIProps,
  mode: EditorMode,
) {
  const rules = PIECE3D_RULES[piece];
  const [activeZone, setActiveZone] = useState<ZoneRef | null>(null);
  const snapshotFn = useRef<SnapshotFn | null>(null);
  // piesa dinaintea unei schimbari mari (vezi `undo`)
  const [before, setBefore] = useState<{ config: PieceConfig3d; key: string } | null>(null);

  const config = isPieceConfig3d(value) ? value : null;
  const { openZones, setOpenZones, toggleZone, onFrontSettled } = useCabinetFronts(piece, config);

  // raspunsul exista mereu dupa montare — configul de pornire al piesei (etapa 8, PO d2-2:
  // dulap cu usi, comoda TV cu sertare, "Push" scris cand are fronturi). O configuratie salvata
  // care incalca regula deschiderii (ciornele vechi) se corecteaza o data (D5) — DOAR pe ciorne.
  // Revizuire M1: la editarea unei cereri publicate configuratia ramane exact cum a fost
  // publicata (costul in credite si imaginea nu se schimba) pana cand omul schimba ceva la
  // piesa; atunci regula se aplica prin `apply`.
  const [fixSavedConfig] = useState(() => !isInEditSession());
  // etapa 9 (l1-1, l1-2): o ciorna in afara limitelor noi (sertar peste 50 cm, coloana de
  // biblioteca peste 80 cm, comoda TV sub 35 cm) se ajusteaza O DATA la redeschidere, cu motiv
  // (intentia = ciorna salvata). Tot doar pe ciorne, nu la editarea unei cereri publicate.
  const editRulesCheckedFor = useRef<Piece3dKind | null>(null);
  useEffect(() => {
    if (!config) {
      editRulesCheckedFor.current = piece;
      onChange(initialPieceConfig(piece));
      return;
    }
    if (!fixSavedConfig) return;
    const fixed = withFrontStyleRule(piece, config);
    if (editRulesCheckedFor.current !== piece) {
      editRulesCheckedFor.current = piece;
      const normalized = normalizePieceConfig(piece, fixed);
      const ruled = applyPieceEditRules(piece, normalized);
      if (ruled !== normalized) {
        const cleaned = withFrontStyleRule(piece, ruled, fixed);
        // revizuire m1: intentia "ciorna dinainte" e doar pentru motivul afisat acum (oneShot);
        // urmatoarea editare porneste de la ce s-a salvat, deci motivul nu mai revine
        setIntentState({ piece, intent: config, cleanedKey: stableKey(cleaned), oneShot: true, prevSaved: config });
        onChange(cleaned);
        return;
      }
    }
    if (fixed !== config) onChange(fixed);
  }, [config, onChange, piece, fixSavedConfig]);

  // b7: "intentia" clientului = configuratia DINAINTE de curatare. Fiecare
  // schimbare se aplica peste ea; curatarea (normalizePieceConfig) se face doar
  // pentru ce se afiseaza si se SALVEAZA (onChange primeste mereu varianta
  // curatata). Asa, la 40 → 60 cm adancime barele revin. Intentia traieste
  // doar aici: e valabila cat timp raspunsul salvat e exact cel produs din ea
  // (altfel — reincarcare, alt pas, alta piesa — pornim de la cel salvat).
  const [intentState, setIntentState] = useState<{
    piece: Piece3dKind;
    intent: PieceConfig3d;
    cleanedKey: string;
    // etapa 9: intentia pusa la ajustarea de la redeschidere — doar pentru motiv, nu pentru editari
    oneShot?: boolean;
    // configuratia salvata inainte de aceasta editare (pentru motivul sertarelor, revizuire m1)
    prevSaved?: PieceConfig3d;
  } | null>(null);
  const configKey = useMemo(() => (config ? stableKey(config) : ''), [config]);
  const intentValid =
    !!config && !!intentState && intentState.piece === piece && intentState.cleanedKey === configKey;
  const intent: PieceConfig3d | null = intentValid ? intentState!.intent : config;
  // intentia tinuta de pas (fara blocajele puse de regula); altfel editarile pornesc de la ce e salvat
  const intentHeld = intentValid && !intentState!.oneShot;
  // configuratia salvata din care porneste editarea cand intentia nu e tinuta (revizuire M1)
  const previousRef = useRef<PieceConfig3d | undefined>(undefined);
  previousRef.current = intentHeld ? undefined : config ?? undefined;
  const configRef = useRef<PieceConfig3d | null>(config);
  configRef.current = config;

  const apply = useCallback(
    (next: PieceConfig3d) => {
      // revizuire M1: pornind de la ce e salvat, blocajele puse atunci de regula pe sertare
      // (count x 50 cm, neschimbate de om) ies din intentie; cele puse de om raman
      const base = previousRef.current ? releaseRuleDrawerLocks(next, previousRef.current) : next;
      // d2: deschiderea se scrie doar cand piesa are fronturi; intentia o pastreaza oricum
      // etapa 9 (l1): curatarea + regulile noi de editare (front de sertar max 50 cm etc.)
      const cleaned = withFrontStyleRule(piece, editPieceConfig(piece, base), base);
      setIntentState({ piece, intent: base, cleanedKey: stableKey(cleaned), prevSaved: configRef.current ?? undefined });
      onChange(cleaned);
      return cleaned;
    },
    [onChange, piece],
  );

  // ce a scos curatarea din intentie si de ce (linie scurta in panou)
  // revizuire m1: motivul "front de cel mult 50 cm" doar cand zona chiar s-a schimbat fata de
  // configuratia salvata dinainte (altfel ar reveni la fiecare editare)
  const prevSaved = intentValid ? intentState!.prevSaved : undefined;
  const cleanupNotes = useMemo(
    () =>
      config && intent
        ? explainPieceCleanup(piece, intent, config).filter((note) => {
            if (note.reason !== 'DRAWER_FRONT_MAX' || note.col === undefined || note.zone === undefined) return true;
            const before = prevSaved?.columns[note.col]?.zones[note.zone];
            const after = config.columns[note.col]?.zones[note.zone];
            return !before || !after || before.type !== after.type || before.count !== after.count || before.heightM !== after.heightM;
          })
        : [],
    [piece, intent, config, prevSaved],
  );

  // snapshot PNG debounced dupa fiecare schimbare (R4); doar in modul 3D
  // d4: o captura inca neluata cand clientul paraseste ecranul se ia la iesire (altfel
  // "Continua" apasat repede lasa piesa fara imagine)
  const capturePending = useRef(false);
  const onSnapshotRef = useRef(onSnapshot);
  onSnapshotRef.current = onSnapshot;
  useEffect(() => {
    if (!config || !onSnapshot || mode !== '3d') {
      capturePending.current = false;
      return;
    }
    capturePending.current = true;
    const timer = setTimeout(() => {
      capturePending.current = false;
      onSnapshot(snapshotFn.current ? snapshotFn.current() : null);
    }, 800);
    return () => clearTimeout(timer);
  }, [config, mode, onSnapshot]);
  useEffect(() => () => {
    if (!capturePending.current || !snapshotFn.current) return;
    capturePending.current = false;
    const dataUrl = snapshotFn.current();
    if (dataUrl) onSnapshotRef.current?.(dataUrl);
  }, []);

  // zona activa ramane valida dupa orice modificare de structura
  const validActiveZone = useMemo(() => {
    if (!config || !activeZone) return null;
    const column = config.columns[activeZone.col];
    if (!column || activeZone.zone >= column.zones.length) return null;
    return activeZone;
  }, [config, activeZone]);
  // geometria rezolvata (latimi/inaltimi reale, cu blocaje) — pentru afisarea
  // dimensiunilor si regulile bara de haine / sertare (R5.3)
  const layout = useMemo(
    () => (config ? resolvePieceLayout(piece, config) : null),
    [piece, config],
  );

  if (!config) return null;

  // intentia completata cu ce a adaugat curatarea (coloane / zone implicite),
  // ca indicii din UI (luati din config-ul curatat) sa existe si in intentie
  const src = intentHeld && intent ? intent : config;
  const b: PieceConfig3d = {
    ...src,
    columns: [
      ...config.columns.map((column, i) => {
        const own = src.columns[i];
        if (!own) return column;
        return own.zones.length < column.zones.length
          ? { ...own, zones: [...own.zones, ...column.zones.slice(own.zones.length)] }
          : own;
      }),
      ...src.columns.slice(config.columns.length),
    ],
  };

  const setColumns = (n: number) => {
    const columns = Array.from(
      { length: Math.max(rules.minColumns, n) },
      (_, i) => b.columns[i] ?? rules.defaultColumn(),
    );
    apply({ ...b, columns });
    setActiveZone(null);
    setOpenZones(new Set());
  };

  const updateZone = (ref: ZoneRef, patch: Partial<Piece3dZone>) => {
    const columns = b.columns.map((column, ci) =>
      ci === ref.col
        ? {
            ...column,
            zones: column.zones.map((zone, zi) =>
              zi === ref.zone ? ({ ...zone, ...patch } as Piece3dZone) : zone,
            ),
          }
        : column,
    );
    apply({ ...b, columns });
  };

  const updateColumn = (col: number, patch: Partial<Piece3dColumn>) => {
    const columns = b.columns.map((column, ci) =>
      ci === col ? { ...column, ...patch } : column,
    );
    apply({ ...b, columns });
  };

  const setZoneType = (ref: ZoneRef, type: Piece3dZoneType) => {
    const zone = b.columns[ref.col].zones[ref.zone];
    if (type === 'DRAWERS') {
      // sertarele nu au interior; count = numarul de sertare
      updateZone(ref, { type, fill: undefined, count: DEFAULT_DRAWERS });
    } else {
      // usa/deschis pastreaza interiorul existent (polite/bare) cu tot cu numar
      updateZone(ref, {
        type,
        count: zone.fill
          ? zone.count ?? (zone.fill === 'SHELVES' ? DEFAULT_SHELVES : 1)
          : undefined,
      });
    }
    // starea "deschis" nu supravietuieste schimbarii tipului de fronturi:
    // o usa lasata deschisa devenita sertar ar ramane blocata pe unghiul de usa
    setOpenZones((prev) => {
      if (!prev.has(zoneKey(ref.col, ref.zone))) return prev;
      const next = new Set(prev);
      next.delete(zoneKey(ref.col, ref.zone));
      return next;
    });
  };

  const setZoneFill = (ref: ZoneRef, fill: Piece3dZoneFill | undefined) => {
    updateZone(ref, {
      fill,
      count: fill === 'SHELVES' ? DEFAULT_SHELVES : fill === 'HANGING' ? 1 : undefined,
    });
  };

  const addZone = (col: number) => {
    // zona noua porneste pe tipul implicit al piesei (sertarele cu count)
    const type = rules.zoneTypes[0];
    const fresh: Piece3dZone = type === 'DRAWERS' ? { type, count: DEFAULT_DRAWERS } : { type };
    const columns = b.columns.map((column, ci) =>
      ci === col && column.zones.length < rules.maxZonesPerColumn
        ? { ...column, zones: [...column.zones, fresh] }
        : column,
    );
    apply({ ...b, columns });
    setActiveZone({ col, zone: Math.min(b.columns[col].zones.length, rules.maxZonesPerColumn - 1) });
  };

  const removeZone = (ref: ZoneRef) => {
    const columns = b.columns.map((column, ci) =>
      ci === ref.col
        ? { ...column, zones: column.zones.filter((_, zi) => zi !== ref.zone) }
        : column,
    );
    apply({ ...b, columns });
    // selectia ramane pe coloana (zona vecina) — bara nu dispare la stergere
    const remaining = columns[ref.col].zones.length;
    setActiveZone(remaining > 0 ? { col: ref.col, zone: Math.min(ref.zone, remaining - 1) } : null);
    setOpenZones(new Set());
  };

  // "De la capat" si "La fel in toate coloanele" schimba tot dintr-o apasare: pana la urmatoarea
  // schimbare, piesa dinainte se poate pune la loc
  const bigChange = (next: PieceConfig3d) => {
    const cleaned = apply(next);
    setActiveZone(null);
    setOpenZones(new Set());
    setBefore({ config: b, key: stableKey(cleaned) });
  };
  const reset = () => bigChange(initialPieceConfig(piece));
  // coloana aleasa, pusa in toate; latimile pastrate si directia usilor raman ale fiecareia
  const copyColumn = (col: number) => {
    const model = b.columns[col];
    if (!model) return;
    const zones = () => model.zones.map((zone) => ({ ...zone }));
    bigChange({ ...b, columns: b.columns.map((column, i) => (i === col ? column : { ...column, zones: zones() })) });
    setActiveZone({ col, zone: 0 });
  };
  const undo =
    before && before.key === configKey
      ? () => {
          apply(before.config);
          setActiveZone(null);
          setOpenZones(new Set());
          setBefore(null);
        }
      : null;

  return {
    piece,
    rules,
    // exact obiectul salvat (acelasi pana la urmatoarea schimbare)
    config,
    layout,
    // intentia completata: baza oricarei schimbari
    b,
    apply,
    cleanupNotes,
    activeZone: validActiveZone,
    setActiveZone,
    openZones,
    setOpenZones,
    toggleZone,
    onFrontSettled,
    snapshotFn,
    setColumns,
    updateZone,
    updateColumn,
    setZoneType,
    setZoneFill,
    addZone,
    removeZone,
    copyColumn,
    reset,
    // null = nimic de pus la loc
    undo,
  };
}
