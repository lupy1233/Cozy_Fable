# Copia motorului vechi (oracolul)

Fisierele de aici sunt motorul de pret al aplicatiei vechi „Ofertare Rapida”, copiate de la commitul `dff43fe` (D-OR-3, OR-1).

- **Nu se editeaza.** Reparatiile se fac in fatada (`../index.ts`) sau in motorul v2 (OR-2), fiecare cu testul ei.
- **Conversia ESM → CJS** o face `tsc` (`allowJs`), la build.
- **Integritatea** e verificata de `test/integrity.test.ts`, cu sume SHA-256 pe continutul cu finaluri de linie LF.
  - Identice cu sursa: `rapid.js`, `tipuri-corpuri.js`.
  - Identice cu sursa in afara unor randuri listate in test (D-OR-5, depozitul e public):
    - `spec.js`, randul 20: id-ul schemei (`SPEC_SCHEMA`) continea numele unei firme; acum e `ofertare-rapida.furniture-spec`;
    - `motor.js`, `schema-analiza.js` (promptul AI): comentariile si promptul numeau furnizorii firmei; acum vorbesc de „furnizor” sau de un „Furnizor A” generic;
    - `motor.js` (inca 15 randuri), `debitare.js` (1 rand) si `nesting.js` (1 rand, un comentariu): valorile implicite si comentariile cu pretul frontului de sticla, procentul de montaj, pierderile la PAL si la cant si rapoartele tinta aveau cifrele reale ale firmei. Acum sunt valorile din fotografia anonimizata (comentariul din `nesting.js` nu mai da cifra) (`test/fixtures/catalog.snapshot.json`), deci **nu mai sunt calibrate**: un catalog care nu le seteaza primeste niste valori de proba.
  - Minutele pe operatii, orele pe zi si zilele implicite au ramas cele ale motorului vechi: sunt calibrarea lui, ca orele pe tip din `tipuri-corpuri.js`.
- **Un fisier trece in TypeScript** doar sub testele de aur si de paritate, unul cate unul (`docs/19` §10.2).
