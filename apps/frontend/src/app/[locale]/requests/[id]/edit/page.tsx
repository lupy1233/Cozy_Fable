'use client';

import { useTranslations } from 'next-intl';
import { useParams } from 'next/navigation';
import { useRef } from 'react';
import { ConfiguratorWizard } from '@/components/configurator/configurator-wizard';
import { WizardSkeleton } from '@/components/configurator/wizard-frame';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { useRequest } from '@/hooks/use-requests';
import { Link } from '@/i18n/routing';
import { RequestCover } from '../../../_components/request-cover';
import { canRepostWithChanges, requestEditability, type RequestEditability } from '../request-editability';

// Editarea unei cereri publicate: acelasi wizard, rehidratat din answers-ul
// salvat pe camere (configuratorState e null dupa publish). Limitele de edit
// (3 pre-claim / 1 post-claim) sunt aplicate de server la salvare.
// Garda: o cerere care nu mai poate fi editata (de ex. are oferte) arata acelasi mesaj ca
// pagina cererii si legatura inapoi, nu editorul — aceeasi regula ca butonul "Editeaza".
// f6-2: cererea expirata cu republicarea nefolosita deschide formularul pentru „Republica cu
// modificari” (salvarea o republica; nu se numara la editari).
type Gate = RequestEditability & { repost: boolean };

export default function EditRequestPage() {
  const params = useParams<{ id: string }>();
  const t = useTranslations('Requests');
  const tc = useTranslations('Configurator');
  const request = useRequest(params.id);
  // decizia se ia o singura data, la prima incarcare: salvarea editarii actualizeaza cererea
  // (ultima editare consumata / cererea republicata) si nu are voie sa scoata formularul inainte de redirect
  const decided = useRef<Gate | null>(null);
  if (!decided.current && request.data) {
    decided.current = { ...requestEditability(request.data), repost: canRepostWithChanges(request.data) };
  }

  // aceeasi forma ca formularul care urmeaza, ca pagina sa nu sara
  if (request.isPending) return <WizardSkeleton label={tc('loading')} />;
  // erorile (inexistenta, a altcuiva, sesiune expirata) raman tratate de formular, ca inainte
  const gate = decided.current;
  if (gate && !gate.canEdit && !gate.repost) {
    return (
      <>
        {/* titlul paginii, ca la formular; pe ecran il spune cardul */}
        <h1 className="sr-only">{tc('editTitle')}</h1>
        <EmptyState
          variant="card"
          picture={<RequestCover roomTypes={(request.data?.rooms ?? []).map((r) => r.roomType)} size="card" ratio="fill" sizes="320px" chip />}
          title={t(`edits.${gate.noteKey}`, { remaining: gate.remaining })}
          action={
            <Button asChild variant="walnut" size="lg">
              <Link href={`/requests/${params.id}`}>← {t('backToRequest')}</Link>
            </Button>
          }
        />
      </>
    );
  }
  return <ConfiguratorWizard editId={params.id} repost={gate?.repost === true} />;
}
