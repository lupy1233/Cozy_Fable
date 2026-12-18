'use client';

import type { InspirationPhotoDto } from '@marketplace/shared';
import { Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from '@/components/ui/toaster';
import {
  useAdminInspiration,
  useDeleteInspiration,
  useReviewInspiration,
  useUpdateInspiration,
  useUploadInspirationImage,
} from '@/hooks/use-admin-inspiration';
import { Btn, Empty, LoadFailed, Loading, PageHead, SearchInput, Tags } from '../_ui';
import { AddPhotoDialog } from './_components/add-photo-form';
import { EditTagsDialog } from './_components/edit-tags-dialog';
import { PhotoCard } from './_components/photo-card';
import { inspirationReviewErrorKey } from './review-error';

// Administrarea galeriei de inspiratie (F6, item 3): adaugare poze cu atribuirea firmei +
// etichete de filtrare (culori/materiale/deschidere), publicare/featured si stergere (soft).
// Imaginea: upload sau URL extern. Lista se filtreaza si se cauta pe client.

const FILTERS = ['all', 'toReview', 'published', 'featured', 'noImage'] as const;
type ListFilter = (typeof FILTERS)[number];

const MATCH: Record<ListFilter, (p: InspirationPhotoDto) => boolean> = {
  all: () => true,
  // PL-3: pozele trimise de firme care asteapta verificarea
  toReview: (p) => p.source === 'COMPANY' && p.reviewStatus === 'PENDING',
  published: (p) => p.published,
  featured: (p) => p.featured,
  noImage: (p) => !p.imageUrl,
};

// cautare fara diacritice si fara majuscule
const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();

export default function AdminInspirationPage() {
  const t = useTranslations('AdminInspiration');
  const list = useAdminInspiration();
  const update = useUpdateInspiration();
  const remove = useDeleteInspiration();
  const upload = useUploadInspirationImage();
  const review = useReviewInspiration();

  const [filter, setFilter] = useState<ListFilter>('all');
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const photos = list.data ?? [];
  const q = norm(query.trim());
  const visible = photos.filter((p) => MATCH[filter](p) && (!q || norm(`${p.title} ${p.company.name}`).includes(q)));
  const editing = photos.find((p) => p.id === editingId) ?? null;
  const fail = (err?: unknown) => toast.error(t(inspirationReviewErrorKey(err)));
  const addButton = (
    <Btn variant="primary" onClick={() => setAdding(true)}>
      <Plus size={17} />
      {t('addTitle')}
    </Btn>
  );

  return (
    <>
      <PageHead title={t('title')} note={t('subtitle')}>
        {addButton}
      </PageHead>
      <div className="adm-stack">
        <SearchInput label={t('search')} value={query} onChange={(e) => setQuery(e.target.value)} />
        <Tags<ListFilter>
          label={t('filterLabel')}
          value={filter}
          onChange={setFilter}
          options={FILTERS.map((f) => ({ value: f, label: t(`filter.${f}`), count: list.data ? photos.filter(MATCH[f]).length : undefined }))}
        />
        {list.isPending && <Loading rows={8} />}
        {list.isError && <LoadFailed onRetry={() => void list.refetch()} />}
        {visible.length > 0 && (
          <div className="adm-shots adm-photos">
            {visible.map((p) => (
              <PhotoCard
                key={p.id}
                photo={p}
                onToggle={(patch) => update.mutate({ id: p.id, patch }, { onError: fail })}
                onDelete={() => remove.mutate(p.id, { onError: fail })}
                onUpload={(file) => upload.mutate({ id: p.id, file }, { onError: () => toast.error(t('uploadError')) })}
                onEdit={() => setEditingId(p.id)}
                onReview={(decision, reason, seen) =>
                  review.mutate(
                    { id: p.id, decision, reason, submittedAt: seen ?? p.submittedAt ?? '' },
                    { onError: fail, onSuccess: () => toast.success(t(decision === 'approve' ? 'review.approved' : 'review.rejected')) },
                  )
                }
                reviewing={review.isPending && review.variables?.id === p.id}
                uploading={upload.isPending && upload.variables?.id === p.id}
              />
            ))}
          </div>
        )}
        {list.data && photos.length === 0 && <Empty title={t('empty')}>{addButton}</Empty>}
        {photos.length > 0 && visible.length === 0 && (
          <Empty title={t('emptyFiltered')}>
            <Btn
              onClick={() => {
                setFilter('all');
                setQuery('');
              }}
            >
              {t('showAll')}
            </Btn>
          </Empty>
        )}
      </div>

      <AddPhotoDialog open={adding} onClose={() => setAdding(false)} />
      {editing && <EditTagsDialog key={editing.id} photo={editing} onClose={() => setEditingId(null)} />}
    </>
  );
}
