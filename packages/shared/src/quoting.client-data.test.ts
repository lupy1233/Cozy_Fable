import { describe, expect, it } from 'vitest';
import { quotingProjectCreateSchema, quotingProjectUpdateSchema } from './quoting.schemas';

// Sprintul 18b (D-OR-37): proiectul de ofertare nu primeste date despre clientii din afara platformei
describe('quoting project schemas — D-OR-37', () => {
  const fields = {
    clientName: 'Client de proba',
    clientEmail: 'client@example.test',
    clientPhone: '0700000000',
    clientAddressText: 'Strada Inventata 1',
  };

  it('crearea refuza orice camp client* (schema stricta)', () => {
    expect(quotingProjectCreateSchema.safeParse({ title: 'Bucatarie' }).success).toBe(true);
    for (const [k, v] of Object.entries(fields)) {
      expect(quotingProjectCreateSchema.safeParse({ title: 'Bucatarie', [k]: v }).success, k).toBe(false);
      expect(quotingProjectCreateSchema.safeParse({ title: 'Bucatarie', [k]: null }).success, `${k}: null`).toBe(false);
    }
  });

  it('editarea refuza orice camp client* (schema stricta)', () => {
    expect(quotingProjectUpdateSchema.safeParse({ title: 'Bucatarie' }).success).toBe(true);
    for (const [k, v] of Object.entries(fields)) {
      expect(quotingProjectUpdateSchema.safeParse({ [k]: v }).success, k).toBe(false);
    }
  });

  it('schemele nu mai declara campurile clientului', () => {
    for (const k of Object.keys(fields)) {
      expect(Object.keys(quotingProjectCreateSchema.shape)).not.toContain(k);
      expect(Object.keys(quotingProjectUpdateSchema.shape)).not.toContain(k);
    }
  });
});
