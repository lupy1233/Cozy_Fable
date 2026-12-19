'use client';

import { useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import {
  MARKETPLACE_DISTANCE_BANDS,
  PROJECT_SIZES,
  type MarketplaceDistanceBand,
  type MarketplaceItemDto,
  type ProjectSize,
} from '@marketplace/shared';
import { ArrowRight } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { RoleOnlyScreen, useRequireAuth } from '@/lib/require-auth';
import { useMarketplace, useWallet } from '@/hooks/use-marketplace';
import { useBudgetFormat } from '@/hooks/use-budget-format';
import { useDisplayAddress } from '@/components/configurator/use-display-address';
import { ContactSafeText } from '@/components/ui/contact-safe-text';
import { useRelativeTime } from '@/lib/relative-time';
import { distanceLabel } from '@/lib/marketplace-distance';
import { cn } from '@/lib/utils';
import { FirmLoading } from '../_firm/firm-loading';
import { Badge, Btn, BtnLink, Card, Empty, FormField, Loading, PageHead, SelectInput, Tags } from '../admin/_ui';
import { AccessBlocked, isSubscriptionInactive } from './_components/access-blocked';
import { SubscriptionStatusNotice, useSubscriptionLapsed } from './_components/subscription-status-notice';
import { EstimateVolumeTag } from './_components/estimate-volume-tag';
import { RequestTag } from './_components/request-tag';
import { SlotBars } from './_components/slot-bars';
import { WorksheetButton } from './_components/worksheet-button';
import { MinBudgetFilter } from './min-budget-filter';

// Design 2026-11 (canvas): fiecare stare a cardului are pasul ei, langa cost (Fitts,
// Von Restorff); cererile pline sunt estompate ca sa nu para preluabile (Signifiers);
// soldul sta in antet (creditele), nu se mai repeta in pagina. Filtrele si
// sortarea sunt doar pe UI (state local), peste lista deja incarcata — afara de bugetul minim
// (b11-3), filtrat pe server.
type Filter = 'all' | 'open' | 'mine';
type Sort = 'newest' | 'cheapest';
type SizeFilter = 'ANY' | ProjectSize;
type DistanceFilter = 'ANY' | MarketplaceDistanceBand;
const FILTERS: Filter[] = ['all', 'open', 'mine'];
const SORTS: Sort[] = ['newest', 'cheapest'];

// Starile pe care datele le pot distinge (nicio asteptare pe plan din 2026-12-11, D-E15-4).
type CardState = 'mine' | 'full' | 'short' | 'open';

const isFull = (r: MarketplaceItemDto) => r.activeClaims >= r.maxClaims;
const isOpen = (r: MarketplaceItemDto) => !isFull(r) && !r.alreadyClaimedByMyCompany;

function cardState(r: MarketplaceItemDto, available: number | null): CardState {
  if (r.alreadyClaimedByMyCompany) return 'mine';
  if (isFull(r)) return 'full';
  if (available != null && r.creditCost != null && r.creditCost > available) return 'short';
  return 'open';
}

export default function MarketplacePage() {
  const t = useTranslations('Marketplace');
  const tr = useTranslations('Requests');
  // f4: fara sesiune → login cu intoarcere; alt rol → ecranul „Pagina e doar pentru firme”
  const auth = useRequireAuth('COMPANY_USER');
  const me = auth.me;
  // b11-3: glisorul de buget minim (0 = oricare) se trimite serverului
  const [minBudget, setMinBudget] = useState(0);
  // m7: "Reseteaza filtrele" monteaza din nou glisorul → mutarea in asteptare se anuleaza
  const [filterResets, setFilterResets] = useState(0);
  const list = useMarketplace(minBudget);
  const wallet = useWallet();
  const lapsed = useSubscriptionLapsed(me.data?.role === 'COMPANY_USER');
  const [filter, setFilter] = useState<Filter>('all');
  const [size, setSize] = useState<SizeFilter>('ANY');
  const [distance, setDistance] = useState<DistanceFilter>('ANY');
  const [sort, setSort] = useState<Sort>('newest');

  // marimea si distanta ingusteaza lista; numerele de pe pastile se calculeaza peste ea,
  // ca sa spuna exact cate carduri apar la click
  const scoped = useMemo(
    () =>
      (list.data ?? []).filter(
        (r) => (size === 'ANY' || r.size === size) && (distance === 'ANY' || r.distanceBand === distance),
      ),
    [list.data, size, distance],
  );
  const counts: Record<Filter, number> = useMemo(
    () => ({
      all: scoped.length,
      open: scoped.filter(isOpen).length,
      mine: scoped.filter((r) => r.alreadyClaimedByMyCompany).length,
    }),
    [scoped],
  );
  const items = useMemo(() => {
    const rows = scoped.filter((r) =>
      filter === 'open' ? isOpen(r) : filter === 'mine' ? r.alreadyClaimedByMyCompany : true,
    );
    return [...rows].sort((a, b) =>
      sort === 'cheapest'
        ? (a.creditCost ?? Number.MAX_SAFE_INTEGER) - (b.creditCost ?? Number.MAX_SAFE_INTEGER)
        : b.publishedAt.localeCompare(a.publishedAt),
    );
  }, [scoped, filter, sort]);
  const available = wallet.data?.available ?? null;

  const resetFilters = () => {
    setFilter('all');
    setSize('ANY');
    setDistance('ANY');
    setMinBudget(0);
    setFilterResets((n) => n + 1);
  };
  // cu bugetul minim pus, o lista goala de la server inseamna 'niciun rezultat pentru filtre'
  const filtering = minBudget > 0;

  // me in eroare → garda duce la login; pana atunci scheletul (ca pe Panou), fara sa montam
  // componentele care cer cont (D1: ele reporneau cererile la fiecare randare)
  if (auth.status === 'loading') return <FirmLoading />;
  if (auth.status === 'wrongRole') return <RoleOnlyScreen role="COMPANY_USER" />;

  return (
    <>
      <PageHead title={t('title')} note={t('subtitle')} />
      <div className="adm-stack">
        <SubscriptionStatusNotice />

        {list.isSuccess && (list.data.length > 0 || filtering) && (
          <Card as="div" className="adm-padded adm-stack">
            <Tags
              label={t('filterLabel')}
              value={filter}
              onChange={setFilter}
              options={FILTERS.map((f) => ({ value: f, label: t(`filter.${f}`), count: counts[f] }))}
            />
            <div className="adm-filters adm-fourfilters">
              <MinBudgetFilter key={filterResets} value={minBudget} onChange={setMinBudget} />
              <FormField label={t('size')}>
                <SelectInput id="mk-size" value={size} onChange={(e) => setSize(e.target.value as SizeFilter)}>
                  <option value="ANY">{t('filterAny')}</option>
                  {PROJECT_SIZES.map((s) => (
                    <option key={s} value={s}>
                      {tr(`sizeValue.${s}`)}
                    </option>
                  ))}
                </SelectInput>
              </FormField>
              <FormField label={t('distanceFilter')}>
                <SelectInput id="mk-dist" value={distance} onChange={(e) => setDistance(e.target.value as DistanceFilter)}>
                  <option value="ANY">{t('filterAny')}</option>
                  {MARKETPLACE_DISTANCE_BANDS.map((b) => (
                    <option key={b} value={b}>
                      {t(`distanceBand.${b}`)}
                    </option>
                  ))}
                </SelectInput>
              </FormField>
              <FormField label={t('sortLabel')}>
                <SelectInput id="mk-sort" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                  {SORTS.map((so) => (
                    <option key={so} value={so}>
                      {t(`sort.${so}`)}
                    </option>
                  ))}
                </SelectInput>
              </FormField>
            </div>
          </Card>
        )}

        {list.isPending && (
          <div className="adm-requests">
            <Loading rows={5} />
            <Loading rows={5} />
          </div>
        )}
        {/* 403/404 (firma neaprobata / suspendata / fara abonament) → ecran de blocaj cu CTA.
            h2: fara abonament, mesajul comun de sus tine locul ecranului de blocaj (nu dublam). */}
        {list.isError && !(lapsed && isSubscriptionInactive(list.error)) && (
          <AccessBlocked error={list.error} onRetry={() => void list.refetch()} />
        )}
        {list.isSuccess && list.data.length === 0 && !filtering && <Empty title={t('empty')} />}
        {list.isSuccess && (list.data.length > 0 || filtering) && items.length === 0 && (
          <Empty title={t('emptyFiltered')}>
            <Btn onClick={resetFilters}>{t('resetFilters')}</Btn>
          </Empty>
        )}

        {items.length > 0 && (
          <div className="adm-requests">
            {items.map((r) => (
              <RequestCard key={r.id} r={r} state={cardState(r, available)} available={available} />
            ))}
          </div>
        )}
      </div>
    </>
  );
}

// Cardul unei cereri: titlul, descrierea, etichetele si, mereu la baza, locurile + costul + pasul
// urmator — toate cardurile de pe un rand au aceeasi inaltime si butonul la acelasi nivel.
function RequestCard({ r, state, available }: { r: MarketplaceItemDto; state: CardState; available: number | null }) {
  const t = useTranslations('Marketplace');
  const tr = useTranslations('Requests');
  const budgetFormat = useBudgetFormat();
  // b12: oras + judet fara dubluri ("Bucuresti, Bucuresti")
  const displayAddress = useDisplayAddress();
  const relTime = useRelativeTime();
  return (
    <Card as="article" className={cn('adm-request', state === 'full' && 'adm-request-full')}>
      <div className="adm-requestbody">
        <div className="adm-between">
          <h2>
            <Link href={`/marketplace/${r.id}`}>
              <ContactSafeText text={r.title} />
            </Link>
          </h2>
          <small>{relTime(r.publishedAt)}</small>
        </div>
        <p className="adm-clamp">
          <ContactSafeText text={r.description} />
        </p>
        <div className="adm-flex adm-wrap adm-facts">
          {/* PL-3: trimisa prin formularul firmei — doar ea o vede, fara credite */}
          {r.direct && <RequestTag tone="sage" title={t('directHint')}>{t('directFree')}</RequestTag>}
          <RequestTag>{displayAddress({ city: r.city, county: r.county })}</RequestTag>
          <RequestTag title={t('distanceHint')}>{distanceLabel(r, t)}</RequestTag>
          {r.size && <RequestTag>{tr(`sizeValue.${r.size}`)}</RequestTag>}
          <EstimateVolumeTag volume={r.volume} />
          {/* b11 / M2: doar suma aleasa de client, in lei; altfel "Buget nedeclarat" */}
          <RequestTag tone="walnut" title={budgetFormat.firmLabel(r)}>{budgetFormat.firmAmount(r)}</RequestTag>
          {r.includesPaidDesign && <RequestTag tone="sage">{t('includesPaidDesign')}</RequestTag>}
          {r.hasOwnProject && <RequestTag tone="info">{t('hasOwnProject')}</RequestTag>}
        </div>
      </div>
      <div className="adm-requestfoot">
        <div>
          <SlotBars filled={r.activeClaims} total={r.maxClaims} />
          <small>{t(state === 'mine' ? 'slotsMine' : 'slots', { active: r.activeClaims, max: r.maxClaims })}</small>
        </div>
        <div className="adm-actions adm-end">
          {r.creditCost != null && (
            <b className={state === 'short' ? 'adm-error' : undefined}>
              {state === 'short' && available != null
                ? t('creditsShort', { cost: r.creditCost, missing: r.creditCost - available })
                : t('availableCredits', { n: r.creditCost })}
            </b>
          )}
          {state === 'open' && (
            <BtnLink variant="primary" href={`/marketplace/${r.id}`}>
              {t('viewAndClaim')} <ArrowRight size={16} />
            </BtnLink>
          )}
          {state === 'mine' && <WorksheetButton requestId={r.id} />}
          {state === 'short' && <BtnLink href="/marketplace/wallet">{t('buyCredits')}</BtnLink>}
          {state === 'full' && <Badge>{t('full')}</Badge>}
        </div>
      </div>
    </Card>
  );
}
