import type { ReactNode } from 'react';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages } from 'next-intl/server';
import { APP_TIME_ZONE } from '@/lib/app-time-zone';
import { PAGE_MESSAGES, type MessagePart } from './page-messages.generated';
import { pickMessages, type MessageTree } from './pick-messages';

/**
 * Textele pe care le primeste browserul intr-o parte a site-ului. Toate textele aplicatiei au peste 180 kB comprimate, iar
 * fara impartirea aceasta le-ar descarca si vizitatorul care deschide prima pagina.
 *
 * Invelisul cel mai apropiat inlocuieste textele celui de deasupra, deci fiecare parte isi are lista completa. Lista o scrie
 * scripts/page-messages.mjs din importurile paginilor, iar page-messages.test.ts pica daca a ramas in urma.
 * Componentele de server citesc textele direct si nu au nevoie de invelis.
 */
export async function PageMessages({ part, children }: { part: MessagePart | 'all'; children: ReactNode }) {
  const messages = (await getMessages()) as MessageTree;
  return (
    <NextIntlClientProvider
      messages={part === 'all' ? messages : pickMessages(messages, PAGE_MESSAGES[part])}
      timeZone={APP_TIME_ZONE}
    >
      {children}
    </NextIntlClientProvider>
  );
}
