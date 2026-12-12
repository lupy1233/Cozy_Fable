'use client';

import { useQueryClient } from '@tanstack/react-query';
import { Download, RefreshCw } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { QuotingDraft } from '@marketplace/shared';
import { Link } from '@/i18n/routing';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { QueryState } from '@/components/ui/query-state';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from '@/components/ui/toaster';
import { refreshAccessOnRefusal, useLivePricing, useProjectDraft, useQuotingCatalog, useQuotingProject } from '@/hooks/use-quoting';
import { apiBlob } from '@/lib/api';
import { saveBlob } from '@/lib/download';
import type { QuotingAccessDto, QuotingCatalogItem } from '@/lib/quoting/types';
import { addCabinet, bulkUpdate, duplicateCabinet, removeCabinets, updateCabinet, viewsForDraft, type CabinetPatch, type DraftCabinet } from '@/lib/quoting/workspace-model';
import { useQuotingWorkspace } from '@/stores/quoting-workspace-store';
import { ReadOnlyBanner } from './access-notice';
import { AdjustmentsButton } from './adjustments';
import { CabinetList } from './cabinet-list';
import { useQuotingErrorText } from './error-text';
import { useQuotingFormat } from './format';
import { HeldEditsNotice, PricingNotice, ProjectWarnings, SaveBadge, SaveErrorNotice, loadErrorFallback, useCountdown } from './notices';
import { SidePanel } from './side-panel';

// OR-4 — spatiul de lucru al unui proiect: bara de sus (proiect, salvare, totaluri, ajustari, export), lista corpurilor
// si panoul lateral. Ciorna o tine salvarea automata (DraftSaver, in afara React: nimic nu se pierde la iesirea din
// pagina sau la revenire); pretul vine din useLivePricing (bugetul membrului, datele motorului reimprospatate).
export function Workspace({ projectId, userId, access }: { projectId: string; userId: string; access: QuotingAccessDto }) {
  const t = useTranslations('Quoting');
  const f = useQuotingFormat();
  const errText = useQuotingErrorText();
  const qc = useQueryClient();
  const readOnly = access.mode !== 'FULL';
  const viewCosts = access.permissions.viewCosts;
  const project = useQuotingProject(projectId);
  const catalog = useQuotingCatalog(project.data?.recipeSet ?? 'v1', !!project.data);
  const open = useQuotingWorkspace((s) => s.open);
  const activeId = useQuotingWorkspace((s) => s.activeId);
  const setActive = useQuotingWorkspace((s) => s.setActive);
  const selected = useQuotingWorkspace((s) => s.selected);
  const setSelected = useQuotingWorkspace((s) => s.setSelected);

  useEffect(() => open(projectId), [open, projectId]);
  const { draft, edit, save, heldEdits, reloadFromServer } = useProjectDraft({ projectId, userId, project, readOnly });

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

  const onPatch = useCallback((id: string, patch: CabinetPatch) => edit((d) => updateCabinet(d, id, patch)), [edit]);
  const onBulk = useCallback((patch: CabinetPatch) => edit((d) => bulkUpdate(d, selected, patch)), [edit, selected]);
  // doar corpurile sterse ies din selectie (stergerea din panou nu goleste o selectie facuta pentru editarea in bloc)
  const onRemove = useCallback(
    (ids: ReadonlySet<string>) => {
      edit((d) => removeCabinets(d, ids));
      setSelected([...selected].filter((id) => !ids.has(id)));
      if (activeId && ids.has(activeId)) setActive(null);
    },
    [edit, selected, setSelected, activeId, setActive],
  );
  const onAdd = useCallback(
    (tip: string) => {
      let added: string | null = null;
      edit((d) => {
        const out = addCabinet(d, tip);
        added = out.id;
        return out.draft;
      });
      if (added) setActive(added);
    },
    [edit, setActive],
  );
  const onDuplicate = useCallback(() => {
    if (!activeId) return;
    let copy: string | null = null;
    edit((d) => {
      const out = duplicateCabinet(d, activeId);
      copy = out.id ?? null;
      return out.draft;
    });
    if (copy) setActive(copy);
  }, [edit, activeId, setActive]);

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
  const notices = (
    <div className="flex shrink-0 flex-col gap-1.5 border-b border-border px-3 py-1.5 empty:hidden" data-testid="workspace-notices">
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
      {saveReason && <SaveErrorNotice save={save} reason={saveReason} />}
      {pricingError && <PricingNotice reason={pricingError} retryAt={live.retryAt} onRetry={live.retry} />}
      {live.pricing && (
        <ProjectWarnings warnings={live.pricing.projectWarnings} stale={live.pricing.stalePrices} stalePriceDays={catalog.data?.stalePriceDays} canEditCatalog={access.permissions.manageCatalog} />
      )}
    </div>
  );

  return (
    <QueryState
      // spatiul de lucru are nevoie de ciorna SI de proiect; o citire esuata fara ele arata eroarea (cu „Reincearca”), nu un
      // ecran gol (o ciorna nesalvata din fila ramane pastrata in salvarea automata). O reincarcare esuata nu ascunde un
      // proiect deja incarcat (load-error-blank-workspace)
      pending={!project.error && (!draft || !project.data)}
      error={draft && project.data ? null : project.error}
      onRetry={() => void project.refetch()}
      errorFallback={loadErrorFallback(project.error, () => void project.refetch(), true)}
      skeleton={<WorkspaceSkeleton />}
    >
      {draft && project.data && (
        <div className="flex min-h-0 flex-1 flex-col gap-2" data-testid="quoting-workspace" data-pricing-path={live.path} data-pricing-source={live.pricing?.source ?? ''}>
          {/* bara de sus: un singur rand si la 1366 px (cu discount si montaj), altfel panoul pierde un rand de inaltime;
              titlul se scurteaza primul (intreg in title) */}
          <div className="flex shrink-0 flex-nowrap items-center gap-x-3 whitespace-nowrap">
            <Link href="/quoting" className="shrink-0 text-ui text-walnut hover:underline">
              ← {t('projects.back')}
            </Link>
            <h1 className="min-w-0 max-w-[22rem] truncate font-serif text-lg" title={project.data.title}>
              {project.data.title}
            </h1>
            <span className="shrink-0 font-mono text-meta text-muted-foreground">{project.data.number}</span>
            {!readOnly && <SaveBadge save={save} reason={saveReason} />}
            <span className="shrink-0 text-micro uppercase text-muted-foreground" title={t(`pricing.${live.path}Hint`)} data-testid="pricing-path">
              {/* asteptarea (pauza bugetului sau Retry-After dupa 429) are prioritate: altfel ar sta „Se calculeaza…” un minut */}
              {waitS ? t('pricing.waitIn', { s: waitS }) : live.busy ? t('pricing.busy') : t(`pricing.${live.path}`)}
            </span>
            <div className="ml-auto flex shrink-0 items-center gap-3">
              <dl className="flex items-baseline gap-3 text-meta" data-testid="totals">
                <div className="flex items-baseline gap-1">
                  <dt className="text-muted-foreground">{t('totals.products')}</dt>
                  <dd className="font-mono tabular-nums" data-testid="total-products" data-products={totals?.products ?? ''}>
                    {f.money(totals?.products)}
                  </dd>
                </div>
                {totals?.discount ? (
                  <div className="flex items-baseline gap-1">
                    <dt className="text-muted-foreground">{t('totals.discount')}</dt>
                    <dd className="font-mono tabular-nums" data-testid="total-discount">
                      −{f.money(totals.discount)}
                    </dd>
                  </div>
                ) : null}
                <div className="flex items-baseline gap-1">
                  <dt className="text-muted-foreground">{t('totals.installation')}</dt>
                  <dd className="font-mono tabular-nums">{f.money(totals?.installation)}</dd>
                </div>
                {/* D-OR-18: orele de manopera pentru toti membrii (fara lei pentru cine nu vede costurile) */}
                {workHours != null && (
                  <div className="flex items-baseline gap-1">
                    <dt className="text-muted-foreground">{t('totals.hours')}</dt>
                    <dd className="font-mono tabular-nums" data-testid="total-hours">
                      {f.hours(workHours)}
                    </dd>
                  </div>
                )}
                <div className="flex items-baseline gap-1">
                  <dt className="text-muted-foreground">{t('totals.final')}</dt>
                  <dd className="font-mono text-ui font-semibold tabular-nums" data-testid="total-final" data-final={totals?.final ?? ''}>
                    {f.money(totals?.final)}
                  </dd>
                </div>
              </dl>
              <AdjustmentsButton draft={draft} viewCosts={viewCosts} readOnly={readOnly} installTotal={totals?.installation ?? null} onChange={(ajustari) => edit((d) => ({ ...d, ajustari: ajustari as QuotingDraft['ajustari'] }))} />
              <Button type="button" size="sm" variant="outline" onClick={() => void exportProject()} disabled={exporting} aria-label={t('export')} title={t('export')} data-testid="export-project">
                <Download className="h-4 w-4" />
                <span className="hidden min-[1440px]:inline">{t('export')}</span>
              </Button>
            </div>
          </div>

          <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_400px] gap-3">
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
              productsTotal={live.pricing?.totals.products ?? null}
              pricingCurrent={pricingCurrent}
              notices={notices}
            />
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
              onPatch={(patch) => active && onPatch(active.id, patch)}
              onDuplicate={onDuplicate}
              onRemove={() => active && onRemove(new Set([active.id]))}
            />
          </div>
        </div>
      )}
    </QueryState>
  );
}

function WorkspaceSkeleton() {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <Skeleton className="h-9 w-full" />
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_400px] gap-3">
        <Skeleton className="h-full" />
        <Skeleton className="h-full" />
      </div>
    </div>
  );
}
