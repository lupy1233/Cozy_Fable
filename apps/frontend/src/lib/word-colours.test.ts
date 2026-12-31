import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// docs/design-tokens.md: cuvintele nu se scriu in `amber` (3.6:1 pe alb, 3.0:1 pe fondul lui slab), ci in `brass-ink`.
// `text-amber` ramane pentru iconite: pe acelasi rand cu `aria-hidden` sau in tabelul lor (`icon:`).
const SRC = join(__dirname, '..');
const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return files(p);
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [p] : [];
  });

describe('culoarea cuvintelor', () => {
  it('galbenul deschis e doar al iconitelor, niciodata al cuvintelor', () => {
    const seen = files(SRC).flatMap((p) =>
      readFileSync(p, 'utf8')
        .split(/\r?\n/)
        .flatMap((line, i) => (/text-amber(?![\w-])/.test(line) ? [{ at: `${relative(SRC, p)}:${i + 1}`, icon: /aria-hidden|\bicon:/.test(line) }] : [])),
    );
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.filter((x) => !x.icon).map((x) => x.at)).toEqual([]);
  });
});
