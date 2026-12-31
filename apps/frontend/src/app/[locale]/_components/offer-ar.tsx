'use client';

import type { SceneView, SceneViewMaterial } from '@marketplace/pricing';
import { Smartphone } from 'lucide-react';
import { useMemo } from 'react';
import { ArButton } from '@/components/production3d/ar-button';
import { fromOffer, settleRoom } from '@/components/production3d/room-offer';
import { lookOf } from '@/components/quoting3d/scene-canvas';
import { Button } from '@/components/ui/button';

// „Vezi în camera ta”, sub imaginea ofertei: mobila firmei, la marimea ei, prin camera telefonului. Se incarca doar pe un telefon
// sau pe o tableta care stie (offer-picture.tsx intreaba intai); in rest nu exista. Doar placile si culorile din 3D-ul ofertei,
// aceleasi din fereastra 3D: fara preturi, fara nume.

const look = (m: SceneViewMaterial) => lookOf(m, false);

export default function OfferAr({ view, room }: { view: SceneView; room: number }) {
  const own = view.rooms[room];
  const model = useMemo(() => (own ? fromOffer(settleRoom(own, view.materials), view.materials, look) : null), [own, view.materials]);
  if (!model) return null;
  return (
    <ArButton
      what={{ room: model }}
      render={(button, text) => (
        <Button {...button} variant="outline" size="xl" className="mt-1.5 h-auto min-h-14 w-full justify-start gap-3 px-4 py-2 text-left text-foreground sm:w-auto sm:self-start sm:pr-6 [&_svg]:size-5">
          <Smartphone aria-hidden className="text-walnut" />
          <span className="flex min-w-0 flex-col items-start">
            <span className="text-lead">{text.label}</span>
            <span className="text-xs font-normal text-muted-foreground">{text.hint}</span>
          </span>
        </Button>
      )}
    />
  );
}
