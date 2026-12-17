-- Sprint 18b (D-OR-37): pe platforma nu stau date despre clientii din afara platformei.
-- Coloanele clientului din proiectele de ofertare (OR-3) se golesc si se scot; anonymized_at nu mai are rost
-- (proiectul nu mai tine date personale prin constructie) si nu era citit de niciun cod.
-- Migratie noua (nu modificarea celei din OR-3): OR-3 e deja aplicata pe bazele de dezvoltare / CI, iar suma ei de
-- control trebuie sa ramana aceeasi. Pe productie cele doua ruleaza una dupa alta, pe un tabel gol.
-- Fara rollback: datele sterse nu se mai pot aduce inapoi (asta e scopul). Structura s-ar reface doar cu
--   ALTER TABLE "quoting_projects" ADD COLUMN "client_name" TEXT, ... (NU se face: D-OR-37).
-- Fisierele PDF deja generate in storage (doar medii de dezvoltare) nu pot fi sterse dintr-o migratie.

-- proiectele aduse de importul de dinainte de 18b (legacy_number completat): titlul era numele vechi al proiectului sau al
-- clientului, iar ciorna avea notele ofertei vechi → titlu neutru si fara note. Textul liber de pe corpuri / camere din ciorna
-- si versiunile inghetate (trigger fara UPDATE) raman: doar in mediile de dezvoltare, unde proiectele se sterg definitiv;
-- pe productie tabelul e gol (docs/19 „Probleme cunoscute dupa 18b”).
UPDATE "quoting_projects"
SET "title" = 'Oferta veche ' || "number", "draft" = "draft" - 'note', "draft_revision" = "draft_revision" + 1
WHERE "legacy_number" IS NOT NULL;

-- intai golite (nicio valoare nu ramane in randurile vii), apoi scoase
UPDATE "quoting_projects"
SET "client_name" = NULL, "client_email" = NULL, "client_phone" = NULL, "client_address_text" = NULL
WHERE "client_name" IS NOT NULL OR "client_email" IS NOT NULL OR "client_phone" IS NOT NULL OR "client_address_text" IS NOT NULL;

-- AlterTable
ALTER TABLE "quoting_projects" DROP COLUMN "client_name",
DROP COLUMN "client_email",
DROP COLUMN "client_phone",
DROP COLUMN "client_address_text",
DROP COLUMN "anonymized_at";
