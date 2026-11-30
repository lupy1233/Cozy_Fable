import { SUPPORT_EMAIL } from './support-email';

// Adresa din /.well-known/security.txt (coapta la build): casuta pentru vulnerabilitati
// (ex. securitate@domeniu). Goala = adresa de suport, ca pana acum; ambele goale = niciun security.txt.
export const SECURITY_EMAIL = process.env.NEXT_PUBLIC_SECURITY_EMAIL?.trim() || SUPPORT_EMAIL;
