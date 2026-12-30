'use client';

import type { ConstructionRules, production, SceneVisuals } from '@marketplace/pricing';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import { useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { ViewerBoundary } from './viewer-boundary';
import type { ViewerApi } from './viewer-canvas';
import { useOwnContext, useWebGl } from './webgl';

// Productie (docs/23): corpul in 3D, cu gaurile reale. Contractul cu pagina Productie; continutul se scrie in acelasi folder.
export interface CabinetViewerHighlight {
  partId: string;
  jointId?: string;
  purpose?: production.HolePurpose;
}

export interface CabinetViewerProps {
  model: production.ProductionModel;
  cabinetId: string;
  /** regulile cu care s-a facut modelul: din ele vin sfaturile firmei la „Montaj”; lipsa = cele obisnuite */
  rules?: Pick<production.ProductionRules, 'hand'>;
  /** regulile de constructie ale firmei (ProductionResult.construction): din ele vin cateva cote de la „Montaj”; lipsa = fara ele */
  construction?: ConstructionRules | null;
  /** aspectul materialelor din catalog (workspaceVisuals); lipsa = culori neutre pe fel de material */
  visuals?: SceneVisuals;
  selectedPartId: string | null;
  onSelectPart: (partId: string | null) => void;
  /** gaura / imbinarea aratata din desen sau din tabel */
  highlight?: CabinetViewerHighlight | null;
  className?: string;
  /** un numar deschide „Montaj” la pasul acela; cat ramane numar, si urmatorul corp ales se deschide tot asa */
  startStep?: number | null;
  /** montajul s-a inchis din butoanele lui; lipsa = focusul se intoarce pe „Montaj” */
  onStepsClose?: () => void;
  /** pasul la care e montajul, tinut de pagina: cand asezarea ei se schimba (tableta intoarsa) si corpul se deseneaza din nou, montajul
      continua de acolo */
  stepMemory?: StepMemory;
  /** poza si masuratorile scenei (pagina de dezvoltare) */
  onApi?: (api: ViewerApi) => void;
}

export interface StepMemory { current: { cabinetId: string; n: number } | null }

function ViewerSkeleton() {
  const t = useTranslations('Production3d');
  return (
    <div className="grid h-full min-h-60 place-items-center bg-surface-2" role="status" data-testid="production3d-loading">
      <div className="flex flex-col items-center gap-3 text-sm text-muted-foreground">
        {/* conturul unui corp, cat se incarca scena */}
        <svg viewBox="0 0 80 72" className="h-20 w-24 animate-pulse text-border-2 motion-reduce:animate-none" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden>
          <path d="M8 20 34 8l38 10v38L46 68 8 56zM8 20l38 10 26-12M46 30v38M27 25v36" />
        </svg>
        <span>{t('loading')}</span>
      </div>
    </div>
  );
}

// three.js se incarca doar cand se vede un corp. React tine minte o incarcare esuata: inca o incercare cere componente noi
const again = (error: unknown): never => { parts = loadParts(); throw error; };
const loadParts = () => ({
  Panel: dynamic(() => import('./viewer-panel').catch(again), { ssr: false, loading: ViewerSkeleton }),
  Drawing: dynamic(() => import('./viewer-fallback').catch(again), { ssr: false, loading: ViewerSkeleton }),
});
let parts = loadParts();

export function CabinetViewer({ className, ...props }: CabinetViewerProps) {
  const box = useRef<HTMLDivElement>(null);
  const supported = useWebGl(), free = useOwnContext(box);
  const [{ Panel, Drawing }, setParts] = useState(parts);
  return (
    <div ref={box} className={cn('relative h-full min-h-96 overflow-hidden rounded-xl border border-border bg-surface', className)} data-testid="cabinet-viewer">
      <ViewerBoundary resetKey={props.cabinetId} onRetry={() => setParts(parts)}>
        {supported === null || !free ? <ViewerSkeleton /> : supported ? <Panel {...props} /> : <Drawing model={props.model} cabinetId={props.cabinetId} />}
      </ViewerBoundary>
    </div>
  );
}
