'use client';

import { Box } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';

/* OR-7a: 3D-ul proiectului in spatiul de lucru (proprietar si angajat, si in doar citire). OR-7b: butonul deschide
   planificatorul 3D in locul listei (vederea, plus mutarea si adaugarea pe pereti cand ciorna se poate schimba); a doua
   apasare se intoarce la lista. Fara calcul (nicio piesa desenata inca) butonul asteapta. */
export function Scene3dButton({ active, disabled, onToggle }: { active: boolean; disabled: boolean; onToggle: () => void }) {
  const t = useTranslations('Scene3d');
  return (
    <Button type="button" size="sm" variant={active ? 'default' : 'outline'} onClick={onToggle} disabled={disabled} aria-pressed={active}
      aria-label={t('openFirm')} title={t('openFirmHint')} data-testid="scene3d-open">
      <Box className="h-4 w-4" aria-hidden />
      <span className="hidden min-[1440px]:inline">{t('openFirm')}</span>
    </Button>
  );
}
