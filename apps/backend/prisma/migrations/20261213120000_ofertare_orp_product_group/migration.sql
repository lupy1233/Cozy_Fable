-- OR-P (D-OR-32): grupa de catalog PRODUCT = produsele cumparate si revandute de firma (canapea, fotoliu, lavoar...).
-- Valoarea noua a enum-ului se adauga intr-o migrare separata: nu poate fi folosita in aceeasi tranzactie.
ALTER TYPE "catalog_item_group" ADD VALUE IF NOT EXISTS 'PRODUCT';
