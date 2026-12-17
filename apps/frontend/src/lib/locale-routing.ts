// Ce rute trec prin next-intl in middleware (redirect spre /ro/... sau randare cu limba).
// Restul (ex. /xyz) merg mai departe neschimbate, spre 404-ul radacina.
const LOCALE_PATH = /^\/(ro|en)(\/|$)/;
// PL-3: linkul public al formularului cu brand e `cozyhome.ro/f/<slug>` (fara limba);
// next-intl il trimite pe limba implicita (/ro/f/<slug>)
const BRANDED_FORM_PATH = /^\/f\/[^/]+\/?$/;

export function routesThroughIntl(pathname: string): boolean {
  return pathname === '/' || LOCALE_PATH.test(pathname) || BRANDED_FORM_PATH.test(pathname);
}
