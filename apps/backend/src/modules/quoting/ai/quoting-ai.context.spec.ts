import type { ClaimQuoteContextDto } from '@marketplace/shared';
import { fileIdsInAnswers, requestContextForAi, skipAnswerKey, withAiNote } from './quoting-ai.service';

// OR-5 (D-OR-13) — ce pleaca la Claude din cererea preluata: raspunsurile camerelor alese, fara chei de contact / adresa /
// fisiere (pe cuvinte intregi ale cheii, nu pe subsiruri), textele mascate, fara id-uri de fisiere. Date inventate.
const PHOTO = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';

describe('OR-5: contextul cererii pentru AI', () => {
  it('cheile de contact / adresa / fisiere cad pe cuvinte intregi; cele utile raman (ventilation, profile, installationType)', () => {
    for (const k of ['phone', 'clientPhone', 'telefon', 'email', 'contactEmail', 'addressText', 'adresa', 'clientName', 'nume', 'street_name', 'lat', 'lng', 'photos', 'roomPhotos', 'attachments', 'files', 'config3d', 'kitchen3d']) {
      expect([k, skipAnswerKey(k)]).toEqual([k, true]);
    }
    for (const k of ['ventilation', 'profile', 'installationType', 'plateSize', 'frontMaterialBase', 'wallCabinets', 'sinkMaterial', 'ceilingHeight', 'layout', 'filet']) {
      expect([k, skipAnswerKey(k)]).toEqual([k, false]);
    }
  });

  it('textul trimis: camerele alese, telefonul / e-mailul mascate, fara id-uri de fisiere', () => {
    const claim = {
      detail: {
        description: 'Bucatarie. Sunati la 0722 123 456 sau scrieti la proba@example.test',
        rooms: [
          {
            id: 'r1', roomType: 'KITCHEN', lengthM: 3, widthM: 2, heightM: 2.6,
            answers: { ventilation: 'HOOD_OUTSIDE', notes: 'dupa ora 18 la 0722123456', photos: [PHOTO], clientName: 'Nume Inventat' },
            items: [{ name: 'Corpuri de baza', material: 'MDF', systems: null, description: 'proba@example.test', quantity: 1 }],
          },
          { id: 'r2', roomType: 'LIVING', lengthM: 4, widthM: 4, heightM: 2.6, answers: { secret: 'camera nealeasa' }, items: [] },
        ],
      },
    } as unknown as ClaimQuoteContextDto;
    const text = requestContextForAi(claim, ['r1']);
    expect(text).toContain('HOOD_OUTSIDE');
    expect(text).toContain('Corpuri de baza');
    for (const leak of ['0722', '123 456', 'proba@example.test', 'Nume Inventat', PHOTO, 'camera nealeasa']) expect([leak, text.includes(leak)]).toEqual([leak, false]);
  });

  it('pozele camerei: id-urile de fisiere din raspunsurile ei (si din obiecte imbricate)', () => {
    expect([...fileIdsInAnswers({ photos: [PHOTO], x: { y: [PHOTO] }, n: 3, s: 'text' })]).toEqual([PHOTO]);
  });

  it('nota proiectului: o data pe citire, mascata, cu ipotezele si intrebarile', () => {
    const resp = { descriereGenerala: 'L, 0722 123 456', camere: [], extra: [], ipoteze: ['blat 900'], intrebariClient: ['Ce culoare?'] };
    const a = withAiNote(undefined, PHOTO, resp);
    expect(a.note).toContain('[AI 0a1b2c3d]');
    expect(a.note).toContain('- blat 900');
    expect(a.note).toContain('- Ce culoare?');
    expect(a.note).not.toContain('0722');
    expect(withAiNote(a.note, PHOTO, resp)).toEqual({});
  });
});
