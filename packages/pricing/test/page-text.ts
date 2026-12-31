/* Textul unei pagini tiparite, citit bucata cu bucata, ca in browser: blocurile de stil (si desenele, la cerere) se sar intregi, iar fiecare
   eticheta devine ce spune `mark` (nimic, daca nu spune). Fara expresii regulate peste toata pagina: ar cauta mult la un text ciudat */
export function pageText(html: string, mark: (tag: string) => string = () => '', { drawings = true }: { drawings?: boolean } = {}): string {
  const out: string[] = [], lower = html.replace(/[A-Z]/g, (c) => c.toLowerCase());
  for (let at = 0; at < html.length; ) {
    const open = html.indexOf('<', at), close = open < 0 ? -1 : html.indexOf('>', open);
    out.push(html.slice(at, close < 0 ? html.length : open));
    if (close < 0) break;
    const block = ['style', 'svg'].find((name) => lower.startsWith(name, open + 1)) ?? '';
    const end = block === 'style' || (block && !drawings) ? lower.indexOf(`</${block}>`, close) : -1;
    if (!block) out.push(mark(html.slice(open, close + 1)));
    at = end < 0 ? close + 1 : end + block.length + 3;
  }
  return out.join('');
}
