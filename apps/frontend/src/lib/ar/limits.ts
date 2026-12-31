/** limitele fisierului: un telefon vechi le duce, iar pregatirea ramane sub o secunda. Fisier separat, ca mobila din Studio sa nu
    aduca pe telefon si motorul de pret (ar-model.ts porneste de la productie) */
export const AR_LIMITS = { bytes: 5_000_000, triangles: 60_000, pictures: 4 } as const;
