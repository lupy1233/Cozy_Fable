import type { Metadata } from 'next';
import { pageMetadata } from '../_components/metadata';
import { PublicShell } from '../_components/public-shell';
import { StudioPage } from '@/components/studio/studio-page';

// Studio 3D (stil Sims building) — pagina publica, separata de formular:
// creezi corpuri in configuratorul 3D, le salvezi in biblioteca locala si le
// aranjezi intr-o camera 3D; de acolo pot pleca direct in cerere.
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return pageMetadata(locale, 'studio', '/studio');
}

export default function StudioRoutePage() {
  return (
    <PublicShell studio>
      <StudioPage />
    </PublicShell>
  );
}
