'use client';

import type { SceneView } from '@marketplace/pricing';
import { notFound } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Scene3dDialog } from '@/components/quoting3d';

// OR-7a: pagina de lucru pentru masurarea 3D-ului pe placa video (fps, cadre in repaus). DOAR in dev — in productie 404.
// Scena (vederea compacta, ca cea primita de client) se incarca din consola / din testul automat:
//   window.__scene3dLoad(view, 'firm' | 'client')
export default function Scene3dDevPage() {
  const [view, setView] = useState<SceneView | null>(null);
  const [mode, setMode] = useState<'firm' | 'client'>('firm');
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const w = window as unknown as { __scene3dLoad?: (v: SceneView, m?: 'firm' | 'client') => void };
    w.__scene3dLoad = (v, m = 'firm') => {
      setView(v);
      setMode(m);
      setOpen(true);
    };
    return () => {
      delete w.__scene3dLoad;
    };
  }, []);

  if (process.env.NODE_ENV === 'production') notFound();

  return (
    <main className="mx-auto max-w-3xl px-4 py-8">
      <h1 className="font-serif text-2xl">Scena 3D a ofertei — pagina de dev</h1>
      <p className="mt-2 text-sm text-muted-foreground" data-testid="scene3d-dev-ready">window.__scene3dLoad(view, mode)</p>
      {open && <Scene3dDialog mode={mode} title="Bucătărie în L (probă)" view={view} onClose={() => setOpen(false)} />}
    </main>
  );
}
