// OR-4 — montajul din ajustarile proiectului (D-OR-15), ca functii pure: citirea configuratiei (si a celei vechi,
// procentuale) si scrierea metodei alese. Angajatul alege procentual / pe corp / pe metru liniar; montajul pe ore
// (oameni × ore × tarif) il stabileste doar cine vede costurile. Serverul pastreaza oricum montajul pe ore stocat
// pentru angajat (pinForNonViewer); interfata doar nu i-l ofera.
export type InstallMethod = 'NONE' | 'PERCENT' | 'PER_CABINET' | 'PER_ML' | 'HOURS';
export type AnyRec = Record<string, unknown>;

export function installOf(ajustari: AnyRec | undefined): { method: InstallMethod; percent?: number; perCabinet?: number; perMl?: number; people?: number; hours?: number } {
  const aj = ajustari ?? {};
  const m = aj.montaj && typeof aj.montaj === 'object' ? (aj.montaj as AnyRec) : null;
  if (m && typeof m.method === 'string' && m.method) {
    const known = ['PERCENT', 'PER_CABINET', 'PER_ML'].includes(m.method) ? (m.method as InstallMethod) : 'HOURS';
    return { method: known, percent: num(m.percent), perCabinet: num(m.perCabinet), perMl: num(m.perMl), people: num(m.people), hours: num(m.hours) };
  }
  if (aj.montajActiv) return { method: 'PERCENT', percent: num(aj.montajProcent) };
  return { method: 'NONE' };
}

export const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

// noua configuratie a montajului; montajActiv se stinge (motorul refuza doua metode active deodata, INSTALL_METHOD_CONFLICT)
export function withInstall(ajustari: AnyRec | undefined, next: { method: InstallMethod; value?: number; people?: number; hours?: number }): AnyRec {
  const aj: AnyRec = { ...(ajustari ?? {}) };
  delete aj.montajActiv;
  if (next.method === 'NONE') {
    delete aj.montaj;
    aj.montajActiv = false;
    return aj;
  }
  const v = next.value ?? 0;
  if (next.method === 'PERCENT') aj.montaj = { method: 'PERCENT', percent: v };
  else if (next.method === 'PER_CABINET') aj.montaj = { method: 'PER_CABINET', perCabinet: v };
  else if (next.method === 'PER_ML') aj.montaj = { method: 'PER_ML', perMl: v };
  else aj.montaj = { method: 'HOURS', people: next.people ?? 1, hours: next.hours ?? 0 };
  aj.montajActiv = false;
  return aj;
}
