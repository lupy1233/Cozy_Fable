'use client';

import { useTranslations } from 'next-intl';
import { Component, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { reportClientError } from '@/lib/monitoring';

/* Productie — ce ramane in picioare cand 3D-ul nu merge: mesajul din locul scenei si limita care tine eroarea aici, ca listele
   si fisierele din pagina sa ramana. Nu se incarca la cerere: tocmai fisierul acela poate sa nu ajunga (retea, versiune noua). */

export function ViewerMessage({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="grid h-full min-h-60 place-items-center p-6 text-center" role="status">
      <div className="max-w-md space-y-2">
        <p className="font-serif text-base">{title}</p>
        {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
        {action}
      </div>
    </div>
  );
}

export function ViewerFailed({ onRetry }: { onRetry: () => void }) {
  const t = useTranslations('Production3d');
  return (
    <div className="absolute inset-0 z-10 overflow-auto bg-surface-2" data-testid="production3d-failed">
      <ViewerMessage title={t('failed')} hint={t('failedHint')} action={<Button variant="outline" size="sm" className="mt-2 [@media(pointer:coarse)]:min-h-11" onClick={onRetry} data-testid="production3d-retry">{t('retry')}</Button>} />
    </div>
  );
}

interface BoundaryProps {
  /** alt corp = inca o incercare, fara apasare */
  resetKey: string;
  /** chemat inainte de o noua incercare */
  onRetry?: () => void;
  children: ReactNode;
}
export class ViewerBoundary extends Component<BoundaryProps, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  /* oprita aici, eroarea nu mai ajunge la ecranul de eroare al paginii, care o raporta */
  componentDidCatch(error: Error) { reportClientError(error, 'locale'); }
  componentDidUpdate(before: BoundaryProps) { if (this.state.failed && before.resetKey !== this.props.resetKey) this.retry(); }
  private retry = () => { this.props.onRetry?.(); this.setState({ failed: false }); };
  render() { return this.state.failed ? <ViewerFailed onRetry={this.retry} /> : this.props.children; }
}
