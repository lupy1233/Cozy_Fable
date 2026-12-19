'use client';

import { SkeletonPage } from '@/components/ui/skeleton';
import { useSessionRole } from '@/hooks/use-auth';
import { Loading } from '../admin/_ui';

// Cat se afla sesiunea: aceeasi asezare ca paginile firmei (titlu, apoi continut), fara salturi.
// In afara consolei (vizitator, client) ramane scheletul site-ului.
export function FirmLoading() {
  const { role } = useSessionRole();
  if (role !== 'COMPANY_USER') return <SkeletonPage variant="list" />;
  return (
    <>
      <div className="adm-pagehead adm-headbone">
        <span className="adm-bone" />
      </div>
      <Loading rows={6} />
    </>
  );
}
