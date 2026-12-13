'use client';

import { Box } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Scene3dDialog } from '@/components/quoting3d';
import { workspaceScene } from '@/lib/quoting/scene-3d';
import type { QuotingCatalogItem, WorkspaceCabinetView } from '@/lib/quoting/types';

/* OR-7a: 3D-ul proiectului in spatiul de lucru (proprietar si angajat, si in doar citire). Scena se construieste din
   ultimul calcul afisat (aceleasi vederi pe corp ca lista, pe ambele cai, D-OR-26), doar cand fereastra e deschisa. */
export function Scene3dButton({ title, draft, cabinets, catalog }: {
  title: string;
  draft: { camere?: unknown; corpuri?: unknown } | null | undefined;
  cabinets: readonly WorkspaceCabinetView[] | undefined;
  catalog: readonly QuotingCatalogItem[];
}) {
  const t = useTranslations('Scene3d');
  const [open, setOpen] = useState(false);
  const view = useMemo(() => (open && draft && cabinets ? workspaceScene(draft, cabinets, catalog) : null), [open, draft, cabinets, catalog]);
  return (
    <>
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)} disabled={!cabinets} aria-label={t('openFirm')} title={t('openFirmHint')} data-testid="scene3d-open">
        <Box className="h-4 w-4" aria-hidden />
        <span className="hidden min-[1440px]:inline">{t('openFirm')}</span>
      </Button>
      {open && (
        <Scene3dDialog mode="firm" title={t('titleFirm', { title })} view={view} onClose={() => setOpen(false)} fileName="proiect-3d" />
      )}
    </>
  );
}
