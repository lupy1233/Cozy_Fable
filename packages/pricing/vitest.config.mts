import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    // testele de paritate si de layout trec prin toate cele 1032 de corpuri (cateva secunde fiecare);
    // pe un procesor ocupat depasesc limita implicita de 5 s fara sa fie gresite
    testTimeout: 60_000,
  },
});
