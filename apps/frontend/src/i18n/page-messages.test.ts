import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import en from '@/messages/en.json';
import ro from '@/messages/ro.json';
import { PAGE_MESSAGES, type MessagePart } from './page-messages.generated';
import { pickMessages, type MessageTree } from './pick-messages';

const FRONTEND = path.resolve(__dirname, '../..');
const weight = (part: MessagePart, all: MessageTree) => gzipSync(JSON.stringify(pickMessages(all, PAGE_MESSAGES[part]))).length / 1024;

describe('textele trimise fiecarei parti a site-ului', () => {
  // o componenta noua cu alt grup de texte, ajunsa intr-o pagina, ar arata cheia in loc de text; aici pica inainte
  it('lista e la zi cu importurile paginilor', () => {
    const run = () => execFileSync(process.execPath, ['scripts/page-messages.mjs', '--check'], { cwd: FRONTEND, encoding: 'utf8', stdio: 'pipe' });
    expect(run()).toContain('la zi');
  }, 60_000);

  it('fiecare grup din lista exista in romana si in engleza', () => {
    const lost: string[] = [];
    for (const [part, groups] of Object.entries(PAGE_MESSAGES))
      for (const g of groups)
        for (const [lang, all] of [['ro', ro], ['en', en]] as const)
          if (Object.keys(pickMessages(all as MessageTree, [g])).length === 0) lost.push(`${part}: ${g} (${lang})`);
    expect(lost).toEqual([]);
  });

  it('prima pagina nu cara textele consolelor', () => {
    for (const all of [ro, en] as unknown as MessageTree[]) {
      expect(weight('base', all) + weight('home', all)).toBeLessThan(40);
    }
    const first = [...PAGE_MESSAGES.base, ...PAGE_MESSAGES.home] as readonly string[];
    for (const heavy of ['Admin', 'Quoting', 'Configurator', 'Legal']) expect(first).not.toContain(heavy);
  });
});
