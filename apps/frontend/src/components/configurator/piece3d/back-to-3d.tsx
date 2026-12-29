'use client';

import { Box } from 'lucide-react';
import { useTranslations } from 'next-intl';

// Din campurile clasice inapoi la model: un link, nu prima comanda a ecranului.
// Comutarea schimba tot ecranul, deci focusul e dus de aici: la venire pe acest link (exista doar dupa
// ce omul a cerut campurile), la plecare pe prima comanda a editorului 3D.
export function BackTo3d({ onClick }: { onClick: () => void }) {
  const t = useTranslations('Configurator.config3d');
  const back = () => {
    onClick();
    // un cadru mai tarziu, dupa ce editorul si-a masurat latimea
    requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-piece3d] button')?.focus({ preventScroll: true }));
  };
  return (
    <button type="button" autoFocus onClick={back} className="quiet-link touch-manipulation self-start rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-walnut">
      <Box aria-hidden className="h-4 w-4" />
      {t('mode3d')}
    </button>
  );
}
