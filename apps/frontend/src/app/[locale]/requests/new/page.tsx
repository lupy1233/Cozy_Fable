import type { Metadata } from 'next';
import { ConfiguratorWizard } from '@/components/configurator/configurator-wizard';
import { pageMetadata } from '../../_components/metadata';

// titlul filei („Cerere nouă · Cozy Home”); pagina ramane in afara cautarii, ca tot contul (robots.ts)
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return pageMetadata(locale, 'newRequest', '/requests/new', { noIndex: true });
}

// Configuratorul interactiv de cereri (inlocuieste vechiul formular pe o pagina).
export default function NewRequestPage() {
  return <ConfiguratorWizard />;
}
