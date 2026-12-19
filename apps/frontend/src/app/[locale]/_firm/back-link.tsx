import { ArrowLeft } from 'lucide-react';
import { BtnLink } from '../admin/_ui';

// Drumul inapoi la lista, deasupra titlului unei fise (cerere, preluare).
export function BackLink({ href, children }: { href: string; children: string }) {
  return (
    <div>
      <BtnLink variant="link" href={href}>
        <ArrowLeft size={16} /> {children}
      </BtnLink>
    </div>
  );
}
