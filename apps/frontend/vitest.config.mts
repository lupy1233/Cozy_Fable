import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@marketplace/shared': fileURLToPath(new URL('../../packages/shared/src', import.meta.url)),
      '@marketplace/pricing': fileURLToPath(new URL('../../packages/pricing/src', import.meta.url)),
    },
  },
  esbuild: { jsx: 'automatic' },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./src/test/setup.ts'],
    restoreMocks: true,
    // next-intl importa 'next/navigation' fara extensie: trece prin Vite, ca legaturile consolei sa se poata testa
    server: { deps: { inline: ['next-intl'] } },
  },
});
