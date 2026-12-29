import { FileCheck2, ListOrdered, ScrollText } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Card } from '@/components/ui/card';

export const TRUST_ID = 'verificare';

// Ce inseamna „verificată” si ce nu: aceleasi fapte ca in Termeni si pe prima pagina, fara nimic in plus.
const NOTES = [
  { key: 'checked', Icon: FileCheck2 },
  { key: 'limit', Icon: ScrollText },
  { key: 'sorted', Icon: ListOrdered },
] as const;

export function TrustNotes() {
  const t = useTranslations('Partners.trust');
  return (
    <section id={TRUST_ID} aria-labelledby={`${TRUST_ID}-title`} className="scroll-mt-20">
      <h2 id={`${TRUST_ID}-title`} className="section-title">
        {t('title')}
      </h2>
      <Card className="mt-4 p-0 sm:mt-5 sm:p-0">
        <ul className="grid divide-y divide-border lg:grid-cols-3 lg:divide-x lg:divide-y-0">
          {NOTES.map(({ key, Icon }) => (
            <li key={key} className="flex gap-4 p-5 sm:p-6">
              <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-full bg-walnut-soft text-walnut">
                <Icon className="size-5" />
              </span>
              <div className="min-w-0">
                <h3 className="heading-card">{t(`${key}.title`)}</h3>
                <p className="mt-1 text-pretty text-sm text-ink-2">{t(`${key}.body`)}</p>
              </div>
            </li>
          ))}
        </ul>
      </Card>
    </section>
  );
}
