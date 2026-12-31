'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { useMe } from '@/hooks/use-auth';
import { useAcceptLegal } from '@/hooks/use-legal';
import { ApiError, errorCodeOf } from '@/lib/api';
import { Link, usePathname } from '@/i18n/routing';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { FIRM_RULES_PATH, firmRulesChunk } from './firm-rules-link';
import { COOKIES_PATH, FIRM_TERMS_PATH } from './legal-sections';
import { useSignOut } from './sign-out';

// paginile juridice raman citibile cat timp dialogul cere acceptarea (inclusiv /terms/firms)
const LEGAL_PATHS = ['/terms', '/privacy', COOKIES_PATH, FIRM_RULES_PATH];
// 44 px pe telefonul clientului; in console raman cum erau (globals.css)
const TOUCH = 'min-h-[var(--touch-min)]';
// pe telefon: butoanele unul sub altul, pe toata latimea, iar textul lung al acceptarii (mai lung in engleza) trece pe doua
// randuri, in loc sa iasa din fereastra
const BUTTON = cn(TOUCH, 'max-sm:h-auto max-sm:w-full max-sm:whitespace-normal max-sm:py-2.5');

// E-admin-platform-2: dialog blocant de re-acceptare cand versiunea Termenilor/Politicii s-a schimbat
// (users.terms_version diferit de cea curenta). Doar UI: backendul expune needsLegalAcceptance si
// inregistreaza acceptarea. Paginile juridice raman citibile; iesirea = Deconectare.
// Hotfix 2026-10-04: backendul raspunde true doar cu system_settings legal_reaccept_existing_users='true'.
export function LegalAcceptanceGate() {
  const t = useTranslations('LegalAcceptance');
  const { data: user } = useMe();
  const pathname = usePathname();
  const accept = useAcceptLegal();
  const { signOut, pending: leaving, dialog } = useSignOut();

  const onLegalPage = LEGAL_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));
  if (!user?.needsLegalAcceptance || onLegalPage) return null;

  // firmele accepta Termenii pentru firme si Regulile pentru firme (documente separate din 2026-12-04)
  const isCompany = user.role === 'COMPANY_USER';
  const legalLink = (href: string) => {
    const LegalLink = (chunks: ReactNode) => (
      <Link href={href} target="_blank" className="text-walnut underline">
        {chunks}
      </Link>
    );
    return LegalLink;
  };

  const code = errorCodeOf(accept.error);
  const errorText = code ? (t.has(`apiErrors.${code}`) ? t(`apiErrors.${code}`) : t('apiErrors.INTERNAL_ERROR')) : null;

  return (
    <Dialog open>
      <DialogContent
        hideClose
        onEscapeKeyDown={(e) => e.preventDefault()}
        onPointerDownOutside={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>
            {t.rich(isCompany ? 'bodyCompany' : 'body', {
              terms: legalLink(isCompany ? FIRM_TERMS_PATH : '/terms'),
              rules: firmRulesChunk(undefined, true),
              privacy: legalLink('/privacy'),
            })}
          </DialogDescription>
        </DialogHeader>
        {errorText && <Alert tone="crimson">{errorText}</Alert>}
        <DialogFooter className="flex-wrap max-sm:flex-col">
          <Button
            variant="outline"
            className={BUTTON}
            disabled={leaving}
            // intreaba intai daca in browser e o cerere nepublicata (deconectarea o sterge)
            onClick={signOut}
          >
            {t('logout')}
          </Button>
          {/* pagina mai veche decat ultima lansare: versiunea trimisa nu mai e buna sau fisierul cu versiunile nu mai exista */}
          {accept.error && (code === 'LEGAL_VERSION_MISMATCH' || !(accept.error instanceof ApiError)) && (
            <Button variant="outline" className={BUTTON} onClick={() => window.location.reload()}>
              {t('reload')}
            </Button>
          )}
          <Button className={BUTTON} disabled={accept.isPending} onClick={() => accept.mutate()}>
            {accept.isPending ? t('accepting') : t('accept')}
          </Button>
        </DialogFooter>
        {dialog}
      </DialogContent>
    </Dialog>
  );
}
