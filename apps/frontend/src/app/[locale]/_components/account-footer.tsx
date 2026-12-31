'use client';

import { useSessionRole } from '@/hooks/use-auth';
import { SiteFooter } from './site-footer';

// Subsolul pe un rand de pe paginile contului: termenii, confidentialitatea si setarile de cookie-uri sunt la un deget si
// de acolo (F19: fereastra de cookie-uri spune „din subsolul paginii”). Doar pentru client si pentru vizitatorul din
// formular; firmele si adminul au consolele lor.
export function AccountFooter() {
  const { role } = useSessionRole();
  return !role || role === 'CLIENT' ? <SiteFooter variant="slim" /> : null;
}
