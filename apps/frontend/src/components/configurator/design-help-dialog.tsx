'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useDirectCompany } from './wizard-frame';

// b8-3 (PO): trecerea pe "Am nevoie de ajutor" dupa ce clientul a raspuns la intrebari.
// Spune ce se intampla cu raspunsurile: nu pleaca la firme, dar raman in ciorna
// si revin daca debifeaza. `rooms` = numele camerelor care au deja raspunsuri.
export function DesignHelpConfirmDialog({
  open,
  rooms,
  wholeRequest,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  rooms: string[];
  // true = modul "Am nevoie de ajutor" pe toata cererea; false = bifa unei camere
  wholeRequest: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations('Configurator');
  const direct = useDirectCompany() !== undefined;
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onCancel()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] overflow-y-auto p-5 sm:p-6">
        <DialogHeader className="pr-8">
          <DialogTitle>{t(wholeRequest ? 'designHelpSwitch.titleAll' : 'designHelpSwitch.titleRoom')}</DialogTitle>
          <DialogDescription>
            {t(direct ? 'direct.texts.designHelpSwitch' : 'designHelpSwitch.body', { rooms: rooms.join(', ') })}
          </DialogDescription>
        </DialogHeader>
        <p className="rounded-lg bg-surface-2 px-4 py-3 text-sm text-ink-2 shadow-well">{t('designHelpSwitch.kept')}</p>
        <DialogFooter className="flex-col-reverse gap-2.5 sm:flex-row">
          <Button type="button" variant="outline" size="lg" onClick={onCancel}>
            {t('designHelpSwitch.cancel')}
          </Button>
          <Button type="button" variant="walnut" size="lg" className="max-sm:h-12" onClick={onConfirm}>
            {t('designHelpSwitch.confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
