'use client';

import type { production, SceneVisuals } from '@marketplace/pricing';
import { notFound } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { CabinetViewer, type CabinetViewerHighlight } from '@/components/production3d/cabinet-viewer';
import { SAMPLE_VISUALS, sampleModel } from '@/components/production3d/sample-model';
import type { ViewerApi } from '@/components/production3d/viewer-canvas';

// Productie: pagina de lucru a vizualizatorului 3D, pe proiectul de proba (calculat aici, cu un catalog inventat). DOAR in dev — in productie 404.
// Din consola sau din testul automat: window.__production3d.load(model, corp?, culori?) si .highlight(...); .api = poza si masuratorile.
interface DevBridge {
  load: (model: production.ProductionModel, cabinet?: string, visuals?: SceneVisuals) => void;
  highlight: (h: CabinetViewerHighlight | null) => void;
  select: (partId: string | null) => void;
  /** ce se vede acum (o recalculare de proba il trimite inapoi, copiat) */
  model?: production.ProductionModel;
  visuals?: SceneVisuals;
  api?: ViewerApi;
}

export default function Production3dDevPage() {
  const [data, setData] = useState<{ model: production.ProductionModel; visuals?: SceneVisuals } | null>(null);
  const [no, setNo] = useState('C2');
  const [selected, setSelected] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<CabinetViewerHighlight | null>(null);
  const [allHoles, setAllHoles] = useState(false);

  useEffect(() => {
    const w = window as unknown as { __production3d?: DevBridge };
    w.__production3d = {
      load: (model, cabinet, visuals) => { setData({ model, visuals }); setSelected(null); setHighlight(null); if (cabinet) setNo(cabinet); },
      highlight: setHighlight,
      select: setSelected,
    };
    return () => { delete w.__production3d; };
  }, []);

  // regulile implicite sau toate gaurile pornite: acelasi corp, model recalculat (camera ramane)
  useEffect(() => { setData({ model: sampleModel(allHoles), visuals: SAMPLE_VISUALS }); }, [allHoles]);
  useEffect(() => {
    const w = window as unknown as { __production3d?: DevBridge };
    if (w.__production3d) Object.assign(w.__production3d, data);
  }, [data]);

  const cabinet = useMemo(() => data?.model.cabinets.find((c) => c.no === no) ?? data?.model.cabinets[0], [data, no]);
  if (process.env.NODE_ENV === 'production') notFound();

  return (
    <main className="flex h-dvh flex-col gap-2 p-2">
      <div className="flex shrink-0 items-center gap-2 text-sm">
        <label htmlFor="production3d-cabinet">Corp</label>
        <select id="production3d-cabinet" className="min-h-9 min-w-0 rounded-md border border-border-2 bg-surface px-2" value={cabinet?.no ?? ''} onChange={(e) => { setNo(e.currentTarget.value); setSelected(null); setHighlight(null); }} data-testid="production3d-cabinet">
          {data?.model.cabinets.map((c) => <option key={c.id} value={c.no}>{c.no} · {c.name || c.type} · {c.W} × {c.H} × {c.D}</option>)}
        </select>
        <label className="flex shrink-0 items-center gap-1.5"><input type="checkbox" checked={allHoles} onChange={(e) => setAllHoles(e.currentTarget.checked)} data-testid="production3d-all-holes" />Toate găurile</label>
        <span className="truncate text-muted-foreground" data-testid="production3d-selected">{selected}</span>
      </div>
      {data && cabinet && (
        <CabinetViewer className="min-h-0 flex-1" model={data.model} cabinetId={cabinet.id} visuals={data.visuals} selectedPartId={selected} onSelectPart={setSelected} highlight={highlight}
          onApi={(api) => { const w = window as unknown as { __production3d?: DevBridge }; if (w.__production3d) w.__production3d.api = api; }} />
      )}
    </main>
  );
}
