import { Suspense } from 'react';
import { PublicShell } from '../_components/public-shell';
import { InspirationGallery } from './_components/gallery';
import { IdeaPagesSkeleton } from './_components/idea-pages';

// Caietul de idei. Titlul paginii (metadata) vine din layout.tsx; filtrele din adresa cer un <Suspense>.
export default function InspirationPage() {
  return (
    <PublicShell>
      <Suspense fallback={<IdeaPagesSkeleton />}>
        <InspirationGallery />
      </Suspense>
    </PublicShell>
  );
}
