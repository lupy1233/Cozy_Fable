-- D-OR-41 (PO 2026-12-30: „facem pachete de mesaje”): felul de comanda „pachet de mesaje AI”.
-- Valoarea noua a enum-ului sta singura in migrarea ei: nu poate fi folosita in aceeasi tranzactie.
-- Rollback: o valoare de enum nu se scoate in PostgreSQL; ramane nefolosita. Imaginea dinainte se poate repune doar cat timp nu
-- exista nicio comanda AI_MESSAGE_PACKAGE (clientul Prisma vechi nu o stie citi) — pachetele pornesc oprite, deci pana
-- le pune cineva in vanzare din Admin.
ALTER TYPE "billing_order_type" ADD VALUE IF NOT EXISTS 'AI_MESSAGE_PACKAGE';
