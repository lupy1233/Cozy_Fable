'use client';

import { useTranslations } from 'next-intl';
import { Sheet, SheetBody, SheetContent, SheetFooter, SheetHeader } from '@/components/ui/sheet';
import { useNewBoard } from './new-board-form';

// Foaia de pe butonul „Colecție nouă”; se aduce abia la prima apasare.
export function NewBoardSheet({ onClose }: { onClose: () => void }) {
  const t = useTranslations('Inspiration');
  const { submit, field, button, focusField } = useNewBoard(onClose);
  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        width="sm"
        // nu `autoFocus` pe camp: foaia n-ar mai sti cui sa dea focusul inapoi la inchidere
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          focusField();
        }}
      >
        <form onSubmit={submit} className="contents">
          <SheetHeader title={t('createBoard')} />
          <SheetBody>{field}</SheetBody>
          <SheetFooter>{button}</SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
