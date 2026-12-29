import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RENDERS } from './renders.generated';

const DIR = path.resolve(process.cwd(), 'public/renders');
type Info = { hash: string; widths: readonly number[]; width: number; height: number };

// lista si fisierele se scriu impreuna de tools/render/publish-images.mjs; o imagine lipsa ar fi un gol pe pagina
describe('imaginile redate din motor', () => {
  it('fiecare imagine din lista are toate fisierele, iar in folder nu sta nimic in plus', () => {
    const expected = Object.entries(RENDERS as Record<string, Info>).flatMap(([name, { hash, widths }]) =>
      widths.flatMap((w) => [`${name}.${hash}.${w}.avif`, `${name}.${hash}.${w}.webp`]),
    );
    const found = fs.existsSync(DIR) ? fs.readdirSync(DIR) : [];
    expect(found.sort()).toEqual(expected.sort());
  });

  it('nicio imagine nu e mai grea decat are voie un telefon', () => {
    for (const [name, { hash, widths }] of Object.entries(RENDERS as Record<string, Info>)) {
      for (const w of widths) {
        const kB = fs.statSync(path.join(DIR, `${name}.${hash}.${w}.avif`)).size / 1024;
        expect(kB, `${name} la ${w} px`).toBeLessThan(w <= 800 ? 130 : 420);
      }
    }
  });
});
