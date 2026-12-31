'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';
import { useAuditLogs } from '@/hooks/use-admin';
import { Link } from '@/i18n/routing';
import { APP_TIME_ZONE } from '@/lib/sla-deadline';
import { Btn, DataTable, FormField, LoadFailed, Loading, PageHead, Pager, SelectInput } from '../_ui';

// Actiunile auditate (codurile din @Audit / AuditService), grupate pentru filtrul „Actiune”.
// Eticheta omeneasca vine din Admin.audit.actions.<COD>; un cod necunoscut se afiseaza ca atare.
const ACTION_GROUPS = [
  {
    group: 'billing',
    actions: [
      'PAYMENT_CONFIRMED',
      'PAYMENT_CANCELLED',
      'PAYMENT_MARKED_PAID',
      'CREDITS_PURCHASE_REQUESTED',
      'AI_MESSAGES_PURCHASE_REQUESTED',
      'SUBSCRIPTION_PURCHASE_REQUESTED',
      'CHECKOUT_REQUESTED',
      'E_INVOICE_STATUS_UPDATED',
      'SUBSCRIPTION_GRANTED',
      'SELLER_DETAILS_UPDATED',
    ],
  },
  {
    group: 'companies',
    actions: [
      'COMPANY_APPROVED',
      'COMPANY_REJECTED',
      'COMPANY_UNSUSPENDED',
      'COMPANY_PROFILE_UPDATED',
      'COMPANY_LOCATION_CREATED',
      'COMPANY_LOCATION_UPDATED',
      'COMPANY_LOCATION_DELETED',
    ],
  },
  {
    group: 'projects',
    actions: [
      'PROJECT_CASE_OPENED',
      'PROJECT_CASE_RESPONDED',
      'PROJECT_CASE_DISMISSED',
      'PROJECT_CLOSED',
      'DELIVERY_MARKED',
      'DELIVERY_CONFIRMED',
      'REVIEW_CREATED',
      'DISPUTE_RESOLVED',
      'REQUEST_REPOSTED',
    ],
  },
  {
    group: 'claims',
    actions: [
      'CLAIM_CREATED',
      'CLAIM_ASSIGNED',
      'CLARIFICATION_REQUESTED',
      'CLARIFICATION_ANSWERED',
      'CLAIM_WITHDRAWAL_REQUESTED',
      'WITHDRAWAL_REVIEWED',
    ],
  },
  {
    group: 'quotes',
    actions: [
      'QUOTE_CREATED',
      'QUOTE_REVISED',
      'QUOTE_EXTRA_VERSION_CREATED',
      'QUOTE_REOFFERED',
      'QUOTE_VALIDITY_EXTENDED',
      'QUOTE_EXTENSION_REQUESTED',
      'QUOTE_CHANGE_REQUESTED',
      'QUOTE_CHANGE_REJECTED',
      'QUOTE_NEGOTIATION_ENDED',
      'QUOTE_WITHDRAWN',
      'QUOTE_ACCEPTED',
      'CONSULTATION_INVITED',
      'CONSULTATION_RESPONDED',
    ],
  },
  {
    group: 'users',
    actions: ['USER_BLOCKED', 'USER_UNBLOCKED', 'LEGAL_ACCEPTED', 'LOGIN_COOLDOWN_STARTED'],
  },
  {
    group: 'settings',
    actions: [
      'SETTING_UPDATED',
      'PENALTY_RULE_UPDATED',
      'PLAN_CREATED',
      'PLAN_UPDATED',
      'CREDIT_PACKAGE_CREATED',
      'CREDIT_PACKAGE_UPDATED',
      'AI_MESSAGE_PACKAGE_UPDATED',
      'THRESHOLD_UPDATED',
      'SIZING_WEIGHTS_UPDATED',
      'CALENDAR_HOLIDAY_CREATED',
      'CALENDAR_HOLIDAY_UPDATED',
      'CALENDAR_HOLIDAY_DELETED',
      'MAIL_TEST_SENT',
      'SUPPLIER_CATALOG_ITEM_CREATED',
      'SUPPLIER_CATALOG_ITEM_UPDATED',
      'SUPPLIER_CATALOG_PRICE_CHECKED',
      'SUPPLIER_CATALOG_IMPORT_APPLIED',
      'SUPPLIER_CATALOG_RECIPE_UPDATED',
      'JOB_RETRIED',
    ],
  },
  {
    group: 'content',
    actions: [
      'INSPIRATION_PHOTO_CREATED',
      'INSPIRATION_PHOTO_UPDATED',
      'INSPIRATION_PHOTO_IMAGE_SET',
      'INSPIRATION_PHOTO_UPLOAD_COMPLETED',
      'INSPIRATION_PHOTO_DELETED',
    ],
  },
] as const;
const KNOWN_ACTIONS = new Set<string>(ACTION_GROUPS.flatMap((g): string[] => [...g.actions]));

// Rolurile din jurnal; SYSTEM = intrare fara rol (webhook, joburi automate).
const ROLE_FILTERS = ['ADMIN', 'COMPANY_USER', 'CLIENT', 'SYSTEM'] as const;
type RoleFilter = (typeof ROLE_FILTERS)[number];

// Unde duce „asupra cui”: detaliul exista doar pentru cereri si firme; restul merg la lista lor.
function entityHref(entityType: string | null, entityId: string | null): string | null {
  switch (entityType) {
    case 'request':
      return entityId ? `/admin/requests/${entityId}` : '/admin/requests';
    case 'company':
      return entityId ? `/admin/companies/${entityId}` : '/admin/companies';
    case 'mock_billing_order':
    case 'subscription':
      return '/admin/payments';
    case 'user':
      return '/admin/users';
    case 'review_dispute':
      return '/admin/disputes';
    case 'claim_withdrawal':
      return '/admin/withdrawals';
    case 'system_setting':
    case 'penalty_rule':
    case 'credit_package':
    case 'ai_message_package':
    case 'subscription_plan':
    case 'project_size_threshold':
    case 'mail':
      return '/admin/settings';
    case 'project_sizing_config':
      return '/admin/sizing';
    case 'business_calendar_holiday':
      return '/admin/calendar';
    case 'inspiration_photo':
      return '/admin/inspiration';
    case 'job':
      return '/admin/jobs';
    default:
      return null;
  }
}

export default function AdminAuditPage() {
  const t = useTranslations('Admin');
  const tu = useTranslations('AdminUsers');
  const format = useFormatter();
  const [page, setPage] = useState(1);
  const [action, setAction] = useState('');
  // API-ul filtreaza doar dupa actiune → rolul se filtreaza pe client, peste pagina incarcata
  const [role, setRole] = useState<RoleFilter | ''>('');
  const logs = useAuditLogs(page, action ? { action } : {});
  const pages = logs.data ? Math.max(1, Math.ceil(logs.data.total / logs.data.pageSize)) : 1;
  const items = logs.data?.items;
  const rows = useMemo(
    () => (items ?? []).filter((a) => !role || (a.role ?? 'SYSTEM') === role),
    [items, role],
  );
  // coduri pe care lista de mai sus nu le stie inca (actiuni noi) raman filtrabile
  const extraActions = useMemo(() => {
    const seen = new Set<string>();
    if (action && !KNOWN_ACTIONS.has(action)) seen.add(action);
    for (const a of items ?? []) if (!KNOWN_ACTIONS.has(a.action)) seen.add(a.action);
    return [...seen].sort();
  }, [items, action]);

  const hasActionLabel = (code: string) => t.has(`audit.actions.${code}`);
  const hasEntityLabel = (type: string) => t.has(`audit.entities.${type}`);
  const actionLabel = (code: string) => (hasActionLabel(code) ? t(`audit.actions.${code}`) : code);
  const entityLabel = (type: string) => (hasEntityLabel(type) ? t(`audit.entities.${type}`) : type);
  const roleLabel = (r: string | null) =>
    r === null || r === 'SYSTEM' ? t('audit.system') : tu.has(`role.${r}`) ? tu(`role.${r}`) : r;

  return (
    <>
      <PageHead title={t('nav.audit')} note={t('audit.subtitle')} />
      <div className="adm-stack">
        <div className="adm-filters">
          <FormField label={t('audit.action')}>
            <SelectInput
              value={action}
              onChange={(e) => {
                setAction(e.target.value);
                setPage(1);
              }}
            >
              <option value="">{t('audit.allActions')}</option>
              {ACTION_GROUPS.map((g) => (
                <optgroup key={g.group} label={t(`audit.groups.${g.group}`)}>
                  {g.actions.map((code) => (
                    <option key={code} value={code}>
                      {actionLabel(code)}
                    </option>
                  ))}
                </optgroup>
              ))}
              {extraActions.length > 0 && (
                <optgroup label={t('audit.groups.other')}>
                  {extraActions.map((code) => (
                    <option key={code} value={code}>
                      {actionLabel(code)}
                    </option>
                  ))}
                </optgroup>
              )}
            </SelectInput>
          </FormField>
          <FormField label={t('audit.role')}>
            <SelectInput value={role} onChange={(e) => setRole(e.target.value as RoleFilter | '')}>
              <option value="">{t('audit.allRoles')}</option>
              {ROLE_FILTERS.map((r) => (
                <option key={r} value={r}>
                  {roleLabel(r)}
                </option>
              ))}
            </SelectInput>
          </FormField>
          {logs.data && <small>{t('audit.total', { n: logs.data.total })}</small>}
        </div>
        {logs.isPending && <Loading rows={8} />}
        {logs.isError && <LoadFailed onRetry={() => void logs.refetch()} />}
        {items && (
          <div>
            <DataTable
              label={t('nav.audit')}
              columns={[{ label: t('audit.date') }, { label: t('audit.who') }, { label: t('audit.what') }, { label: t('audit.target') }]}
              rows={rows.map((a) => {
                const href = entityHref(a.entityType, a.entityId);
                return {
                  id: a.id,
                  cells: [
                    format.dateTime(new Date(a.createdAt), { dateStyle: 'medium', timeStyle: 'short', timeZone: APP_TIME_ZONE }),
                    <>
                      {roleLabel(a.role)}
                      {/* jurnalul nu are numele contului: ramane identificatorul scurt, cu cel intreg in tooltip */}
                      {a.userId ? <ShortId id={a.userId} /> : <small>{t('audit.automatic')}</small>}
                    </>,
                    // codul actiunii sta in tooltip cand exista eticheta; fara eticheta ramane codul
                    <span key="what" title={a.action} data-code={a.action} className={hasActionLabel(a.action) ? undefined : 'adm-mono'}>
                      {actionLabel(a.action)}
                    </span>,
                    a.entityType ? (
                      <>
                        {/* tipul entitatii in cuvinte, cu link spre lista ei unde exista; codul sta in tooltip */}
                        {href ? (
                          <Link href={href} className="adm-link" title={a.entityType}>
                            {entityLabel(a.entityType)}
                          </Link>
                        ) : (
                          <span title={a.entityType}>{entityLabel(a.entityType)}</span>
                        )}
                        {a.entityId && <ShortId id={a.entityId} />}
                      </>
                    ) : (
                      '—'
                    ),
                  ],
                };
              })}
              empty={
                <>
                  <p>{items.length > 0 ? t('audit.emptyRole') : action ? t('audit.emptyFiltered') : t('audit.empty')}</p>
                  {items.length > 0 && <Btn onClick={() => setRole('')}>{t('audit.allRoles')}</Btn>}
                </>
              }
            />
            <Pager
              page={page}
              pages={pages}
              onPage={setPage}
              info={role !== '' && items.length > 0 ? t('audit.rolePageNote', { shown: rows.length, loaded: items.length }) : null}
            />
          </div>
        )}
      </div>
    </>
  );
}

function ShortId({ id }: { id: string }) {
  return (
    <small className="adm-mono" title={id} data-code={id}>
      #{id.slice(0, 8)}
    </small>
  );
}
