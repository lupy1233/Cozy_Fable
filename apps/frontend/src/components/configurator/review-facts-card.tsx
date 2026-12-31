'use client';

import { useTranslations } from 'next-intl';
import { Pencil } from 'lucide-react';
import type { ReactNode } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useBudgetFormat } from '@/hooks/use-budget-format';
import type { DetailsValues, StartMode } from '@/stores/configurator-store';
import { isBudgetChosen } from './budget-choice';
import { useDisplayAddress } from './use-display-address';
import { useDirectCompany } from './wizard-frame';

// d5: modul unei cereri publicate, pentru randul "Cum ai pornit cererea" de pe pagina cererii.
// Aceeasi regula ca startModeFromRequest din configurator-wizard (contract b8, punctul 5), aici
// ca pagina cererii sa nu incarce tot formularul: hasOwnProject → "Am deja un proiect"; toate
// camerele cu needsDesignHelp → "Am nevoie de ajutor"; altfel "Stiu ce vreau". Camerele vechi
// (fara raspunsuri si fara bifa) nu conteaza, ca la editare.
export function requestStartMode(r: {
  hasOwnProject: boolean;
  rooms: { answers: Record<string, unknown> | null; needsDesignHelp: boolean }[];
}): StartMode {
  if (r.hasOwnProject) return 'OWN_PROJECT';
  const rooms = r.rooms.filter((room) => room.answers || room.needsDesignHelp);
  if (rooms.length > 0 && rooms.every((room) => room.needsDesignHelp === true)) return 'DESIGN_HELP';
  return 'STANDARD';
}

// Compozitie adaptata din Cozy-Mobilaunicat; contractul si publicarea raman ale marketplace-ului.
// Rand de fapt: eticheta in stanga, valoarea in dreapta ei (pe telefon, dedesubt).
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return <div className="flex flex-col gap-0.5 py-3 sm:flex-row sm:gap-6">
    <dt className="text-muted-foreground sm:w-48 sm:shrink-0">{label}</dt>
    <dd className="min-w-0 flex-1 whitespace-pre-wrap break-words font-medium">{children}</dd>
  </div>;
}

export function ReviewFactsCard({ details, complete, mode, helpRooms = [], onEdit }: {
  details: Partial<DetailsValues>;
  complete: boolean;
  // b8 / b10: un singur rand despre mod, in locul celor trei (am proiect / proiectare / ajutor)
  mode: StartMode | null;
  // numele camerelor bifate "am nevoie de ajutor" (in "Stiu ce vreau")
  helpRooms?: string[];
  onEdit: () => void;
}) {
  const t = useTranslations('Configurator');
  const tr = useTranslations('Requests');
  const direct = useDirectCompany();
  const budgetFormat = useBudgetFormat();
  // b12: adresa fara dubluri (oras = judet), tara doar cand nu e Romania
  const displayAddress = useDisplayAddress();
  const missing = t('review.facts.notProvided');
  // b11: suma aleasa in lei (acelasi format ca la firma) sau 'Buget nedeclarat'; fara trepte.
  // Neales inca = Necompletat (ciorna veche cu bugetul pus din oficiu cere alegerea din nou).
  const budgetText = isBudgetChosen(details) ? budgetFormat.amount({ budgetRange: details.budgetRange, budgetEstimateRon: details.budgetEstimateRon }) : missing;
  // "Cine vede cererea" (cele doua note de vizibilitate) sta in coloana de publicare a sumarului
  return <section aria-labelledby="review-facts-title" className="rounded-xl border border-border bg-surface p-5 shadow-sm sm:p-6">
    <div className="flex items-center justify-between gap-3">
      <h2 id="review-facts-title" className="heading-section">{tr('sectionGeneral')}</h2>
      <Button type="button" variant="outline" size="lg" onClick={onEdit} className="px-4">
        <Pencil aria-hidden />{t('review.edit')}
      </Button>
    </div>
    <div className="mt-2">
      {!complete && <Alert tone="amber" className="mb-1 mt-3">{t('review.detailsIncomplete')}</Alert>}
      <dl className="divide-y divide-border text-sm">
        <Fact label={tr('field.budgetRange')}>
          {budgetText}
        </Fact>
        <Fact label={t('review.facts.deadline')}>{details.deadlineBucket && tr.has(`deadline.${details.deadlineBucket}`) ? tr(`deadline.${details.deadlineBucket}`) : missing}</Fact>
        <Fact label={t('review.facts.location')}>{displayAddress(details) || missing}</Fact>
        <Fact label={t('review.facts.contact')}>
          {details.contactPreferences?.length ? details.contactPreferences.map((contact, i) => (
            <span key={`${contact.channel}-${i}`} className="block break-all">{tr(`contactChannel.${contact.channel}`)}: {contact.value || missing}</span>
          )) : missing}
        </Fact>
        {mode && (
          <Fact label={t('review.facts.mode')}>
            {t(`start.${mode}.title`)}
            {mode === 'STANDARD' && helpRooms.length > 0 && (
              <span className="mt-0.5 block text-ui font-normal text-muted-foreground">
                {t('review.facts.helpRooms', { rooms: helpRooms.join(', ') })}
              </span>
            )}
          </Fact>
        )}
        {details.description?.trim() && <Fact label={direct ? t('direct.texts.message', { company: direct }) : t('review.facts.description')}>{details.description.trim()}</Fact>}
      </dl>
    </div>
  </section>;
}
