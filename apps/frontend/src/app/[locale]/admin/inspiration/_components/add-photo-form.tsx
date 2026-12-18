'use client';

import { ROOM_TYPES, type RoomType } from '@marketplace/shared';
import { Image as ImageIcon, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Dropzone } from '@/components/ui/dropzone';
import { toast } from '@/components/ui/toaster';
import { useCreateInspiration, useUploadInspirationImage } from '@/hooks/use-admin-inspiration';
import { useAdminCompanies } from '@/hooks/use-company';
import { AdminDialog, Btn, DialogActions, FormField, IconBtn, SelectInput, TextInput } from '../../_ui';
import { TITLE_MAX, TITLE_MIN } from './edit-tags-dialog';
import { IMAGE_ACCEPT } from './photo-card';
import { EMPTY_TAGS, TagFields, type TagValues } from './tag-fields';

// Adaugarea unei lucrari: datele + etichetele pleaca prin create; imaginea aleasa aici se
// incarca imediat dupa, prin acelasi flux presign folosit pe carduri (invarianta 3.4).
// Starea sta in afara dialogului: daca se inchide din greseala, ce ai scris ramane.
export function AddPhotoDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useTranslations('AdminInspiration');
  const tc = useTranslations('Configurator');
  const companies = useAdminCompanies();
  const create = useCreateInspiration();
  const upload = useUploadInspirationImage();

  const [title, setTitle] = useState('');
  const [companyId, setCompanyId] = useState('');
  const [roomType, setRoomType] = useState<RoomType>('KITCHEN');
  const [tags, setTags] = useState<TagValues>(EMPTY_TAGS);
  const [imageUrl, setImageUrl] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [file, setFile] = useState<File | null>(null);

  const busy = create.isPending || upload.isPending;
  const titleOk = title.trim().length >= TITLE_MIN;
  const canSubmit = titleOk && !!companyId && !busy;

  const pickFile = (files: FileList) => {
    const f = files[0];
    if (!f) return;
    if (!IMAGE_ACCEPT.split(',').includes(f.type)) {
      toast.error(t('invalidImage'));
      return;
    }
    setFile(f);
  };

  const submit = async () => {
    if (!canSubmit) return;
    const created = await create
      .mutateAsync({
        title: title.trim(),
        companyId,
        roomType,
        ...tags,
        // cu un fisier ales, imaginea vine din upload, nu din URL
        imageUrl: file ? undefined : imageUrl.trim() || undefined,
        sourceUrl: sourceUrl.trim() || undefined,
        published: true,
      })
      .catch(() => null);
    if (!created) {
      toast.error(t('actionError'));
      return;
    }
    // lucrarea exista deja: formularul se goleste (firma si tipul raman, pentru urmatoarea)
    setTitle('');
    setImageUrl('');
    setSourceUrl('');
    setTags(EMPTY_TAGS);
    const picked = file;
    setFile(null);
    if (!picked) {
      onClose();
      toast.success(t('created'));
      return;
    }
    try {
      await upload.mutateAsync({ id: created.id, file: picked });
      toast.success(t('created'));
    } catch {
      toast.error(t('createdUploadFailed'));
    }
    onClose();
  };

  return (
    <AdminDialog open={open} wide onClose={onClose} title={t('addTitle')} description={t('addNote')} busy={busy}>
      {file ? (
        <div className="adm-field">
          <ImageIcon size={17} />
          <span className="adm-grow adm-filename" title={file.name}>
            {file.name}
          </span>
          <IconBtn label={t('removeFile')} onClick={() => setFile(null)} disabled={busy}>
            <X size={17} />
          </IconBtn>
        </div>
      ) : (
        <Dropzone onFiles={pickFile} accept={IMAGE_ACCEPT} multiple={false} label={t('dropLabel')} hint={t('dropHint')} className="adm-drop" />
      )}
      <FormField label={t('fields.title')} error={title.trim() !== '' && !titleOk ? t('titleTooShort') : undefined}>
        <TextInput value={title} onChange={(e) => setTitle(e.target.value)} maxLength={TITLE_MAX} />
      </FormField>
      <div className="adm-formgrid">
        <FormField label={t('fields.company')}>
          <SelectInput value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
            <option value="">{t('fields.companyPlaceholder')}</option>
            {companies.data?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </SelectInput>
        </FormField>
        <FormField label={t('fields.roomType')}>
          <SelectInput value={roomType} onChange={(e) => setRoomType(e.target.value as RoomType)}>
            {ROOM_TYPES.map((rt) => (
              <option key={rt} value={rt}>
                {tc(`rooms.type.${rt}`)}
              </option>
            ))}
          </SelectInput>
        </FormField>
      </div>
      <FormField label={t('fields.sourceUrl')} hint={t('fields.sourceUrlHint')}>
        <TextInput type="url" value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} placeholder="https://…" />
      </FormField>
      {!file && (
        <FormField label={t('fields.imageUrl')} hint={t('fields.imageUrlHint')}>
          <TextInput type="url" value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} placeholder="https://…" />
        </FormField>
      )}
      <TagFields value={tags} onChange={setTags} />
      <DialogActions onCancel={onClose} cancelLabel={t('cancel')} busy={busy}>
        <Btn variant="primary" disabled={!canSubmit} onClick={() => void submit()}>
          {busy ? t('adding') : t('addButton')}
        </Btn>
      </DialogActions>
    </AdminDialog>
  );
}
