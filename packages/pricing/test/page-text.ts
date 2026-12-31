/* Textul unei pagini tiparite, citit bucata cu bucata, ca in browser: blocurile de stil (si desenele, la cerere) se sar intregi, iar fiecare
   eticheta devine ce spune `mark` (nimic, daca nu spune) */
export function pageText(html: string, mark: (tag: string) => string = () => '', { drawings = true }: { drawings?: boolean } = {}): string {
  const out: string[] = [];
  for (const [piece] of html.matchAll(/<style\b[^>]*>[\s\S]*?<\/style>|<svg\b[^>]*>[\s\S]*?<\/svg>|<[^>]+>|[^<]+/gi)) {
    if (!piece.startsWith('<')) out.push(piece);
    else if (/^<svg\b/i.test(piece)) { if (drawings) out.push(pageText(piece.slice(piece.indexOf('>') + 1), mark)); }
    else if (!/^<style\b/i.test(piece)) out.push(mark(piece));
  }
  return out.join('');
}
