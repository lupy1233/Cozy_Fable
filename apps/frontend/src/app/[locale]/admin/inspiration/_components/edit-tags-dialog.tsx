'use client';

import { ROOM_TYPES, type InspirationPhotoDto, type InspirationPhotoInput, type RoomType } from '@marketplace/shared';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from '@/components/ui/toaster';
import { useUpdateInspiration } from '@/hooks/use-admin-inspiration';
import { AdminDialog, Btn, DialogActions, FormField, SelectInput, TextInput } from '../../_ui';
import { TagFields, type TagValues } from './tag-fields';

export const TITLE_MIN = 3;
export const TITLE_MAX = 150;

// Editarea unei lucrari: titlu, tip de mobilier si etichetele de filtrare (PATCH-ul existent).
// Se monteaza cu `key={photo.id}`, deci starea porneste mereu de la valorile lucrarii alese.
export function EditTagsDialog({ photo, onClose }: { photo: InspirationPhotoDto; onClose: () => void }) {
  const t = useTranslations('AdminInspiration');
  const tc = useTranslations('Configurator');
  const update = useUpdateInspiration();
  const [title, setTitle] = useState(photo.title);
  const [roomType, setRoomType] = useState<RoomType>(photo.roomType);
  const [tags, setTags] = useState<TagValues>({ colors: photo.colors, materials: photo.materials, systems: photo.systems });
  const titleOk = title.trim().length >= TITLE_MIN;

  const save = () => {
    if (!titleOk) return;
    // titlul si tipul pleaca doar daca s-au schimbat; etichetele pleaca mereu (lista intreaga)
    const patch: Partial<InspirationPhotoInput> = { ...tags };
    if (title.trim() !== photo.title) patch.title = title.trim();
    if (roomType !== photo.roomType) patch.roomType = roomType;
    update.mutate(
      { id: photo.id, patch },
      {
        onSuccess: () => {
          toast.success(t('updated'));
          onClose();
        },
        onError: () => toast.error(t('actionError')),
      },
    );
  };

  return (
    <AdminDialog open wide onClose={onClose} title={t('editTitle')} description={t('editHint')} busy={update.isPending}>
      <FormField label={t('fields.title')} error={title.trim() !== '' && !titleOk ? t('titleTooShort') : undefined}>
        <TextInput value={title} maxLength={TITLE_MAX} changed={title.trim() !== photo.title} onChange={(e) => setTitle(e.target.value)} />
      </FormField>
      <FormField label={t('fields.roomType')}>
        <SelectInput value={roomType} changed={roomType !== photo.roomType} onChange={(e) => setRoomType(e.target.value as RoomType)}>
          {ROOM_TYPES.map((rt) => (
            <option key={rt} value={rt}>
              {tc(`rooms.type.${rt}`)}
            </option>
          ))}
        </SelectInput>
      </FormField>
      <TagFields value={tags} onChange={setTags} />
      <DialogActions onCancel={onClose} cancelLabel={t('cancel')} busy={update.isPending}>
        <Btn variant="primary" onClick={save} disabled={!titleOk || update.isPending}>
          {t('saveEdit')}
        </Btn>
      </DialogActions>
    </AdminDialog>
  );
}
