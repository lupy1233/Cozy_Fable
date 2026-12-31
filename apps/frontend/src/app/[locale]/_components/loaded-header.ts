import type { ComponentType } from 'react';

// Antetul contului, dupa ce a fost incarcat o data (de orice pagina a contului). SiteHeader il ia de aici si il randeaza pe
// loc: incarcat la cerere, la trecerea din cont pe o pagina publica ar arata o zecime de secunda doar casa.
let header: ComponentType | null = null;

// app-header.tsx se anunta singur
export const rememberAppHeader = (component: ComponentType): void => {
  header = component;
};
export const loadedAppHeader = (): ComponentType | null => header;
