'use client';

import type { INSPIRATION_NOTE_MAX, InspirationBoardItemMetaDto, RoomType } from '@marketplace/shared';
import { Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useRef, useState } from 'react';
import { INSPIRATION_ROOM_TYPES } from '@/components/configurator/inspiration-room-types';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { Sheet, SheetBody, SheetContent, SheetFooter, SheetHeader } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { useUpdateBoardItem } from '@/hooks/use-inspiration-boards';

// din pachetul comun vine doar tipul: daca limita se schimba acolo, randul acesta nu mai compileaza
const NOTE_MAX: typeof INSPIRATION_NOTE_MAX = 200;

// E-client-34: notita + camera pentru o salvare din colectie, intr-o foaie de jos pe telefon.
// Notita e privata pana o ataseaza clientul la o cerere; goala = se sterge.
export function BoardItemNoteEditor({
  boardId,
  photoId,
  title,
  meta,
  onClose,
}: {
  boardId: string;
  photoId: string;
  /** numele ideii */
  title: string;
  meta: InspirationBoardItemMetaDto | undefined;
  onClose: () => void;
}) {
  const t = useTranslations('Inspiration');
  const tc = useTranslations('Configurator');
  const uid = useId();
  const text = useRef<HTMLTextAreaElement>(null);
  const update = useUpdateBoardItem(boardId);
  const [note, setNote] = useState(meta?.note ?? '');
  const [roomType, setRoomType] = useState<RoomType | ''>(meta?.roomType ?? '');

  const save = () => {
    update.mutate(
      { photoId, note: note.trim() === '' ? null : note.trim(), roomType: roomType === '' ? null : roomType },
      { onSuccess: onClose },
    );
  };

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        width="sm"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          text.current?.focus();
        }}
      >
        <SheetHeader title={title} />
        <SheetBody className="flex flex-col gap-4">
          <div>
            <label htmlFor={`${uid}-note`} className="mb-1.5 block text-sm font-medium">
              {t('noteLabel')}
            </label>
            <Textarea
              ref={text}
              id={`${uid}-note`}
              rows={4}
              value={note}
              maxLength={NOTE_MAX}
              placeholder={t('notePlaceholder')}
              aria-describedby={`${uid}-counter`}
              onChange={(e) => setNote(e.target.value)}
            />
            <p id={`${uid}-counter`} className="mt-1 text-right text-xs tabular-nums text-muted-foreground">
              {tc('inspirationPicker.noteCounter', { count: note.length, max: NOTE_MAX })}
            </p>
          </div>
          <div>
            <label htmlFor={`${uid}-room`} className="mb-1.5 block text-sm font-medium">
              {t('roomForLabel')}
            </label>
            <Select id={`${uid}-room`} value={roomType} onChange={(e) => setRoomType(e.target.value as RoomType | '')} className="h-12 sm:h-11">
              <option value="">{t('roomAny')}</option>
              {INSPIRATION_ROOM_TYPES.map((rt) => (
                <option key={rt} value={rt}>
                  {tc(`rooms.type.${rt}`)}
                </option>
              ))}
            </Select>
          </div>
          {update.isError && (
            <p role="alert" className="text-sm text-crimson">
              {t('noteError')}
            </p>
          )}
        </SheetBody>
        <SheetFooter>
          <Button type="button" variant="walnut" size="xl" className="w-full sm:w-auto" onClick={save} disabled={update.isPending}>
            {update.isPending && <Loader2 aria-hidden className="animate-spin" />}
            {t('noteSave')}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
