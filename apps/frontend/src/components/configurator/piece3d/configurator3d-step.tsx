'use client';

import { isFurnitureKind } from '@marketplace/shared';
import { Columns3, Palette, Ruler } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { Snapshot3dAutoUpload } from '../snapshot3d-sync';
import { BackTo3d } from './back-to-3d';
import { useCabinetFacts, type CabinetFacts } from './cabinet-facts';
import { InteriorPanel, PartChooser } from './cabinet-interior';
import { DimensionsPanel, EditorFooter, LookPanel } from './cabinet-panels';
import { ClassicFields } from './classic-fields';
import { isNarrow, useEditorLayout, useRevealPanel, useSteady, useStickyTop } from './editor-layout';
import { EditorPlaceholder } from './editor-placeholder';
import { EditorShell, type EditorPart } from './editor-shell';
import { EditorStage, hasWebGl } from './editor-stage';
import { FurnitureControls } from './furniture-controls';
import type { SizeKey } from './size-lines';
import {
  useCabinetEditor,
  type CabinetEditor,
  type Configurator3dStepUIProps,
  type EditorMode,
} from './use-cabinet-editor';
import type { SnapshotFn, ZoneRef } from './zone-ref';

// Step-ul configurator-3d (R2/R3): model 3D live + controale directe.
// D-3D-2 (aprobat): 3D si "campurile clasice" COEXISTA ca doua moduri de UI
// ale aceluiasi raspuns: ambele produc acelasi PieceConfig3d, validat identic.
// Fara WebGL (device vechi) cade automat pe modul cu campuri (R5).
//
// Impartirea: use-cabinet-editor (starea si schimbarile), cabinet-facts (ce se poate si de ce nu),
// editor-shell / editor-stage (rama si modelul), cabinet-panels (dimensiuni, aspect),
// cabinet-interior (compartimentele), classic-fields (campurile clasice), furniture-controls
// (pat, masa, canapea si celelalte piese fara compartimente).

export default function Configurator3dStepUI(props: Configurator3dStepUIProps) {
  return (
    <>
      {isFurnitureKind(props.piece) ? <FurnitureControls {...props} /> : <CabinetControls {...props} />}
      {/* d4: in formular (onSnapshot dat) imaginea urca imediat ca fisier al ciornei; montat
          dupa controale, ca la iesirea de pe ecran sa gaseasca si captura facuta atunci */}
      {props.onSnapshot && <Snapshot3dAutoUpload />}
    </>
  );
}

function CabinetControls(props: Configurator3dStepUIProps) {
  const [webgl] = useState(() => hasWebGl());
  const [mode, setMode] = useState<EditorMode>(webgl ? '3d' : 'fields');
  const editor = useCabinetEditor(props, mode);
  if (!editor) return <EditorPlaceholder />;
  return <CabinetView editor={editor} mode={mode} onMode={webgl ? setMode : undefined} />;
}

function CabinetView({ editor, mode, onMode }: { editor: CabinetEditor; mode: EditorMode; onMode?: (mode: EditorMode) => void }) {
  const facts = useCabinetFacts(editor);
  return mode === '3d' ? (
    <Cabinet3d editor={editor} facts={facts} onClassic={() => onMode?.('fields')} />
  ) : (
    <CabinetClassic editor={editor} facts={facts} on3d={onMode && (() => onMode('3d'))} />
  );
}

type PartId = 'size' | 'inside' | 'look';

function Cabinet3d({ editor, facts, onClassic }: { editor: CabinetEditor; facts: CabinetFacts; onClassic: () => void }) {
  const t = useTranslations('Configurator.config3d');
  const { piece, config, activeZone, setActiveZone, toggleZone, snapshotFn } = editor;
  const root = useRef<HTMLDivElement>(null);
  const sticky = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const { layout, width } = useEditorLayout(root);
  const narrow = isNarrow(layout);
  const top = useStickyTop(root);
  const reveal = useRevealPanel({ sticky, panel, top, narrow });
  const [part, setPart] = useState<PartId>('size');
  const [activeSize, setActiveSize] = useState<SizeKey | null>(null);
  // pana la prima alegere facuta de om, modelul spune ca se poate apasa pe el
  const [picked, setPicked] = useState(false);

  // pe fila Interior (si unde partea are coloana ei) e mereu ales un compartiment: alegerile lui
  // se vad de la inceput, iar modelul spune ca se poate apasa pe altul
  const guided = (narrow ? part === 'inside' : layout === 'large') && config.columns.length > 0;
  const pickFirst = guided && !activeZone;
  useEffect(() => {
    if (pickFirst) setActiveZone({ col: 0, zone: 0 });
  }, [pickFirst, setActiveZone]);

  const openPart = (id: string) => {
    // in aceeasi clipa cu fila, ca derularea sa stie cat de inalt e panoul
    if (id === 'inside' && !activeZone && config.columns.length > 0) setActiveZone({ col: 0, zone: 0 });
    setPart(id as PartId);
    reveal();
  };
  // atingerea unui compartiment pe model: il alege si ii deschide / inchide usa sau sertarele
  const pick = (ref: ZoneRef) => {
    setPicked(true);
    setActiveZone(ref);
  };
  const onZoneClick = useSteady((ref: ZoneRef) => {
    pick(ref);
    toggleZone(ref);
    setActiveSize(null);
    setPart('inside');
    reveal();
  });
  const onSnapshotReady = useSteady((fn: SnapshotFn) => { snapshotFn.current = fn; });

  const chooser = (
    <PartChooser
      editor={editor}
      facts={facts}
      narrow={narrow}
      onPick={pick}
      width={layout === 'phone' ? width || 320 : layout === 'tablet' ? Math.round((width - 24) * 0.54) : width > 0 ? width - (layout === 'large' ? 632 : 332) : 320}
    />
  );
  const parts: EditorPart[] = [
    {
      id: 'size',
      label: t('parts.size'),
      icon: Ruler,
      content: <DimensionsPanel editor={editor} onSize={setActiveSize} className={layout === 'tablet' ? 'grid-cols-3' : undefined} />,
    },
    {
      id: 'inside',
      label: t('parts.inside'),
      icon: Columns3,
      content: narrow ? (
        // tableta: putin mai mult loc in stanga, ca numele si coloanele sa stea langa desen, nu sub el
        <div className={layout === 'tablet' ? 'grid grid-cols-[minmax(0,54fr)_minmax(0,46fr)] grid-rows-[auto_1fr] items-start gap-x-6' : 'flex flex-col gap-3'}>
          {chooser}
          <InteriorPanel editor={editor} facts={facts} narrow split={layout === 'tablet'} />
        </div>
      ) : (
        <InteriorPanel editor={editor} facts={facts} narrow={false} beside={layout === 'large'} />
      ),
    },
    {
      id: 'look',
      label: t('parts.look'),
      icon: Palette,
      content: <LookPanel editor={editor} facts={facts} className={layout === 'tablet' ? 'grid-cols-2' : undefined} />,
    },
  ];

  return (
    <EditorShell
      layout={layout}
      root={root}
      sticky={sticky}
      panel={panel}
      top={top}
      stage={
        <EditorStage
          kind={piece}
          config={config}
          layout={layout}
          showSizes={!narrow || part === 'size'}
          activeSize={narrow && part !== 'size' ? null : activeSize}
          reasons={facts.cleanupLines}
          hint={guided && !picked ? t('tapHint') : undefined}
          activeZone={narrow && part !== 'inside' ? null : activeZone}
          openZones={editor.openZones}
          onFrontSettled={editor.onFrontSettled}
          onZoneClick={onZoneClick}
          onSnapshotReady={onSnapshotReady}
        />
      }
      beside={chooser}
      parts={parts}
      part={part}
      onPart={openPart}
      footer={<EditorFooter piece={piece} config={config} onReset={editor.reset} onUndo={editor.undo} onClassic={onClassic} />}
    />
  );
}

function CabinetClassic({ editor, facts, on3d }: { editor: CabinetEditor; facts: CabinetFacts; on3d?: () => void }) {
  const t = useTranslations('Configurator.config3d');
  const root = useRef<HTMLDivElement>(null);
  const { width } = useEditorLayout(root);
  return (
    <div ref={root} className="flex flex-col gap-4">
      {on3d ? <BackTo3d onClick={on3d} /> : <p className="text-sm text-muted-foreground">{t('webglMissing')}</p>}
      <ClassicFields editor={editor} facts={facts} width={width} />
      <EditorFooter piece={editor.piece} config={editor.config} onReset={editor.reset} onUndo={editor.undo} />
    </div>
  );
}
