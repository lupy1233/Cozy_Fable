import { notFound } from 'next/navigation';
import { ClientKitGallery } from './gallery';

// Piesele paginilor clientului, in toate starile (docs/design-tokens.md). DOAR in dev; in productie 404.
//   ?view=home | request | offers | empty   piesele asezate ca pe o pagina adevarata
//   ?open=viewer | sheet                     cu fereastra deschisa
export default async function ClientKitPage({ searchParams }: { searchParams: Promise<{ view?: string; open?: string }> }) {
  if (process.env.NODE_ENV === 'production') notFound();
  const { view, open } = await searchParams;
  return <ClientKitGallery view={view} open={open} />;
}
