'use client';

import { ArrowRight, ChevronDown, Globe, KeyRound, LogOut } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { Link, useRouter } from '@/i18n/routing';
import { useLogout, useMe } from '@/hooks/use-auth';
import { hasUnpublishedLocalDraft } from '@/lib/session-cleanup';
import { useSwitchLocale } from '../_components/lang-switch';
import { AdminDialog, Badge, Btn, ConfirmDialog } from '../admin/_ui';

const LANGS = [
  { code: 'ro', name: 'Română' },
  { code: 'en', name: 'English' },
] as const;

const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');

// Limba consolei: butonul din antet si dialogul lui. Pe telefon butonul dispare, dialogul se
// deschide din cont, ca limba sa ramana la indemana.
export function LanguageDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useTranslations('Admin.shell');
  const locale = useLocale();
  const switchTo = useSwitchLocale();
  return (
    <AdminDialog open={open} onClose={onClose} title={t('language')} description={t('languageHint')}>
      <div className="adm-flex adm-wrap">
        {LANGS.map((l) => (
          <button
            key={l.code}
            type="button"
            lang={l.code}
            aria-pressed={l.code === locale}
            className={l.code === locale ? 'adm-tag adm-selected' : 'adm-tag'}
            onClick={() => {
              onClose();
              if (l.code !== locale) switchTo(l.code);
            }}
          >
            {l.name}
          </button>
        ))}
      </div>
    </AdminDialog>
  );
}

export function LanguageButton({ onOpen }: { onOpen: () => void }) {
  const t = useTranslations('Admin.shell');
  const locale = useLocale();
  return (
    <button type="button" className="adm-flex adm-lang" aria-label={`${t('language')}: ${locale.toUpperCase()}`} onClick={onOpen}>
      <Globe size={16} /> {locale.toUpperCase()} <ChevronDown size={14} />
    </button>
  );
}

// Contul din antet. `org` = firma contului (doar in consola firmei), `link` = pagina de configurare a zonei.
export function AccountButton({ onLanguage, org, link }: { onLanguage: () => void; org?: ReactNode; link: { href: string; label: string } }) {
  const t = useTranslations('Admin.shell');
  const tn = useTranslations('Nav');
  const ta = useTranslations('Auth');
  const tc = useTranslations('Common');
  const locale = useLocale();
  const router = useRouter();
  const user = useMe().data;
  const logout = useLogout();
  const [open, setOpen] = useState(false);
  const [confirmDraft, setConfirmDraft] = useState(false);
  if (!user) return null;

  const role = ta.has(`role.${user.role}`) ? ta(`role.${user.role}`) : user.role;
  const signOut = () => logout.mutate(undefined, { onSuccess: () => router.replace('/login') });
  return (
    <>
      <button type="button" className="adm-flex adm-account" aria-label={`${tn('accountMenu')}: ${user.name}`} onClick={() => setOpen(true)}>
        <span className="adm-avatar">{initials(user.name)}</span>
        <span>
          <b>{user.name}</b>
          <small>{org || role}</small>
        </span>
        <ChevronDown size={16} />
      </button>
      <AdminDialog open={open} onClose={() => setOpen(false)} title={user.name} busy={logout.isPending}>
        <div>
          <Badge tone="green">{role}</Badge>
        </div>
        <p>
          {org && (
            <>
              {org}
              <br />
            </>
          )}
          {user.email}
        </p>
        <Btn
          onClick={() => {
            setOpen(false);
            onLanguage();
          }}
        >
          <Globe size={18} />
          {t('language')} · {locale.toUpperCase()}
        </Btn>
        <Link href="/change-password" className="adm-btn" onClick={() => setOpen(false)}>
          <KeyRound size={18} />
          {tn('changePassword')}
        </Link>
        <div className="adm-between">
          <Link href={link.href} className="adm-link" onClick={() => setOpen(false)}>
            {link.label} <ArrowRight size={18} />
          </Link>
          {/* iesirea din cont sterge cererea nepublicata din browser: se confirma explicit */}
          <Btn variant="dangerLink" disabled={logout.isPending} onClick={() => (hasUnpublishedLocalDraft() ? setConfirmDraft(true) : signOut())}>
            <LogOut size={16} />
            {tn('logout')}
          </Btn>
        </div>
      </AdminDialog>
      <ConfirmDialog
        open={confirmDraft}
        onClose={() => setConfirmDraft(false)}
        title={tn('logout')}
        description={tc('logoutDiscardsLocalDraft')}
        confirmLabel={tn('logout')}
        onConfirm={signOut}
        busy={logout.isPending}
        danger
      />
    </>
  );
}
