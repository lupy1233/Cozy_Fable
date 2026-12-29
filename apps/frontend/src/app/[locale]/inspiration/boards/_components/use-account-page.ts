'use client';

import { useEffect } from 'react';
import { useMe } from '@/hooks/use-auth';
import { isUnauthorizedError } from '@/lib/api';
import { useLoginRedirect } from '@/lib/use-login-redirect';

// Colectiile cer cont. Doar un 401 duce la login: cand serverul nu raspunde, omul ramane pe pagina, cu „Reîncearcă”,
// nu e trimis sa se conecteze din nou cu mesajul „sesiunea a expirat”.
export function useAccountPage() {
  const me = useMe();
  const toLogin = useLoginRedirect();
  const lost = me.isError && isUnauthorizedError(me.error);
  useEffect(() => {
    if (lost) toLogin();
  }, [lost, toLogin]);
  return { failed: me.isError && !lost && !me.data, retry: () => void me.refetch() };
}
