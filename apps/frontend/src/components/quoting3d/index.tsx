'use client';

import dynamic from 'next/dynamic';
import { Loader2 } from 'lucide-react';

// OR-7a: fereastra 3D (si three.js) se incarca doar la deschidere
export const Scene3dDialog = dynamic(() => import('./scene-dialog'), {
  ssr: false,
  loading: () => (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 backdrop-blur-sm">
      <Loader2 className="h-6 w-6 animate-spin text-white" />
    </div>
  ),
});
