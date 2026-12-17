import { describe, expect, it } from 'vitest';
import { aiResponseJsonSchema, aiSketchResponseSchema, quotingAiImportInputSchema, readMaterialNote } from './quoting-ai';
import { importSourceSchema } from './quoting-import';

describe('OR-5: mentiunile firmei (readMaterialNote)', () => {
  it.each([
    ['fronturi PAL sus, MDF jos', { frontUpper: 'PAL', frontLower: 'MDF' }],
    ['Fronturi PAL sus și MDF jos.', { frontUpper: 'PAL', frontLower: 'MDF' }],
    ['vreau fronturi de pal sus si mdf jos', { frontUpper: 'PAL', frontLower: 'MDF' }],
    ['MDF vopsit jos; PAL la suspendate', { frontLower: 'MDF_VOPSIT', frontUpper: 'PAL' }],
    ['corpurile de jos MDF infoliat, cele de sus PAL', { frontLower: 'MDF_INFOLIAT', frontUpper: 'PAL' }],
    ['coloanele MDF vopsit', { frontTall: 'MDF_VOPSIT' }],
    ['fronturi MDF', { frontLower: 'MDF', frontUpper: 'MDF', frontTall: 'MDF' }],
    ['carcasa PAL alb', { carcass: 'PAL' }],
    ['corp PAL, fronturi MDF vopsit', { carcass: 'PAL', frontLower: 'MDF_VOPSIT', frontUpper: 'MDF_VOPSIT', frontTall: 'MDF_VOPSIT' }],
    // revizia OR-5: alte separatoare, mai multe materiale intr-un fragment, „cu fronturi”, negatia
    ['fronturi PAL sus / MDF jos', { frontUpper: 'PAL', frontLower: 'MDF' }],
    ['fronturi PAL sus - MDF jos', { frontUpper: 'PAL', frontLower: 'MDF' }],
    ['fronturi pal sus mdf jos', { frontUpper: 'PAL', frontLower: 'MDF' }],
    ['fronturi sus PAL (jos MDF)', { frontUpper: 'PAL', frontLower: 'MDF' }],
    ['corpuri PAL alb cu fronturi MDF vopsit', { carcass: 'PAL', frontLower: 'MDF_VOPSIT', frontUpper: 'MDF_VOPSIT', frontTall: 'MDF_VOPSIT' }],
    ['corp alb cu fronturi MDF', { frontLower: 'MDF', frontUpper: 'MDF', frontTall: 'MDF' }],
    ['corp pal fronturi mdf', { carcass: 'PAL', frontLower: 'MDF', frontUpper: 'MDF', frontTall: 'MDF' }],
    ['fronturi fara MDF, doar PAL', {}],
    ['nu vreau MDF la sus', {}],
    ['fronturi sus PAL, nu MDF', { frontUpper: 'PAL' }],
    ['PAL si MDF jos', { frontLower: 'MDF' }],
    ['pal mdf jos', {}],
    ['clientul vrea manere negre', {}],
    ['', {}],
  ])('%s', (note, hints) => {
    expect(readMaterialNote(note)).toEqual(hints);
  });
});

describe('OR-5: textele modelului peste limita', () => {
  it('se taie (nu pica toata citirea): descrierea, eticheta peretelui, ipotezele in plus', () => {
    const r = aiSketchResponseSchema.parse({
      descriereGenerala: 'x'.repeat(2_100),
      camere: [{ tip: 'bucatarie', nume: 'n'.repeat(130), materialCorp: { categorie: '', materialId: '', decor: '', sursa: '' }, frontJos: { categorie: '', materialId: '', decor: '', sursa: '' }, frontSus: { categorie: '', materialId: '', decor: '', sursa: '' }, frontColoane: { categorie: '', materialId: '', decor: '', sursa: '' }, blat: { categorie: '', materialId: '', decor: '', sursa: '' }, pereti: [{ eticheta: 'perete stanga, langa fereastra, cu chiuveta si masina de vase!!', lungimeMm: 3000, legatDreapta: -1, corpuri: [] }] }],
      extra: [],
      ipoteze: Array.from({ length: 45 }, (_, i) => 'ipoteza ' + i),
      intrebariClient: [],
    });
    expect(r.descriereGenerala).toHaveLength(2_000);
    expect(r.camere[0].nume).toHaveLength(120);
    expect(r.camere[0].pereti[0].eticheta).toHaveLength(60);
    expect(r.ipoteze).toHaveLength(40);
  });
});

describe('OR-5: schema raspunsului', () => {
  const schema = aiResponseJsonSchema(['buc_baza', 'custom']) as Record<string, unknown>;
  it('subsetul structured outputs: fiecare obiect are additionalProperties false si toate campurile cerute; fara limite numerice', () => {
    const walk = (n: unknown) => {
      if (!n || typeof n !== 'object') return;
      const o = n as Record<string, unknown>;
      for (const bad of ['minimum', 'maximum', 'minLength', 'maxLength', 'minItems', 'maxItems', 'pattern', 'format']) expect(o).not.toHaveProperty(bad);
      if (o.type === 'object') {
        expect(o.additionalProperties).toBe(false);
        expect([...(o.required as string[])].sort()).toEqual(Object.keys(o.properties as object).sort());
      }
      Object.values(o).forEach(walk);
    };
    walk(schema);
  });

  it('zod respinge campuri in plus si valori in afara limitelor', () => {
    expect(aiSketchResponseSchema.safeParse({ descriereGenerala: '', camere: [], extra: [], ipoteze: [], intrebariClient: [], x: 1 }).success).toBe(false);
    expect(aiSketchResponseSchema.safeParse({ descriereGenerala: '', camere: [], extra: [{ nume: 'a', cantitate: -1, um: 'buc' }], ipoteze: [], intrebariClient: [] }).success).toBe(false);
    expect(aiSketchResponseSchema.safeParse({ descriereGenerala: '', camere: [], extra: [], ipoteze: [], intrebariClient: [] }).success).toBe(true);
  });

  it('sursa corpului accepta cheile ai: si room:, nimic altceva', () => {
    const base = { lot: 'l', parte: '0-0-0' };
    expect(importSourceSchema.safeParse({ ...base, cheie: 'ai:0a1b2c3d4e5f:0-1-2', semne: ['ai'] }).success).toBe(true);
    expect(importSourceSchema.safeParse({ ...base, cheie: 'room:abc' }).success).toBe(true);
    expect(importSourceSchema.safeParse({ ...base, cheie: 'ai:xyz:0-0-0' }).success).toBe(false);
  });

  it('confirmarea cere semnatura hex si chei ai:', () => {
    const ok = {
      readId: '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
      token: 'a'.repeat(64),
      issuedAt: 1,
      response: { descriereGenerala: '', camere: [], extra: [], ipoteze: [], intrebariClient: [] },
      hints: { frontUpper: 'PAL' },
      keys: ['ai:0a1b2c3d4e5f:0-0-0'],
      projectId: '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4e',
    };
    expect(quotingAiImportInputSchema.safeParse(ok).success).toBe(true);
    expect(quotingAiImportInputSchema.safeParse({ ...ok, keys: ['room:x'] }).success).toBe(false);
    expect(quotingAiImportInputSchema.safeParse({ ...ok, token: 'x' }).success).toBe(false);
  });
});
