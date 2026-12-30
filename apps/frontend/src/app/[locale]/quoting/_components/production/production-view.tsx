'use client';

import { ArrowLeft, Box, ChevronDown, CircleCheck, CircleX, ClipboardCheck, Drill, Factory, FolderDown, LayoutPanelLeft, RefreshCw, Search, TriangleAlert, Waypoints, WifiOff, X } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { forwardRef, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import type { QuotingDraft } from '@marketplace/shared';
import { Button } from '@/components/ui/button';
import { BELOW_LG, useMediaQuery } from '@/components/ui/use-media-query';
import { useProjectVersions } from '@/hooks/use-quoting-documents';
import { useQuotingProduction, type ProductionSource } from '@/hooks/use-quoting-production';
import { EstimateWaitError, QUOTING_KEYS } from '@/hooks/use-quoting';
import { programsOnce, sheetsOfPart, solvedSince } from '@/lib/quoting/production-flow';
import { productionIndex, type ProductionIndex } from '@/lib/quoting/production-model';
import { workspaceVisuals } from '@/lib/quoting/scene-3d';
import type { QuotingCatalogItem, WorkspaceCabinetView } from '@/lib/quoting/types';
import { cn } from '@/lib/utils';
import { useQuotingWorkspace, type ProductionStation, type ProductionStep, type ProductionTab } from '@/stores/quoting-workspace-store';
import { Btn, Empty, Notice } from '../../../admin/_ui';
import { useQuotingErrorText } from '../error-text';
import { useCountdown } from '../notices';
import type { Highlight } from './bits';
import { CabinetsTab } from './cabinets-tab';
import { CalcSheet, CODE_HINT_ID, CodeButton, CodeHint, RecalculateButton, SourceSelect, useFreeze, type CalcSource } from './calc-sheet';
import { ChecksTab } from './checks-tab';
import { DrillingChoices } from './choices';
import { CuttingTab } from './cutting-tab';
import { DrillingTab } from './drilling-tab';
import { FilesTab } from './files-tab';
import { FlowTab, shortList, type PageSize } from './flow-tab';
import { PartBar, PartScreen } from './part-screen';
import { PartSearch, usePartFinder } from './part-search';
import './flow.css';

// docs/23 — pagina „Producție”, in locul spatiului de lucru (ca prezentarea): fluxul de lucru, verificarile, debitarea,
// gaurirea, corpurile exacte in 3D si fisierele. Tot ce se vede vine dintr-un singur raspuns (ciorna de acum sau o versiune
// inghetata), deci poarta aceeasi amprenta. Fara preturi. Alegerea (corp, piesa, fata) e comuna tuturor filelor; o fila
// vizitata ramane montata, ascunsa, ca sa-si pastreze camera, filtrele si derularea. Sursa, fila si corpul se tin minte pe
// proiect (in memorie): iesirea la spatiul de lucru si intoarcerea nu o iau de la capat.

const TABS = [
  { id: 'flow', Icon: Waypoints },
  { id: 'checks', Icon: ClipboardCheck },
  { id: 'cutting', Icon: LayoutPanelLeft },
  { id: 'drilling', Icon: Drill },
  { id: 'cabinets', Icon: Box },
  { id: 'files', Icon: FolderDown },
] as const satisfies readonly { id: ProductionTab; Icon: typeof Box }[];
type Tab = ProductionTab;
const PANEL_ID = 'production-panel';
// ecran scund (telefon culcat, zoom 200 %): antetul, filele si subsolul ar lasa corpului o banda; pagina se deruleaza normal
const LOW_SCREEN = '(max-height: 599.98px)';
// pragurile paginii (nu cele ale spatiului de lucru): sub 860 px telefon, sub 1280 px tableta
const PHONE = '(max-width: 859.98px)';
const TABLET = '(max-width: 1279.98px)';

export const ProductionButton = forwardRef<HTMLButtonElement, { onClick: () => void }>(function ProductionButton({ onClick }, ref) {
  const t = useTranslations('Quoting.production');
  return (
    <Button ref={ref} type="button" size="sm" variant="outline" onClick={onClick} aria-label={t('open')} title={t('openHint')} data-testid="production-open">
      <Factory className="h-4 w-4" aria-hidden />
      <span className="hidden min-[1440px]:inline">{t('open')}</span>
    </Button>
  );
});

export interface ProductionViewProps {
  projectId: string;
  userId: string;
  projectNumber: string;
  projectTitle: string;
  draft: QuotingDraft;
  readOnly: boolean;
  draftSaved: boolean;
  catalog: readonly QuotingCatalogItem[];
  /** amprenta regulilor si a catalogului (/quoting/access): alta amprenta = alt calcul */
  catalogStamp: string | null;
  /** ciorna de pe ecran nu e cea de pe server: din ea nu se fac fisiere pana nu se reincarca */
  conflict: boolean;
  /** calculul de pret al ciornei, pe corpuri: din el se afla unde sta fiecare corp in camera */
  cabinets?: readonly WorkspaceCabinetView[];
  /** corpul deschis in spatiul de lucru: de la el se porneste */
  activeCabinetId: string | null;
  canEditRules: boolean;
  edit: (fn: (d: QuotingDraft) => QuotingDraft, group?: string | null) => void;
  // conflictul de salvare, doar citire, erorile: aceleasi ca in lista
  notices?: ReactNode;
  onExit: () => void;
}

export function ProductionView({ projectId, userId, projectNumber, projectTitle, draft, readOnly, draftSaved, catalog, catalogStamp, conflict, cabinets, activeCabinetId, canEditRules, edit, notices, onExit }: ProductionViewProps) {
  const t = useTranslations('Quoting.production');
  const errText = useQuotingErrorText();
  const phone = useMediaQuery(PHONE);
  const tablet = useMediaQuery(TABLET);
  const size: PageSize = phone ? 'S' : tablet ? 'M' : 'L';
  const narrow = useMediaQuery(BELOW_LG);
  const low = useMediaQuery(LOW_SCREEN);
  const place = useQuotingWorkspace((s) => s.productionPlace);
  const { source, tab, cabinetId: rememberedId } = place;
  const setPlace = useQuotingWorkspace((s) => s.setProductionPlace);
  const setSource = useCallback((next: ProductionSource) => setPlace({ source: next }), [setPlace]);
  const setCabinetId = useCallback((id: string) => setPlace({ cabinetId: id }), [setPlace]);
  const versions = useProjectVersions(projectId, true);
  const { dto, current, busy, offline, error, recalculate } = useQuotingProduction({ projectId, userId, source, draft, readOnly, catalogStamp });
  const index = useMemo(() => (dto ? productionIndex(dto) : null), [dto]);
  const visuals = useMemo(() => workspaceVisuals(catalog), [catalog]);

  // 3D-ul („Corpuri”) porneste la prima deschidere; din orice alta fila se ajunge la el, deci sta pregatit langa ea
  const [visited, setVisited] = useState<ReadonlySet<Tab>>(() => new Set<Tab>(tab === 'flow' ? ['flow'] : ['cabinets', tab]));
  // a doua apasare pe „Flux” iese din pagina unei statii la lista statiilor
  const openTab = useCallback(
    (next: Tab) => {
      setPlace(next === 'flow' && tab === 'flow' ? { tab: next, station: undefined } : { tab: next });
      setVisited((v) => (v.has(next) ? v : new Set([...v, next])));
    },
    [setPlace, tab],
  );
  // telefon: lista sau corpul / piesa (pe PC se vad amandoua)
  const [cabinetDetail, setCabinetDetail] = useState(false);
  const [drillingDetail, setDrillingDetail] = useState(false);

  /* alegerea comuna */
  const [partId, setPartId] = useState<string | null>(null);
  const [side, setSide] = useState<1 | 2>(1);
  const [highlight, setHighlight] = useState<Highlight | null>(null);
  // dupa o recalculare, corpul sau piesa pot sa nu mai existe
  const cabinet = index ? (index.cabinets.get(rememberedId ?? '') ?? index.cabinets.get(activeCabinetId ?? '') ?? index.dto.model.cabinets[0] ?? null) : null;
  const part = (index && partId && index.parts.get(partId)) || null;
  const choosePart = useCallback(
    (id: string | null) => {
      setPartId(id);
      setSide(1);
      setHighlight(null);
      const owner = id ? index?.parts.get(id)?.cabinetId : null;
      if (owner) setCabinetId(owner);
    },
    [index, setCabinetId],
  );
  const chooseCabinet = useCallback(
    (id: string) => {
      setCabinetId(id);
      setPartId(null);
      setSide(1);
      setHighlight(null);
    },
    [setCabinetId],
  );
  const showPart = useCallback(
    (id: string) => {
      choosePart(id);
      setCabinetDetail(true);
      openTab('cabinets');
    },
    [choosePart, openTab],
  );
  const showPlace = useCallback(
    (cabinet: string | undefined, part: string | undefined) => {
      if (part && index?.parts.has(part)) return showPart(part);
      if (!cabinet || !index?.cabinets.has(cabinet)) return;
      chooseCabinet(cabinet);
      setCabinetDetail(true);
      openTab('cabinets');
    },
    [index, showPart, chooseCabinet, openTab],
  );
  // dintr-o lista (verificari, statii) la locul din 3D: drumul inapoi duce chiar la randul de unde s-a plecat
  const [cameFrom, setCameFrom] = useState<{ tab: 'checks' | 'flow'; from: HTMLElement | null } | null>(null);
  const jump = useCallback(
    (tab: 'checks' | 'flow', go: () => void) => {
      setCameFrom({ tab, from: document.activeElement instanceof HTMLElement ? document.activeElement : null });
      go();
    },
    [],
  );
  const goBack = useCallback(() => {
    if (!cameFrom) return;
    setCameFrom(null);
    setPlace({ tab: cameFrom.tab });
    // randul e inca in pagina (fila ascunsa), deci poate primi focusul dupa ce se arata
    requestAnimationFrame(() => cameFrom.from?.isConnected && cameFrom.from.focus());
  }, [cameFrom, setPlace]);
  const openDrilling = useCallback(
    (id: string) => {
      choosePart(id);
      setDrillingDetail(true);
      openTab('drilling');
    },
    [choosePart, openTab],
  );
  // fiecare player isi tine pasul in acelasi loc (productionPlace.step); aici raman si cele dinainte, ca drumul Taie, Găurește,
  // iar Taie sa il lase pe om la placa lui. Un player inchis de om („Tot planul”) nu se mai redeschide de unde a ramas
  const steps = useRef<Partial<Record<ProductionStep['kind'], ProductionStep>>>({});
  const stepOf = useRef<ProductionStep['kind'] | null>(null);
  useEffect(() => {
    if (place.step) steps.current[place.step.kind] = place.step;
    else if (stepOf.current) delete steps.current[stepOf.current];
    stepOf.current = place.step?.kind ?? null;
  }, [place.step]);
  // o statie din flux: materialele, cantul si livrarea se deschid chiar acolo; celelalte sunt filele paginii, cu lucrul pornit
  // „pe rând”. Ultima statie se tine minte doar pe o versiune inghetata: ciorna se schimba sub mana omului
  const openStation = useCallback(
    (id: ProductionStation) => {
      if (!index) return;
      const { fingerprint, versionNo } = index.dto;
      if (id !== 'check' && versionNo !== null) setPlace({ last: { station: id, fingerprint } });
      const start = (kind: ProductionStep['kind'], partId?: string) => {
        const kept = steps.current[kind];
        const step = kept?.fingerprint === fingerprint ? kept : { kind, fingerprint, ...(partId ? { partId } : {}), n: 0 };
        setPlace({ step });
        return step;
      };
      if (id === 'check') return openTab('checks');
      if (id === 'cut') {
        start('cut');
        return openTab('cutting');
      }
      if (id === 'assemble') {
        start('assemble');
        setCabinetDetail(true);
        return openTab('cabinets');
      }
      if (id === 'drill') {
        // piesa deja aleasa ramane; altfel prima care are program (niciodata una oprita de o eroare)
        const { ready } = programsOnce(index);
        const first = ready.find((p) => p.part.id === partId) ?? ready[0];
        return first ? openDrilling(start('drill', first.part.id).partId ?? first.part.id) : openTab('drilling');
      }
      setPlace({ tab: 'flow', station: id });
    },
    [index, partId, setPlace, openTab, openDrilling],
  );
  const leaveStation = useCallback(() => setPlace({ station: undefined }), [setPlace]);
  // partea balamalelor se alege chiar in „Corpuri”: se deschide corpul si focusul merge pe alegeri
  const toChoices = useRef(false);
  const openChoices = (cabinetId: string) => {
    toChoices.current = true;
    showPlace(cabinetId, undefined);
  };
  useEffect(() => {
    if (!toChoices.current || tab !== 'cabinets') return;
    toChoices.current = false;
    const choice = document.querySelector<HTMLElement>('[data-testid="production-choices"] [role="radio"][tabindex="0"]');
    choice?.scrollIntoView?.({ block: 'nearest' });
    choice?.focus();
  });
  // corpul, in spatiul de lucru: acolo se schimba cotele, zonele si placile lui
  const openInProject = (cabinetId: string) => {
    const work = useQuotingWorkspace.getState();
    work.setActive(cabinetId);
    work.setPanelOpen(true);
    onExit();
  };

  // regulile se deschid in alta fila a browserului; la intoarcere se intreaba daca amprenta lor s-a schimbat. Daca da, cheia
  // calculului e alta si productia se recalculeaza singura, o singura data
  const qc = useQueryClient();
  const sawRules = useRef(false);
  useEffect(() => {
    const onReturn = () => {
      if (document.visibilityState !== 'visible' || !sawRules.current) return;
      sawRules.current = false;
      void qc.invalidateQueries({ queryKey: QUOTING_KEYS.access });
    };
    document.addEventListener('visibilitychange', onReturn);
    return () => document.removeEventListener('visibilitychange', onReturn);
  }, [qc]);

  /* „Caută piesa după cod” si ecranul „O piesă”, peste orice fila */
  const finder = usePartFinder(index, phone, (id) => showPlace(id, undefined));
  const { close: closeFinder } = finder;
  const finderShown = !!finder.open || (phone && finder.sheet);
  const findRef = useRef<HTMLButtonElement>(null);
  const leaveFinder = useCallback(() => {
    closeFinder();
    // focusul ramane in campul de cautare; pierdut odata cu ecranul inchis, se intoarce la lupa (telefon) sau la fila
    requestAnimationFrame(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      (findRef.current ?? document.querySelector<HTMLElement>(`#${PANEL_ID}-tab-${tab}`))?.focus();
    });
  }, [closeFinder, tab]);
  // de pe ecranul piesei in alta fila; din flux si din verificari se poate veni inapoi
  const fromPart = (go: () => void) => {
    closeFinder();
    if (tab === 'flow' || tab === 'checks') jump(tab, go);
    else go();
  };
  const part3d = (id: string) => fromPart(() => showPart(id));
  const partDrawing = (id: string, face: 1 | 2) =>
    fromPart(() => {
      openDrilling(id);
      // alegerea piesei porneste de la fata 1; aici se deschide cea scanata
      setSide(face);
    });
  const partBoard = (id: string) =>
    fromPart(() => {
      choosePart(id);
      // in „Tot planul” piesa aleasa se vede pe placa ei; daca debitarea e deschisa „pe rând”, trece si ea la placa piesei
      const board = index && steps.current.cut ? sheetsOfPart(index, id)[0] : undefined;
      if (index && board) setPlace({ step: { kind: 'cut', fingerprint: index.dto.fingerprint, material: board.materialId, sheet: board.sheets[0], n: 0 } });
      openTab('cutting');
    });

  const exitRef = useRef<HTMLButtonElement>(null);
  // intrarea muta focusul pe iesire: tastatura nu ramane pe un buton ascuns al spatiului de lucru
  useEffect(() => exitRef.current?.focus(), []);

  // Esc inchide pe rand ce e deasupra: ecranul piesei cautate, desenul piesei sau pagina statiei, apoi (spatiul de lucru, la capatul evenimentului, daca
  // nu l-a consumat nimeni) toata pagina. Ce e intins peste pagina (3D-ul, modul la masina) isi ia Esc-ul lui
  const partShown = !!part && (tab === 'cabinets' || tab === 'drilling' || tab === 'cutting');
  const stationShown = tab === 'flow' && !!place.station;
  useEffect(() => {
    if (!finderShown && !partShown && !stationShown) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || document.fullscreenElement) return;
      if (e.target instanceof Element && e.target.closest('[role="dialog"], [role="menu"]')) return;
      if (document.querySelector('[data-full="page"]')) return;
      e.preventDefault();
      if (finderShown) leaveFinder();
      else if (partShown) choosePart(null);
      else leaveStation();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [finderShown, partShown, stationShown, choosePart, leaveStation, leaveFinder]);
  const [codeExplained, setCodeExplained] = useState(false);
  const [calcOpen, setCalcOpen] = useState(false);

  // telefon tinut pe lat: se deruleaza toata pagina, deci o fila, o statie sau un corp nou se deschide de sus, nu de la inaltimea
  // la care ramasese pagina dinainte. Drumurile inapoi isi pun apoi focusul, deci si locul, pe randul de unde s-a plecat
  const panel = useRef<HTMLDivElement>(null);
  const flowing = low && narrow, opened = [tab, place.station, cabinetDetail, drillingDetail].join();
  useLayoutEffect(() => {
    if (flowing && panel.current && panel.current.getBoundingClientRect().top < 0) panel.current.scrollIntoView?.({ block: 'start' });
  }, [flowing, opened]);

  const stale = !!dto && !current;
  // ce s-a hotarat intre doua calcule se spune o data; urmatorul calcul fara nimic rezolvat sterge vorba
  const [solved, setSolved] = useState<string | null>(null);
  const before = useRef<ProductionIndex | null>(null);
  useEffect(() => {
    if (!index || stale || before.current === index) return;
    const done = before.current ? solvedSince(before.current, index) : [];
    before.current = index;
    setSolved(done.length ? done.map((d) => (d.cabinets.length ? t('checks.topicAt', { topic: t(`checks.topic.${d.topic}`), list: shortList(d.cabinets.map((c) => c.no)) }) : t(`checks.topic.${d.topic}`))).join(', ') : null);
  }, [index, stale, t]);
  // fisierele se fac doar din calculul de acum si, din ciorna, doar cat ea e si cea de pe server
  const conflicted = conflict && source === 'draft';
  const filesOff = conflicted ? t('files.conflict') : current ? null : offline ? t('offline') : error ? t('stale') : t('files.stale');
  // un proiect doar cu produse cumparate (canapele, lavoare) nu are ce taia si ce gauri
  const onlyBought = !!index && index.dto.model.cabinets.length > 0 && index.dto.model.cabinets.every((c) => index.stateOf(c.id) === 'BOUGHT');
  const ready = !!index && !!cabinet && !onlyBought;
  const waitUntil = error instanceof EstimateWaitError ? error.until : null;
  const waitS = useCountdown(waitUntil);
  const errorText = !error ? null : error instanceof EstimateWaitError ? (waitS ? t('error.wait', { s: waitS }) : t('error.waitOver')) : errText(error);
  const calc: CalcSource = { source, onSource: setSource, versions: versions.data ?? [], recalculate, waiting: busy || offline || waitS !== null, busy };
  const freeze = useFreeze({ projectId, readOnly, draftSaved, calc });
  const retry = (
    <Btn onClick={recalculate} disabled={calc.waiting} data-testid="production-retry">
      <RefreshCw size={17} className={cn(busy && 'adm-pr-sh-spin')} aria-hidden />
      {t('recalculate')}
    </Btn>
  );
  const isOffline = offline && (
    <span role="status" className="adm-pr-sh-live" data-testid="production-offline">
      <WifiOff size={15} className="adm-pr-sh-warn" aria-hidden />
      {t('offline')}
    </span>
  );
  // pe telefon si pe tableta incape doar forma scurta; ca datele de pe ecran sunt cele vechi se vede si din culoarea lor stinsa
  const isBusy = !offline && busy && (
    <span role="status" className="adm-pr-sh-live" title={stale ? t('recalculating') : undefined} data-testid="production-recalculating">
      <RefreshCw size={14} className="adm-pr-sh-spin adm-pr-sh-warn" aria-hidden />
      {stale && size === 'L' ? t('recalculating') : t('calculating')}
    </span>
  );
  const sourceName = source === 'draft' ? t('calc.draft') : t('calc.version', { n: source });
  const partScreen = index && finder.open && (
    <PartScreen
      index={index}
      open={finder.open}
      size={size}
      stale={stale}
      bar={size !== 'S' && <PartBar size={size} open={finder.open} onMove={finder.show} onClose={leaveFinder} />}
      onMove={finder.show}
      onSide={finder.setSide}
      onShow3d={part3d}
      onDrawing={partDrawing}
      onBoard={partBoard}
    />
  );

  return (
    <section
      className="adm-pr"
      aria-label={t('title')}
      aria-busy={busy || undefined}
      data-testid="production-view"
      data-size={size}
      data-tab={tab}
      data-finder={(size === 'S' && finderShown) || undefined}
      data-stale={stale || undefined}
      data-low={low ? (narrow ? 'flow' : 'fixed') : undefined}
    >
      <header className="adm-pr-sh-head">
        <button ref={exitRef} type="button" className="adm-pr-sh-exit" onClick={onExit} title={t('exitHint')} aria-label={t('exit')} data-testid="production-exit">
          {/* pe telefon sageata de dedesubt duce un pas inapoi, deci iesirea din Productie e un X */}
          {size === 'S' ? <X size={20} aria-hidden /> : <ArrowLeft size={19} aria-hidden />}
          {size === 'L' && <span>{t('exit')}</span>}
        </button>
        {size === 'S' ? (
          // titlul si randul cu codul sunt un singur buton mare: deschide „Calculul”
          <div className="adm-pr-sh-calc">
            <h1 className="adm-pr-sh-name" title={`${projectNumber} · ${projectTitle}`}>
              <span className="sr-only">{projectNumber}</span>
              {projectTitle}
              <span className="sr-only">{t('title')}</span>
            </h1>
            <p className="adm-pr-sh-calcline">
              {isBusy || (
                // codul se compara cu eticheta, deci ramane mereu intreg; numele sursei se scurteaza
                <>
                  <span>{sourceName}</span>
                  {index && <b>{index.dto.fingerprint}</b>}
                </>
              )}
              <ChevronDown size={13} aria-hidden />
            </p>
            <button type="button" aria-haspopup="dialog" aria-label={t('calc.open')} onClick={() => setCalcOpen(true)} data-testid="production-calc-open" />
          </div>
        ) : (
          <h1 className="adm-pr-sh-title" title={`${projectNumber} · ${projectTitle}`}>
            <span className="adm-pr-sh-number">{projectNumber}</span>
            <span className="adm-pr-sh-name">{projectTitle}</span>
            <span className="sr-only">{t('title')}</span>
          </h1>
        )}
        {ready && <HealthPill index={index} size={size} onOpen={() => openTab('checks')} />}
        {ready && size === 'S' && (
          <button ref={findRef} type="button" className="adm-pr-sh-exit" onClick={finder.start} aria-label={t('find.label')} title={t('find.label')} data-testid="production-find-open">
            <Search size={20} aria-hidden />
          </button>
        )}
        {size !== 'S' && (
          <>
            <SourceSelect calc={calc} />
            <RecalculateButton calc={calc} withText={size === 'L'} />
          </>
        )}
      </header>
      {size === 'S' && <CalcSheet open={calcOpen} onClose={() => setCalcOpen(false)} index={index} calc={calc} freeze={freeze} codeOpen={codeExplained} onCodeOpen={setCodeExplained} projectNumber={projectNumber} testNote={tab !== 'flow' && ready} />}
      {size === 'S' && isOffline && <div className="adm-pr-sh-strip">{isOffline}</div>}

      {notices}

      {dto && errorText && (
        <Notice tone="red" role="alert" className="adm-pr-sh-error" title={t('error.title')} action={retry} data-testid="production-error">
          {errorText} {t('stale')}
        </Notice>
      )}

      {!index ? (
        errorText ? (
          <div className="adm-pr-sh-center" data-testid="production-error">
            <Notice tone="red" role="alert" title={t('error.title')} action={retry}>
              {errorText}
            </Notice>
          </div>
        ) : (
          <Waiting label={offline ? t('offline') : t('calculating')} />
        )
      ) : !cabinet || onlyBought ? (
        <div className="adm-pr-sh-center" data-testid="production-empty">
          <Empty title={t(onlyBought ? 'empty.boughtTitle' : 'empty.title')}>
            <p>{t(onlyBought ? 'empty.boughtHint' : 'empty.hint')}</p>
            <Btn onClick={onExit}>{t('exit')}</Btn>
          </Empty>
        </div>
      ) : (
        <>
          <div className="adm-pr-sh-bar">
            <TabRow
              current={tab}
              onOpen={(next) => {
                setCameFrom(null);
                closeFinder();
                openTab(next);
              }}
            />
            <div className={size === 'S' ? 'sr-only' : 'adm-pr-sh-totals'} data-testid="production-totals">
              {size !== 'S' && (isOffline || isBusy)}
              <span className={size === 'M' ? 'sr-only' : 'adm-pr-sh-sum'} data-stale={stale || undefined}>
                {[
                  t('counts.cabinets', { n: index.totals.cabinets }),
                  t('counts.pieces', { n: index.totals.pieces }),
                  t('counts.holes', { n: index.totals.holes }),
                  index.totals.boards === null ? t('counts.noBoards') : t('counts.boards', { n: index.totals.boards }),
                ].join(' · ')}
              </span>
              {size !== 'S' && <CodeButton code={index.dto.fingerprint} open={codeExplained} onOpen={setCodeExplained} hintId={CODE_HINT_ID} stale={stale} />}
            </div>
            {size !== 'S' && <PartSearch index={index} finder={finder} />}
          </div>
          {size !== 'S' && <CodeHint open={codeExplained} />}

          {cameFrom && tab !== cameFrom.tab && (
            <div className="adm-pr-sh-return">
              <button type="button" onClick={goBack} data-testid="production-return">
                <ArrowLeft size={17} aria-hidden />
                {t(cameFrom.tab === 'checks' ? 'checks.do.back' : 'flow.back')}
              </button>
            </div>
          )}

          {/* ecran scund: pe telefon fila are inaltimea ei si se deruleaza toata pagina; pe un ecran lat, trei coloane de 560 px */}
          <div ref={panel} role="tabpanel" id={PANEL_ID} aria-labelledby={`${PANEL_ID}-tab-${tab}`} className="adm-pr-sh-panel" data-covered={(size !== 'S' && !!finder.open) || undefined}>
            {size !== 'S' && partScreen}
            <TabBody active={tab === 'flow'} mounted={visited.has('flow')}>
              <FlowTab
                index={index}
                active={tab === 'flow'}
                stale={stale}
                size={size}
                visuals={visuals}
                calc={calc}
                freeze={freeze}
                place={place}
                solved={solved}
                page={{ projectId, source, readOnly, stale, filesOff, onOpenPart: (cabinetId, partId) => jump('flow', () => showPlace(cabinetId, partId)), onOpenTab: openTab }}
                onStation={openStation}
                onBack={leaveStation}
                onCabinet={(id) => jump('flow', () => showPlace(id, undefined))}
              />
            </TabBody>
            <TabBody active={tab === 'checks'} mounted={visited.has('checks')}>
              <ChecksTab
                index={index}
                size={size}
                solved={solved}
                canEditRules={canEditRules}
                readOnly={readOnly}
                onShow={(cabinetId, partId) => jump('checks', () => showPlace(cabinetId, partId))}
                onDraft={() => setSource('draft')}
                onRules={() => {
                  sawRules.current = true;
                }}
                onHinges={(id) => jump('checks', () => openChoices(id))}
                onProject={openInProject}
                room={{ projectId, draft, cabinets }}
              />
            </TabBody>
            <TabBody active={tab === 'cutting'} mounted={visited.has('cutting')} title={t('tabs.cutting')}>
              <CuttingTab index={index} stale={stale} part={part} onPart={choosePart} onShow3d={showPart} onOpenFiles={() => openTab('files')} onOpenChecks={() => openTab('checks')} canEditRules={canEditRules} narrow={narrow} />
            </TabBody>
            <TabBody active={tab === 'drilling'} mounted={visited.has('drilling')} title={t('tabs.drilling')}>
              <DrillingTab index={index} stale={stale} part={part} side={side} onSide={setSide} onPart={choosePart} highlight={highlight} onHighlight={setHighlight} onShow3d={showPart} narrow={narrow} detail={drillingDetail} onDetail={setDrillingDetail} />
            </TabBody>
            <TabBody active={tab === 'cabinets'} mounted={visited.has('cabinets')} title={t('tabs.cabinets')}>
              <CabinetsTab
                index={index}
                stale={stale}
                visuals={visuals}
                cabinet={cabinet}
                part={part && part.cabinetId === cabinet.id ? part : null}
                side={side}
                onSide={setSide}
                onCabinet={chooseCabinet}
                onPart={choosePart}
                highlight={highlight}
                onHighlight={setHighlight}
                onOpenDrilling={openDrilling}
                choices={
                  source === 'draft' ? (
                    !readOnly && <DrillingChoices cabinet={cabinet} draft={draft} edit={edit} stale={stale} />
                  ) : !readOnly && cabinet.doors.some((d) => d.hinge === 'LEFT' || d.hinge === 'RIGHT') ? (
                    <p className="adm-pr-ch-frozen" data-testid="production-choices-frozen">
                      {t('choices.frozen')}
                    </p>
                  ) : null
                }
                size={size}
                room={{ projectId, draft, cabinets }}
                detail={cabinetDetail}
                onDetail={setCabinetDetail}
              />
            </TabBody>
            <TabBody active={tab === 'files'} mounted={visited.has('files')} title={t('tabs.files')}>
              <FilesTab index={index} current={filesOff === null} why={filesOff} projectId={projectId} source={source} onSource={setSource} readOnly={readOnly} draftSaved={draftSaved} visuals={visuals} cabinetId={cabinet.id} onShow={showPlace} onOpenChecks={() => openTab('checks')} canEditRules={canEditRules} />
            </TabBody>
          </div>
          {size === 'S' && finderShown && (
            // telefon: cautarea si piesa acopera pagina; campul ramane acelasi cat se schimba piesa
            <div className="adm-pr-fi-sheet" data-testid="find-sheet">
              <PartBar size={size} open={finder.open} field={<PartSearch index={index} finder={finder} full />} onMove={finder.show} onClose={leaveFinder} />
              {partScreen}
            </div>
          )}
          {tab !== 'flow' && size !== 'S' && (
            <footer className="adm-pr-sh-foot">
              <span data-testid="production-test-panel">{t('testPanel')}</span>
              <span data-testid="production-rules-source">{t(`rulesSource.${index.dto.rulesSource}`)}</span>
            </footer>
          )}
        </>
      )}
      <span className="sr-only" aria-live="polite">
        {index && !stale ? [solved && t('checks.solved', { list: solved }), t('fingerprint', { code: index.dto.fingerprint })].filter(Boolean).join('. ') : ''}
      </span>
    </section>
  );
}

// o fila deschisa o data ramane montata: `hidden` pastreaza derularea, filtrele si camera 3D
/** `title` = titlul filei, doar pentru cititoarele de ecran, la filele care incep direct cu titluri mici */
function TabBody({ active, mounted, title, children }: { active: boolean; mounted: boolean; title?: string; children: ReactNode }) {
  if (!mounted) return null;
  return (
    <div className="adm-pr-sh-body" hidden={!active} data-active={active || undefined}>
      {title && <h2 className="sr-only">{title}</h2>}
      {children}
    </div>
  );
}

// un singur rand de file pentru toate marimile: sus pe ecran lat, jos (cu semne) pe telefon, mutat doar din CSS
function TabRow({ current, onOpen }: { current: Tab; onOpen: (tab: Tab) => void }) {
  const t = useTranslations('Quoting.production.tabs');
  const list = useRef<HTMLDivElement>(null);
  const onKeyDown = (e: ReactKeyboardEvent, i: number) => {
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : e.key === 'ArrowRight' ? (i + 1) % TABS.length : e.key === 'ArrowLeft' ? (i + TABS.length - 1) % TABS.length : null;
    if (next === null) return;
    e.preventDefault();
    (list.current?.children[next] as HTMLElement | undefined)?.focus();
    onOpen(TABS[next].id);
  };
  return (
    <div ref={list} role="tablist" aria-label={t('label')} className="adm-pr-sh-tabs">
      {TABS.map(({ id, Icon }, i) => (
        <button key={id} type="button" role="tab" id={`${PANEL_ID}-tab-${id}`} aria-controls={PANEL_ID} aria-selected={current === id} tabIndex={current === id ? 0 : -1} onKeyDown={(e) => onKeyDown(e, i)} onClick={() => onOpen(id)}>
          <Icon size={20} strokeWidth={1.8} aria-hidden />
          {t(id)}
        </button>
      ))}
    </div>
  );
}

// erorile si avertizarile, la vedere in orice fila; apasarea deschide verificarile. Doar pe ecran lat incap si cuvintele
// (altfel ele raman pentru cititorul de ecran). Culoarea sta in semne, nu in tot butonul
function HealthPill({ index, size, onOpen }: { index: ProductionIndex; size: PageSize; onOpen: () => void }) {
  const t = useTranslations('Quoting.production.badge');
  const { errors, warnings } = index.totals;
  const Icon = errors ? CircleX : warnings ? TriangleAlert : CircleCheck;
  const count = (Sign: typeof CircleX, n: number, color: string) =>
    n > 0 && (
      <span className="adm-pr-sh-count">
        <Sign size={16} className={color} />
        {n}
      </span>
    );
  const none = !errors && !warnings;
  const long = size === 'L' || (none && size === 'M');
  return (
    <button type="button" onClick={onOpen} title={t('hint')} className="adm-pr-sh-pill" data-testid="production-health" data-errors={errors} data-warnings={warnings}>
      {!none && (
        <span className="adm-pr-sh-counts" hidden={long} aria-hidden data-testid="production-health-short">
          {count(CircleX, errors, 'adm-pr-sh-bad')}
          {count(TriangleAlert, warnings, 'adm-pr-sh-warn')}
        </span>
      )}
      {(none || long) && <Icon size={16} className={errors ? 'adm-pr-sh-bad' : warnings ? 'adm-pr-sh-warn' : 'adm-oktext'} aria-hidden />}
      <span className={long ? undefined : 'sr-only'} data-testid="production-health-text">
        {none ? t('ok') : [errors ? t('errors', { n: errors }) : '', warnings ? t('warnings', { n: warnings }) : ''].filter(Boolean).join(' · ')}
      </span>
    </button>
  );
}

/** pana vine primul calcul: randurile fluxului, in gri */
function Waiting({ label }: { label: string }) {
  return (
    <div className="adm-pr-sh-wait" role="status" aria-busy>
      <p>{label}</p>
      {Array.from({ length: 7 }, (_, i) => (
        <span key={i} className="adm-bone" aria-hidden />
      ))}
    </div>
  );
}
