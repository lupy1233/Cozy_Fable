'use client';

import { useTranslations } from 'next-intl';
import { useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useLogout } from '@/hooks/use-auth';
import { useRouter } from '@/i18n/routing';
import { hasUnpublishedLocalDraft } from '@/lib/session-cleanup';

// Deconectarea, la fel din orice loc (meniul contului, meniul de pe telefon, poarta termenilor). Ea sterge cererea
// nepublicata din browser, deci intreaba intai, intr-o fereastra a aplicatiei (nu confirm() al browserului).
// `dialog` se randeaza IN AFARA meniului din care se apasa: meniul se inchide, intrebarea ramane.
// `target` = unde ajunge omul dupa iesire (formularul de cerere il aduce inapoi la el dupa autentificare).
export function useSignOut(target = '/login'): { signOut: () => void; pending: boolean; dialog: ReactNode } {
  const t = useTranslations('Nav');
  const router = useRouter();
  const logout = useLogout();
  const pending = logout.isPending;
  const [asking, setAsking] = useState(false);
  // de unde s-a apasat: acolo revine focusul daca omul se razgandeste (fereastra nu are un buton al ei)
  const from = useRef<HTMLElement | null>(null);

  // Abia dupa ce meniul s-a inchis si a dat focusul inapoi butonului lui: meniul si fereastra blocheaza fiecare pagina de
  // sub ele, iar deschise in aceeasi clipa pagina ramanea blocata (body cu pointer-events: none) si dupa ce se inchideau
  const ask = () =>
    setTimeout(() => {
      from.current = document.activeElement as HTMLElement | null;
      setAsking(true);
    }, 40);
  const stay = () => {
    setAsking(false);
    setTimeout(() => from.current?.isConnected && from.current.focus(), 0);
  };
  const leave = () => logout.mutate(undefined, { onSuccess: () => router.replace(target), onError: stay });

  return {
    signOut: () => void (hasUnpublishedLocalDraft() ? ask() : leave()),
    pending,
    dialog: (
      <Dialog open={asking} onOpenChange={(open) => !open && !pending && stay()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('logoutAsk.title')}</DialogTitle>
            <DialogDescription className="text-ink-2">{t('logoutAsk.body')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" size="lg" disabled={pending} onClick={stay}>
              {t('logoutAsk.cancel')}
            </Button>
            <Button variant="destructive" size="lg" disabled={pending} onClick={leave}>
              {pending ? t('logoutAsk.pending') : t('logout')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    ),
  };
}
