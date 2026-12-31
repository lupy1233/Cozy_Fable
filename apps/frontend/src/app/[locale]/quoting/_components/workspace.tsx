'use client';

import { useQueryClient } from '@tanstack/react-query';
import { Download, RefreshCw } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { PerMeterComposed } from '@marketplace/pricing';
import type { QuotingDraft } from '@marketplace/shared';
import { Link } from '@/i18n/routing';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { QueryState } from '@/components/ui/query-state';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toaster';
import { BELOW_LG, useMediaQuery } from '@/components/ui/use-media-query';
import { projectViewState, refreshAccessOnRefusal, useLivePricing, useProjectDraft, useQuotingCatalog, useQuotingProject } from '@/hooks/use-quoting';
import { apiBlob } from '@/lib/api';
import { plainContactText } from '@/lib/contact-mask';
import { saveBlob } from '@/lib/download';
import { EditHistory, historyKey } from '@/lib/quoting/edit-history';
import { dropStalePairs } from '@/lib/quoting/planner';
import { composeEstimate, insertEstimate, takeExampleRequest } from '@/lib/quoting/per-meter-estimate';
import { addSeries, applyTemplate } from '@/lib/quoting/series-templates';
import type { QuotingAccessDto, QuotingCatalogItem, QuotingTemplateDto } from '@/lib/quoting/types';
import { MAX_DRAFT_CABINETS, addCabinet, bulkUpdate, duplicateCabinet, preferredRoom, removeCabinets, updateCabinet, viewsForDraft, type CabinetPatch, type DraftCabinet } from '@/lib/quoting/workspace-model';
import { cn } from '@/lib/utils';
import { useQuotingWorkspace } from '@/stores/quoting-workspace-store';
import { ReadOnlyBanner } from './access-notice';
import { AdjustmentsButton } from './adjustments';
import { CabinetList } from './cabinet-list';
import { useQuotingErrorText } from './error-text';
import { HeldEditsNotice, NewRulesNotice, OWN_RULES_SINCE, PricingNotice, ProjectWarnings, SaveBadge, SaveErrorNotice, loadErrorFallback, useCountdown } from './notices';
import { PerMeterButton } from './per-meter';
import { AiSketchButton } from '@/components/quoting/ai-proposal';
import { DocumentsButton } from './documents-dialog';
import { PresentationButton, PresentationView } from './presentation';
import { Scene3dButton } from './scene3d-button';
import { PlannerView } from './planner-view';
import { ProductionButton, ProductionView } from './production/production-view';
import { StartRulesBand } from '../rules/how-we-work/_components/start-rules-band';
import { DRAWING_WAIT_MAX_MS, DRAWING_WAIT_MS, SidePanel, useDelayedFlag, useFullscreenPanel } from './side-panel';
import { TotalsBar } from './totals-bar';
import { UndoImportNotice, useImportState } from './import-marks';

// OR-4 — spatiul de lucru al unui proiect: bara de sus (proiect, salvare, totaluri, ajustari, export), lista corpurilor
// si panoul lateral. Ciorna o tine salvarea automata (DraftSaver, in afara React: nimic nu se pierde la iesirea din
// pagina sau la revenire); pretul vine din useLivePricing (bugetul membrului, datele motorului reimprospatate).
export function Workspace({ projectId, userId, access }: { projectId: string; userId: string; access: QuotingAccessDto }) {
  const t = useTranslations('Quoting');
  const errText = useQuotingErrorText();
  const qc = useQueryClient();
  const readOnly = access.mode !== 'FULL';
  const viewCosts = access.permissions.viewCosts;
  const project = useQuotingProject(projectId);
  // docs/23 §11: corpul nou porneste de la cotele firmei, iar numarul usilor urmeaza latimea dupa regula ei
  const own = project.data?.construction;
  const catalog = useQuotingCatalog(project.data?.recipeSet ?? 'v1', !!project.data);
  const open = useQuotingWorkspace((s) => s.open);
  const activeId = useQuotingWorkspace((s) => s.activeId);
  const setActive = useQuotingWorkspace((s) => s.setActive);
  const selected = useQuotingWorkspace((s) => s.selected);
  const setSelected = useQuotingWorkspace((s) => s.setSelected);
  const presenting = useQuotingWorkspace((s) => s.presenting);
  const setPresenting = useQuotingWorkspace((s) => s.setPresenting);
  const fromDraft = useQuotingWorkspace((s) => s.productionPlace.source === 'draft');
  const panelOpen = useQuotingWorkspace((s) => s.panelOpen);
  const setPanelOpen = useQuotingWorkspace((s) => s.setPanelOpen);
  // OR-7b: planificatorul 3D in locul listei
  const planner = useQuotingWorkspace((s) => s.planner);
  const setPlanner = useQuotingWorkspace((s) => s.setPlanner);
  // docs/23: pagina Productie, in locul spatiului de lucru
  const production = useQuotingWorkspace((s) => s.production);
  const setProduction = useQuotingWorkspace((s) => s.setProduction);
  // OR-4 2d (livrabilul 2): sub 1024 px (telefon, tableta in picioare) lista ia toata latimea, iar panoul corpului se
  // deschide peste tot ecranul; de la 1024 px ramane asezarea de PC (lista + panoul de 400 px, R8)
  const narrow = useMediaQuery(BELOW_LG);

  useEffect(() => open(projectId), [open, projectId]);
  // OR-7b: anularea / refacerea editarilor facute cat planificatorul 3D e deschis (si a celor din panoul corpului, langa el).
  // Fiecare editare a spatiului de lucru trece pe aici; istoria se tine doar in planificator. Orice ciorna incarcata de pe
  // server (revizia altcuiva adusa la revenirea in fila, conflictul, anularea importului) goleste istoria: pasii vechi ar
  // suprascrie fara conflict ce a salvat altcineva
  const [history] = useState(() => new EditHistory<QuotingDraft>());
  // docs/23: „Alegeri pentru găurire” (balamalele, sertarele) facute in „Producție” au istoria lor, cat e deschisa pagina
  const [choices] = useState(() => new EditHistory<QuotingDraft>());
  const clearHistory = useCallback(() => {
    history.clear();
    choices.clear();
  }, [history, choices]);
  const { draft, edit: rawEdit, save, heldEdits, reloadFromServer } = useProjectDraft({ projectId, userId, project, readOnly, onLoad: clearHistory });
  // alt proiect: istoria porneste goala
  useEffect(() => clearHistory, [clearHistory, projectId]);
  const plannerRef = useRef(planner);
  plannerRef.current = planner;
  const productionRef = useRef(production);
  productionRef.current = production;
  const edit = useCallback(
    (fn: (d: QuotingDraft) => QuotingDraft, group?: string | null) =>
      rawEdit((d) => {
        // perechile scrise din 3D nu mai sunt adevarate dupa o editare din lista a corpurilor camerei (revizia OR-7b)
        const next = dropStalePairs(d, fn(d));
        if (next !== d && productionRef.current) {
          choices.record(d, group);
          // pasii planificatorului tin ciorne intregi, fara alegerea asta: anulati mai tarziu, ar sterge-o pe tacute
          history.clear();
        } else if (next !== d && plannerRef.current) history.record(d, group);
        return next;
      }),
    [rawEdit, history, choices],
  );
  const undo = useCallback(() => rawEdit((d) => history.undo(d) ?? d), [rawEdit, history]);
  const redo = useCallback(() => rawEdit((d) => history.redo(d) ?? d), [rawEdit, history]);
  useEffect(() => {
    if (!planner || save.state === 'conflict') history.clear();
  }, [planner, save.state, history]);
  useEffect(() => {
    if (!production || save.state === 'conflict') choices.clear();
  }, [production, save.state, choices]);
  // Ctrl+Z: in „Producție” anuleaza doar alegerile facute acolo, nu pasii planificatorului (deschis sau nu pe dedesubt)
  useEffect(() => {
    if (!(planner || production) || readOnly) return;
    const onKey = (e: KeyboardEvent) => {
      const k = historyKey(e);
      if (!k || e.defaultPrevented) return;
      if (e.target instanceof Element && e.target.closest('[role="dialog"]')) return;
      // o versiune inghetata pe ecran: ciorna nu se schimba pe la spatele omului
      if (production && useQuotingWorkspace.getState().productionPlace.source !== 'draft') return;
      e.preventDefault();
      if (production) rawEdit((d) => (k === 'undo' ? choices.undo(d) : choices.redo(d)) ?? d);
      else if (k === 'undo') undo();
      else redo();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [planner, production, readOnly, undo, redo, rawEdit, choices]);
  // OR-5a: starea pieselor importate din cerere (pe proiectul unei preluari); OR-5: si pe proiectul cu corpuri propuse de AI
  // loturile citirilor AI (pentru textul anuntului de anulare)
  const aiBatches = useMemo(
    () => new Set((draft?.corpuri ?? []).flatMap((c) => { const s = (c as { sursa?: { cheie?: unknown; lot?: unknown } }).sursa; return typeof s?.cheie === 'string' && s.cheie.startsWith('ai:') && typeof s.lot === 'string' ? [s.lot] : []; })),
    [draft?.corpuri],
  );
  const hasAiCabinets = !!project.data?.draft?.corpuri?.some((c) => String((c as { sursa?: { cheie?: unknown } }).sursa?.cheie ?? '').startsWith('ai:'));
  const importState = useImportState(projectId, !!project.data?.claimSlotId || hasAiCabinets);

  // selectia si corpul deschis urmeaza ciorna: id-urile care nu mai exista (stergere, reincarcare dupa conflict) ies din
  // selectie; fara corp deschis se deschide primul (selection-lifecycle)
  useEffect(() => {
    if (!draft) return;
    const ids = new Set(draft.corpuri.map((c) => c.id));
    const s = useQuotingWorkspace.getState();
    const keep = [...s.selected].filter((id) => ids.has(id));
    if (keep.length !== s.selected.size) s.setSelected(keep);
    if (!s.activeId || !ids.has(s.activeId)) s.setActive(draft.corpuri[0]?.id ?? null);
  }, [draft]);

  const live = useLivePricing({ projectId, userId, draft, viewCosts, readOnly, catalogStamp: access.catalogStamp, today: access.today });
  // corpurile cu tipul schimbat de la calcul iau zona tipului nou (stale-zone-after-retype)
  const views = useMemo(() => viewsForDraft(live.pricing?.cabinets ?? [], draft, live.pricedDraft), [live.pricing, live.pricedDraft, draft]);
  const catalogItems = useMemo(() => catalog.data?.items ?? [], [catalog.data]);
  const catalogMap = useMemo(() => new Map(catalogItems.map((i) => [i.id, i] as [string, QuotingCatalogItem])), [catalogItems]);
  // rezultatul e al ciornei afisate (in doar citire: al ciornei salvate afisate; readonly-closing-row-never-resolves)
  const pricingCurrent = live.current;
  // asteptarea desenului pe calea locala (etapa 2a, punctul 1), aici si nu in panou: panoul se remonteaza pe fiecare corp si
  // dupa prezentare, iar asteptarea ar reporni de la zero (runda 1: drawing-hold-resets-on-panel-remount); reporneste la
  // fiecare editare, cu plafon (drawing-placeholder-blink-on-rapid-edits)
  const drawingWaitedLong = useDelayedFlag(!pricingCurrent, live.path === 'local' ? DRAWING_WAIT_MS : 0, draft, DRAWING_WAIT_MAX_MS);
  // runda 1 2a (presenting-flag-survives-leaving-page): iesirea din proiect inchide prezentarea (altfel proiectul redeschis
  // pornea in prezentare)
  // la iesirea din proiect: fara prezentare si fara panoul pe tot ecranul (altfel reapare la redeschidere, nechemat)
  useEffect(
    () => () => {
      const s = useQuotingWorkspace.getState();
      s.setPresenting(false);
      s.setPanelOpen(false);
      s.setPlanner(false);
      s.setProduction(false);
    },
    [],
  );
  // OR-4 2d: pe telefon panoul deschis peste tot ecranul ia focusul („Înapoi la listă”), iar lista de dedesubt iese din
  // ordinea tabularii si din cititorul de ecran (inert); la inchidere focusul revine pe randul corpului
  useFullscreenPanel(narrow && panelOpen && !!activeId);

  const onPatch = useCallback((id: string, patch: CabinetPatch) => edit((d) => updateCabinet(d, id, patch, own)), [edit, own]);
  const onBulk = useCallback((patch: CabinetPatch) => edit((d) => bulkUpdate(d, selected, patch, own)), [edit, selected, own]);
  // doar corpurile sterse ies din selectie (stergerea din panou nu goleste o selectie facuta pentru editarea in bloc)
  const onRemove = useCallback(
    (ids: ReadonlySet<string>) => {
      edit((d) => removeCabinets(d, ids));
      setSelected([...selected].filter((id) => !ids.has(id)));
      if (activeId && ids.has(activeId)) {
        setActive(null);
        setPanelOpen(false);
      }
    },
    [edit, selected, setSelected, activeId, setActive, setPanelOpen],
  );
  // OR-4 2d: „Înapoi la listă” pe telefon — panoul se inchide, focusul revine pe randul corpului (ca la Esc)
  // OR-7b: clic pe un corp in 3D = corpul se deschide in panou (si pe telefon, peste tot ecranul)
  const openFromPlanner = useCallback(
    (id: string, quiet = false) => {
      setActive(id);
      // tragerea alege corpul fara panoul pe tot ecranul (s-ar muta orbeste sub el)
      if (narrow && !quiet) setPanelOpen(true);
    },
    [setActive, setPanelOpen, narrow],
  );
  const closePanel = useCallback(() => {
    setPanelOpen(false);
    requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-testid="row-open"][aria-current="true"]')?.focus());
  }, [setPanelOpen]);
  const onAdd = useCallback(
    (tip: string) => {
      let added: string | null = null;
      edit((d) => {
        const out = addCabinet(d, tip, preferredRoom(d, tip, useQuotingWorkspace.getState().activeId), own);
        added = out.id;
        return out.draft;
      });
      if (added) setActive(added);
    },
    [edit, setActive, own],
  );
  // etapa 2a: seria de latimi si sablonul de camera, fiecare o singura editare; primul corp nou se deschide in panou
  const onAddSeries = useCallback(
    (tip: string, widths: number[]) => {
      let first: string | null = null;
      edit((d) => {
        const activeId = useQuotingWorkspace.getState().activeId;
        // OR-Z: corpul deschis, de acelasi tip, da zonele seriei
        const model = d.corpuri.find((c) => c.id === activeId) as DraftCabinet | undefined;
        const out = addSeries(d, tip, widths, preferredRoom(d, tip, activeId), model, own);
        first = out.ids[0] ?? null;
        return out.draft;
      });
      if (first) setActive(first);
    },
    [edit, setActive, own],
  );
  const onApplyTemplate = useCallback(
    (template: QuotingTemplateDto) => {
      let first: string | null = null;
      edit((d) => {
        const out = applyTemplate(d, template);
        first = out.ids[0] ?? null;
        return out.draft;
      });
      if (first) setActive(first);
    },
    [edit, setActive],
  );
  const onInsertEstimate = useCallback(
    (composed: PerMeterComposed) => {
      let first: string | null = null;
      edit((d) => {
        const out = insertEstimate(d, composed);
        first = out.ids[0] ?? null;
        return out.draft;
      });
      if (first) setActive(first);
    },
    [edit, setActive],
  );
  // OR-4 2d: asistentul de pornire deschide proiectul nou cu ?example=bucatarie&m=3 — bucataria (estimarea pe metru) intra
  // o singura data, doar intr-o ciorna goala pe care o poate schimba; parametrul iese din adresa, ca reincarcarea sa nu
  // o mai puna inca o data
  const exampleDone = useRef(false);
  useEffect(() => {
    if (exampleDone.current || !draft || typeof window === 'undefined') return;
    const req = takeExampleRequest(window.location.href);
    if (!req) return;
    exampleDone.current = true;
    window.history.replaceState(window.history.state, '', req.cleanHref);
    if (readOnly || draft.corpuri.length > 0) return;
    const composed = composeEstimate(req.room, req.metres, own);
    if (composed.ok) onInsertEstimate(composed);
  }, [draft, readOnly, onInsertEstimate, own]);
  // copia facuta ultima data si corpul ei sursa: desenul copiei, cat n-are inca pret (new-cabinet-drawing-placeholder-on-ctrl-enter)
  const [copySource, setCopySource] = useState<{ copy: string; source: string } | null>(null);
  const duplicateActive = useCallback((): string | null => {
    if (!activeId) return null;
    let copy: string | null = null;
    edit((d) => {
      const out = duplicateCabinet(d, activeId);
      copy = out.id ?? null;
      return out.draft;
    });
    if (copy) {
      setCopySource({ copy, source: activeId });
      setActive(copy);
    }
    return copy;
  }, [edit, activeId, setActive]);
  const onDuplicate = useCallback(() => void duplicateActive(), [duplicateActive]);
  // Ctrl+Enter in panou: copia se deschide cu latimea gata de scris (configuratorul vechi: „adauga si inca unul”)
  const [focusWidthOf, setFocusWidthOf] = useState<string | null>(null);
  // runda 1 2a (ctrl-enter-from-position-advanced-tab-loses-focus): copia se deschide pe fila principala, unde e latimea
  const onAddAnother = useCallback(() => {
    useQuotingWorkspace.getState().setPanelTab('main');
    setFocusWidthOf(duplicateActive());
  }, [duplicateActive]);
  // o singura data: efectul panoului (copilul) a rulat deja; altfel panoul remontat mai tarziu (iesirea din prezentare,
  // revenirea pe acelasi corp) ar fura iar focusul
  useEffect(() => {
    if (focusWidthOf) setFocusWidthOf(null);
  }, [focusWidthOf]);

  // etapa 2a — Esc (aplicatia veche: iese din prezentare, inchide configuratorul). Doar ce n-a consumat altcineva: un
  // dialog / meniu (Radix), campul care isi anuleaza textul, seria care se goleste. In prezentare: iesirea; in panou:
  // focusul inapoi pe randul corpului din lista; altfel: selectia se goleste
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return;
      const s = useQuotingWorkspace.getState();
      if (s.presenting) {
        e.preventDefault();
        s.setPresenting(false);
        return;
      }
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest('[role="dialog"]')) return;
      if (s.production) {
        // corpul in 3D pe tot ecranul: Esc iese doar din ecranul intreg. Cel facut peste pagina asculta pe window, deci
        // dupa locul acesta: inchiderea se hotaraste la capatul evenimentului, daca nu l-a consumat nimeni
        if (document.fullscreenElement) return;
        const closeUnlessUsed = (end: KeyboardEvent) => {
          if (end === e && !end.defaultPrevented) useQuotingWorkspace.getState().setProduction(false);
        };
        window.addEventListener('keydown', closeUnlessUsed, { once: true });
        return;
      }
      if (target?.closest('[data-testid="side-panel"]')) {
        e.preventDefault();
        // OR-4 2d: pe telefon panoul pe tot ecranul se inchide (focusul trece pe randul corpului)
        if (s.panelOpen) {
          s.setPanelOpen(false);
          // dupa ce lista nu mai e inerta
          requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-testid="row-open"][aria-current="true"]')?.focus());
        } else document.querySelector<HTMLElement>('[data-testid="row-open"][aria-current="true"]')?.focus();
        return;
      }
      if (s.selected.size > 0) {
        e.preventDefault();
        s.clearSelection();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  // iesirea din prezentare intoarce focusul pe butonul care a deschis-o
  const presentButton = useRef<HTMLButtonElement>(null);
  const wasPresenting = useRef(presenting);
  useEffect(() => {
    if (wasPresenting.current && !presenting) presentButton.current?.focus();
    wasPresenting.current = presenting;
  }, [presenting]);
  const productionButton = useRef<HTMLButtonElement>(null);
  const wasProduction = useRef(production);
  useEffect(() => {
    if (wasProduction.current && !production) productionButton.current?.focus();
    wasProduction.current = production;
  }, [production]);

  // exportul e singura actiune ramasa in doar-citire: un esec se spune (pe cod), nu dispare (export-failure-silent)
  const [exporting, setExporting] = useState(false);
  const exportProject = async () => {
    setExporting(true);
    try {
      const blob = await apiBlob(`/quoting/projects/${projectId}/export`);
      saveBlob(blob, `${project.data?.number || t('exportFileFallback')}.json`);
    } catch (e) {
      toast.error(t('exportFailed', { reason: errText(e) }));
      refreshAccessOnRefusal(qc, e);
    } finally {
      setExporting(false);
    }
  };

  const waitS = useCountdown(live.waitUntil);
  const pricingError = live.error ? errText(live.error) : null;
  const saveReason = save.state === 'error' && save.error ? errText(save.error) : null;
  const totals = live.pricing?.totals;
  const workHours = viewCosts ? (totals?.hours ?? null) : (live.pricing?.workHours ?? null);
  const active = draft ? (draft.corpuri as DraftCabinet[]).find((c) => c.id === activeId) : undefined;
  const pricedActive = active && live.pricedDraft ? (live.pricedDraft.corpuri as DraftCabinet[]).find((c) => c.id === active.id) : undefined;

  // notitele (si bannerul doar citire / conflictul) stau in coloana listei: panoul lateral pastreaza toata inaltimea (1366 × 650)
  const noticesBox = 'flex shrink-0 flex-col gap-1.5 border-b border-border px-3 py-1.5 empty:hidden';
  // starea ciornei (doar citire, conflict, editari tinute): se vede si in pagina Productie, unde nu apar preturi
  const draftNotices = (
    <>
      {readOnly && <ReadOnlyBanner access={access} newTab={heldEdits} />}
      {save.state === 'conflict' && (
        <Alert
          tone="crimson"
          className="py-2"
          title={t('save.conflictTitle')}
          data-testid="save-conflict"
          action={
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={async () => {
                // citirea a esuat: conflictul ramane (nu se incarca o versiune veche din cache), iar omul afla de ce
                if (!(await reloadFromServer())) toast.error(t('save.reloadFailed'));
              }}
              data-testid="save-reload"
            >
              <RefreshCw className="h-4 w-4" />
              {t('save.reload')}
            </Button>
          }
        >
          {t('save.conflictBody')}
        </Alert>
      )}
      {heldEdits && <HeldEditsNotice />}
    </>
  );
  /* despre ciorna: o versiune are cotele cu care a fost inghetata */
  const newRules = !readOnly && own && project.data && project.data.updatedAt < OWN_RULES_SINCE && !!draft?.corpuri.length && <NewRulesNotice link={access.permissions.viewCosts} />;
  const saveNotice = saveReason && <SaveErrorNotice save={save} reason={saveReason} />;
  const notices = (
    <div className={noticesBox} data-testid="workspace-notices">
      {draftNotices}
      {newRules}
      {/* OR-5a: ultimul import din cerere se poate anula */}
      <UndoImportNotice projectId={projectId} sources={importState.sources} unsaved={save.unsaved || save.state === 'saving'} readOnly={readOnly} onUndone={reloadFromServer} aiBatches={aiBatches} />
      {saveNotice}
      {pricingError && <PricingNotice reason={pricingError} retryAt={live.retryAt} onRetry={live.retry} />}
      {live.pricing && (
        <ProjectWarnings warnings={live.pricing.projectWarnings} stale={live.pricing.stalePrices} stalePriceDays={catalog.data?.stalePriceDays} canEditCatalog={access.permissions.manageCatalog} />
      )}
    </div>
  );

  // ciorna SI proiectul; un 404 inlocuieste oricum spatiul de lucru (projectViewState)
  const viewState = projectViewState(project.error, !!draft && !!project.data);
  return (
    <QueryState
      pending={viewState.pending}
      error={viewState.error}
      onRetry={() => void project.refetch()}
      errorFallback={loadErrorFallback(project.error, () => void project.refetch(), true)}
      skeleton={<WorkspaceSkeleton />}
    >
      {draft && project.data && !viewState.error && (
        <div
          // OR-4 2d: pe telefon butoanele si campurile au cel putin 44 px (atingerea cu degetul); pe PC raman compacte
          className="flex min-h-0 flex-1 flex-col gap-2 max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_input[type=text]]:h-11 max-lg:[&_select]:h-11"
          data-testid="quoting-workspace"
          data-narrow={narrow || undefined} data-pricing-path={live.path} data-pricing-source={live.pricing?.source ?? ''}>
          {presenting ? (
            <PresentationView
              title={plainContactText(project.data.title)}
              today={access.today}
              draft={draft}
              views={views}
              totals={totals}
              current={pricingCurrent}
              failed={!!live.error}
              retryAt={live.retryAt}
              onRetry={live.retry}
              onExit={() => setPresenting(false)}
            />
          ) : production ? (
            <ProductionView
              projectId={projectId}
              userId={userId}
              projectNumber={project.data.number}
              projectTitle={plainContactText(project.data.title)}
              draft={draft}
              readOnly={readOnly}
              draftSaved={!save.unsaved && save.state !== 'saving'}
              catalog={catalogItems}
              catalogStamp={access.catalogStamp ?? null}
              conflict={save.state === 'conflict'}
              cabinets={live.pricing?.cabinets}
              activeCabinetId={activeId}
              canEditRules={access.permissions.manageCatalog}
              edit={edit}
              notices={
                <div className={`adm-pr-notices ${noticesBox}`} data-testid="workspace-notices">
                  {draftNotices}
                  {fromDraft && newRules}
                  {saveNotice}
                  {/* o versiune are regulile ei, inghetate: raspunsurile de azi nu ii schimba fisierele */}
                  {fromDraft && <StartRulesBand canRead={viewCosts} canEdit={access.permissions.manageCatalog && !readOnly} />}
                </div>
              }
              onExit={() => setProduction(false)}
            />
          ) : (
            <>
            {/* bara de sus: un singur rand si la 1366 px (cu discount si montaj), altfel panoul pierde un rand de inaltime;
                titlul se scurteaza primul (intreg in title) */}
            {/* OR-4 2d: pe telefon bara are doua randuri — (1) inapoi, titlul, salvarea; (2) totalul cu TVA si cele patru
                butoane mari (Ajustări, Prezentare, Documente, Exportă), mereu la vedere si in doar citire. Numarul proiectului
                si calea pretului se ascund; restul totalurilor cedeaza loc ca pe PC (R8) */}
            <div className="flex shrink-0 flex-nowrap items-center gap-x-3 whitespace-nowrap max-lg:flex-wrap max-lg:gap-y-1" data-testid="workspace-topbar">
              <Link href="/quoting" className="shrink-0 text-ui text-walnut hover:underline">
                ← {t('projects.back')}
              </Link>
              {/* R8: titlul ia ce ramane dupa totaluri (baza 0, creste pana la lungimea lui, cel mult 22rem), cel putin 5rem; abia
                  cand e la 5rem totalurile isi ascund randurile mai putin importante. Un flex-shrink mare nu ajunge: totalurile ar
                  pierde o fractiune de pixel si „Produse” ar trece pe randul ascuns. De la 1280 px titlul are locul lui, pana la
                  11rem (dupa numarul de litere: un titlu scurt nu lasa gol); peste, creste ca inainte */}
              <h1
                className="min-w-[5rem] max-w-max flex-1 overflow-hidden font-serif text-lg xl:min-w-[var(--title-min)]"
                style={{ '--title-min': `min(11rem, ${(project.data.title.length * 0.56).toFixed(1)}em)` } as CSSProperties}
                title={plainContactText(project.data.title)}
              >
                <span className="block max-w-[22rem] truncate">{plainContactText(project.data.title)}</span>
              </h1>
              <span className="shrink-0 font-mono text-meta text-muted-foreground max-lg:hidden">{project.data.number}</span>
              {!readOnly && <SaveBadge save={save} reason={saveReason} />}
              <span className="shrink-0 text-micro uppercase text-muted-foreground max-sm:hidden" title={t(`pricing.${live.path}Hint`)} data-testid="pricing-path">
                {/* asteptarea (pauza bugetului sau Retry-After dupa 429) are prioritate: altfel ar sta „Se calculeaza…” un minut */}
                {waitS ? t('pricing.waitIn', { s: waitS }) : live.busy ? t('pricing.busy') : t(`pricing.${live.path}`)}
              </span>
              {/* R8: totalurile cedeaza loc (se ascund de la cel mai putin important), butoanele niciodata: exportul ramane
                  in ecran si in doar citire, la orice latime si orice suma */}
              {/* fara min-w-0: cel mai lat element (totalul cu TVA) ramane */}
              {/* pe telefon: de aici incepe randul al doilea */}
              <div className="hidden basis-full max-lg:block" aria-hidden />
              {/* sub 640 px totalul cu TVA isi ia randul lui (altfel eticheta lui se taie langa cele patru butoane) */}
              <div className="ml-auto flex items-center justify-end max-lg:ml-0 max-lg:min-w-0 max-lg:flex-1 max-lg:justify-start max-sm:basis-full">
                <TotalsBar totals={totals} workHours={workHours} current={pricingCurrent} />
              </div>
              {/* sapte butoane de 44 px pe telefon: spatiu mic intre ele, ca ultimul sa nu iasa din margine */}
              <div className="flex shrink-0 items-center gap-3 max-lg:gap-1">
                <AdjustmentsButton
                  draft={draft}
                  viewCosts={viewCosts}
                  readOnly={readOnly}
                  installTotal={totals?.installation ?? null}
                  installStale={!pricingCurrent && !!totals}
                  onChange={(ajustari) => edit((d) => ({ ...d, ajustari: ajustari as QuotingDraft['ajustari'] }))}
                />
                <AiSketchButton projectId={projectId} readOnly={readOnly} draftSaved={!save.unsaved && save.state !== 'saving'} onImported={reloadFromServer} />
                <PresentationButton ref={presentButton} onClick={() => setPresenting(true)} />
                <Scene3dButton active={planner} disabled={!live.pricing?.cabinets} onToggle={() => setPlanner(!planner)} />
                <ProductionButton ref={productionButton} onClick={() => setProduction(true)} />
                <DocumentsButton projectId={projectId} readOnly={readOnly} viewCosts={viewCosts} draftSaved={!save.unsaved && save.state !== 'saving'} toComplete={(live.pricing?.toComplete ?? []).map((p) => p.name)} />
                <Button type="button" size="sm" variant="outline" onClick={() => void exportProject()} disabled={exporting} aria-label={t('export')} title={t('export')} data-testid="export-project">
                  <Download className="h-4 w-4" />
                  <span className="hidden min-[1680px]:inline">{t('export')}</span>
                </Button>
              </div>
            </div>

            <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_400px]">
              {planner ? (
                <PlannerView
                  draft={draft}
                  cabinets={live.pricing?.cabinets}
                  catalog={catalogItems}
                  readOnly={readOnly}
                  edit={edit}
                  history={history}
                  onUndo={undo}
                  onRedo={redo}
                  activeId={activeId}
                  onOpenCabinet={openFromPlanner}
                  onExit={() => setPlanner(false)}
                  projectId={projectId}
                  own={own}
                />
              ) : (
              <CabinetList
                draft={draft}
                views={views}
                catalog={catalogMap}
                catalogItems={catalogItems}
                viewCosts={viewCosts}
                readOnly={readOnly}
                onPatch={onPatch}
                onBulk={onBulk}
                onRemove={onRemove}
                onAdd={onAdd}
                onAddSeries={onAddSeries}
                onApplyTemplate={onApplyTemplate}
                canSaveTemplate={access.permissions.manageCatalog}
                quickActions={<PerMeterButton draft={draft} readOnly={readOnly} engine={live.engine} projectId={projectId} userId={userId} onInsert={onInsertEstimate} stalePriceDays={catalog.data?.stalePriceDays} canEditCatalog={access.permissions.manageCatalog} own={own} />}
                productsTotal={live.pricing?.totals.products ?? null}
                pricingCurrent={pricingCurrent}
                notices={notices}
                changedIds={importState.changed}
              />
              )}
              {/* un singur panou: pe PC e a doua coloana (contents: invelisul nu exista pentru grila), pe telefon acopera tot
                  ecranul doar cand omul a deschis un corp */}
              <div
                className={cn(narrow ? (panelOpen && active ? 'fixed inset-0 z-40 flex flex-col bg-background p-2' : 'hidden') : 'contents')}
                data-testid="side-panel-host"
                data-fullscreen={(narrow && panelOpen && !!active) || undefined}
              >
              <SidePanel
                // un panou pe corp: textul scris si respins intr-un camp nu trece la corpul urmator (numfield-panel-across-cabinets)
                key={active?.id ?? 'none'}
                cabinet={active}
                pricedCabinet={pricedActive}
                draft={draft}
                view={active ? views.get(active.id) : undefined}
                catalog={catalogMap}
                catalogItems={catalogItems}
                viewCosts={viewCosts}
                readOnly={readOnly}
                pricingPending={live.busy || !live.pricing}
                pricingCurrent={pricingCurrent}
                localPricing={live.path === 'local'}
                own={own}
                onPatch={(patch) => active && onPatch(active.id, patch)}
                onDuplicate={onDuplicate}
                onAddAnother={onAddAnother}
                canDuplicate={draft.corpuri.length < MAX_DRAFT_CABINETS}
                autoFocusWidth={!!active && focusWidthOf === active.id}
                drawingWaitedLong={drawingWaitedLong}
                sourceLayout={active && copySource?.copy === active.id ? (views.get(copySource.source)?.layout ?? null) : null}
                onRemove={() => active && onRemove(new Set([active.id]))}
                onClose={narrow ? closePanel : undefined}
                compact={!narrow}
                importChanged={!!active && importState.changed.has(active.id)}
              />
              </div>
            </div>
            </>
          )}
        </div>
      )}
    </QueryState>
  );
}

function WorkspaceSkeleton() {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <Skeleton className="h-9 w-full" />
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_400px]">
        <Skeleton className="h-full" />
        <Skeleton className="h-full" />
      </div>
    </div>
  );
}
