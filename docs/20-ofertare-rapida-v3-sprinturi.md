# 20. Ofertare Rapida v3 — sprinturile OR-1…OR-8 (cu OR-5a)

Data: 2026-12-10. Stare: **PROPUNERE** (Sprint OR-0).
- Documentul de integrare: `docs/19-ofertare-rapida-v3-integrare.md`.
- Deciziile: `docs/07`, D-OR-1…D-OR-35 (raspunsurile PO din 2026-12-12: D-OR-8, 9, 13 partea 1, 14, 19…27 hotarate; D-OR-30…35 noi).
- **Procesul de la 2026-12-12 (D-OR-35):** un sprint odata, fiecare in chatul lui, in worktree-ul `E:\Cozy-ofertare-v3` (ramura `ofertare-v3`); la inchidere, commitul local se face automat cand suita trece si revizia nu mai are nimic mediu sau grav (fara push, fara unire in main). Asta inlocuieste „commitul propus, nu facut fara PO” de mai jos.

Aceste sprinturi **nu** reiau Sprinturile 0–9 din `docs/05`. Sunt o serie noua, cu prefixul `OR`, peste platforma livrata.

## Contractul fiecarui sprint (`sprint-delivery`)
- **Inainte de cod:**
  - sprintul, modulele, tabelele si presupunerile, declarate;
  - o presupunere care schimba produsul sau o invarianta → STOP si intrebare.
- **Livrabilul:**
  1. obiectivul;
  2. impactul: backend, frontend, DB, realtime, securitate, audit;
  3. fisierele;
  4. codul;
  5. Prisma;
  6. DTO-uri, garzi, servicii;
  7. componente si interogari;
  8. planul de test manual;
  9. checklistul de acceptare;
  10. DECIZIE NECESARA;
  11. `CHANGELOG.md`.
- **La inchidere** (PLAN §5):
  - testele platformei si testele de aur ale motorului;
  - o verificare adversariala cu agenti (dimensionata dupa `capacity.mjs`);
  - o verificare in browser (3D pe placa video, nu pe procesor);
  - `CHANGELOG.md` si `docs/07`;
  - commitul propus, nu facut fara PO.

## Ordinea si ce se poate face in paralel

| Sprint | Continut | Depinde de | Blocat de |
|---|---|---|---|
| OR-1 | Motorul ca pachet, aceleasi preturi | — | — (D-OR-5 decisa: fotografie anonimizata) |
| OR-2 | Motorul v2: fronturi, roluri si retete, manopera A / B, `layoutCorp` | OR-1 | D-OR-6 confirmat |
| OR-3 | Datele in platforma: catalog, reguli, proiecte, drepturi, migrare | D-OR-6; migrarea ofertelor: OR-2 | cursul: ramura BNR unita sau `eur_ron_rate` |
| OR-4 | Spatiul de lucru al firmei (felii 2a, 2b, 2c, 2d) | OR-2, OR-3 | — (D-OR-26, D-OR-27 hotarate 2026-12-12) |
| PL-1 | Planurile Silver / Gold / Platinum, cheile de plan, limitele AI din Admin (D-OR-30) | OR-4 | — |
| OR-Z | Motorul cu zone (compartimente diferite in acelasi corp) + editorul de zone (D-OR-31) | OR-4 | — |
| OR-P | Piesele fara corp in ofertare: pat, masa, banca, taburet, oglinda, canapea, fotoliu, lavoar (D-OR-32) | OR-4 | — |
| OR-5a | Piesele 3D ale clientului in oferta, in doi pasi (import determinist, fara AI); formatul de import pregatit si pentru bucatarii (D-OR-33) | OR-4, PL-1, OR-Z, OR-P | — (D-OR-19, D-OR-22…D-OR-25 hotarate 2026-12-12) |
| OR-5 | AI (schita, doar Claude) + import din cerere; fronturi pe zone | OR-3, OR-4, OR-5a | pozele clientului la AI: pornite din Admin abia dupa politica de confidentialitate (D-OR-13 partea 1) |
| OR-6 | Oferta trimisa clientului, cu imagini (D-OR-9) | OR-5a, OR-5 | — |
| PL-2 | Datele clientului ascunse in perioada de gratie; „Vezi datele acum” (D-OR-34) | OR-6 | propunerea de pornire de confirmat cu PO la inceput |
| OR-7a | 3D: vizualizare; pagina 3D interactiva pentru client (D-OR-9) | OR-2 (`layoutCorp`), OR-4, OR-5a, PL-2 | — |
| OR-7b | 3D: planificator | OR-7a | — |
| OR-7c | 3D: chat AI, cu limita lui separata (D-OR-8 punctul 3) | OR-7b, OR-5, PL-1 | — |
| PR-1 | Motorul rulat separat de server (pool-ul de calcul, `docs/19`) | OR-7c | — |
| OR-8a | Estimarea marimii din raspunsuri si din 3D; raportul de comparatie in Admin; bucataria propusa din raspunsuri (D-OR-33) | OR-5a, PR-1; estimarea pe metru din OR-4 | — |
| OR-8b | Estimarea inlocuieste punctajul (credite, S/M/L, termen), din comutatorul din Admin; intervalul orientativ pentru client (D-OR-20, D-OR-21) | OR-8a | termenii pentru firme (PO + avocat) |
| PL-3 | Avantajele Platinum: portofoliul in Caietul de idei, formularul de cerere cu brandul firmei (D-OR-30) | PL-1, OR-8b | — |
| PR-2 | Productie: CI, imaginea Docker, apoi push si PR spre main | PL-3 | „da”-ul PO pentru push si PR |
| (mutarea) | Mutarea atelierului PO din aplicatia veche | PR-2 | rularea pe productie: PO |
| PL-4 | Bucatarii in Studio 3D pentru clienti (D-OR-25, D-OR-33) | mutarea | — |

Sectiunile complete ale sprinturilor noi (PL-1…PL-4, OR-Z, OR-P, PR-1, PR-2, OR-8a / OR-8b) le scrie fiecare sprint la inceputul lui, dupa contractul `sprint-delivery`. Sectiunile OR-7 si OR-8 de mai jos raman sursa pentru OR-7a…c si OR-8a / 8b.

**Schimbari fata de ordinea din PLAN-v3:**
1. **OR-1 are o etapa noua, inainte de mutare.** Setul de aur se extinde din motorul vechi: azi acopera doar valorile implicite.
2. **OR-1 nu porneste fara D-OR-5.** Depozitul e public, iar fotografia de catalog contine preturi reale. PO a decis pe 2026-12-10: fotografie anonimizata (varianta b).
3. **OR-3 depinde de cursul din platforma.** Cursul BNR exista doar pe o ramura necomisa; altfel se foloseste `eur_ron_rate`, introdus manual.
4. **OR-3 poate merge in paralel cu OR-1 / OR-2 doar dupa ce PO confirma D-OR-6.** Migrarea ofertelor din OR-3 asteapta OR-2.
5. **Importul din cerere: propus doar dupa preluare** (alegere de produs; inainte de preluare firma vede deja camerele, raspunsurile mascate si pozele — D-OR-11). OR-6 e marginit de regulile ofertei:
   - loc de preluare activ;
   - cel mult 3 versiuni;
   - versiune noua doar la cerere de modificare, la expirare sau ca extra.
6. **Migrarea primei firme** ramane „dupa OR-4 (sau dupa OR-6)”, ca in plan. Scriptul e in OR-3; rularea pe productie e a PO.
7. **Reparatiile pe care planul le punea in Sprintul 1 se impart.** Copia veche ramane oracolul neschimbat:
   - discountul negativ si conventia peretelui raman in OR-1;
   - bifa „Activ” trece in OR-2;
   - textul de valabilitate trece in OR-4.
8. **Cererile PO din 2026-12-11 (hotarate pe 2026-12-12, vezi punctul 9):**
   - importul fara AI se separa din OR-5 intr-un sprint nou, OR-5a: piesele desenate de client in Studio 3D intra in oferta dintr-un clic (2026-12-12: in doi pasi, D-OR-19);
   - OR-6 depinde de OR-5a, nu de tot OR-5;
   - estimarea marimii proiectului din raspunsuri si din motor e un sprint nou, OR-8, si (2026-12-12) inlocuieste punctajul din comutatorul din Admin (D-OR-20, OR-8a / OR-8b);
   - Studio 3D nu are corpuri de bucatarie: bucatariile vin din raspunsuri (OR-8, D-OR-25) sau din AI (OR-5).
9. **Raspunsurile PO din 2026-12-12 (D-OR-30…D-OR-35):** ordinea din plan ramane; sprinturile noi sunt puse unde le cer dependentele: PL-1, OR-Z si OR-P inainte de OR-5a (butonul „Disponibil cu Gold”, dulapul cu zone si piesele fara corp sunt folosite de import); PL-2 dupa OR-6, inainte de 3D; PR-1 inainte de OR-8 (estimarea ruleaza pe server la fiecare cerere publicata); PL-3 si PR-2 inainte de mutare; PL-4 la final.

---

## Sprint OR-1 — motorul ca pachet comun, aceleasi preturi

**Obiectiv**
- `packages/pricing` (`@marketplace/pricing`): motorul vechi copiat neschimbat, cu API in engleza si tipuri.
- Testele de aur trec la ban.
- Testele nu mai citesc date reale.

**Module**
- `packages/pricing` (nou);
- CI;
- Dockerfile-uri;
- `next.config` (`transpilePackages`).

**Tabele:** niciuna.

**Presupuneri**
- Copia se face de la `dff43fe`; aplicatia veche nu se schimba (D-OR-1).
- Fotografia de catalog folosita in teste e cea aleasa in D-OR-5: anonimizata, cu valorile de aur regenerate din motorul vechi.
- Data testelor e fixa: `2026-07-22`.

**Livrabile, in ordine**
1. **Extinderea setului de aur.** Ruleaza pe motorul vechi, inainte de orice mutare. Pentru fiecare tip din galerie, combinatii de optiuni:
   - deschidere (standard / push);
   - imbinare (confirmat / demontabil);
   - plinta (front / PVC);
   - sertare (bile / tandembox);
   - ÄDOOR complet / partial;
   - colt;
   - corp inalt;
   - `taxarePlaci` (procent / placi intregi);
   - `manoperaMod` (corp / operatii).
   - Se pastreaza si liniile de necesar `(id, cantitate)`, nu doar totalurile, pentru paritatea din OR-2.
2. **Pachetul.**
   - `src/legacy/` = copia neschimbata a fisierelor, cu `allowJs` si conversia ESM → CJS facuta de build (exceptie D-OR-5: randurile cu numele unei firme, ale furnizorilor ei sau cu cifrele ei reale, listate in testul de integritate);
   - `src/index.ts` = fatada: `priceCabinet`, `priceRoom`, `priceOffer`, `cutList`, `nest`, `parseSeries`, `estimatePerMeter`, `specToOffer`, plus tipurile.
3. **Testele de aur** (vitest), cu tolerantele de azi:
   - galeria: 0,005;
   - bucataria in L: 0,02 pe totaluri si cost, exact pe `vanzare` si repere;
   - plus calibrarile `faza4b`, `faza7c`, `faza8`.
4. **Reparatiile de pe drum.** Copia `legacy/` ramane neschimbata (e oracolul), deci reparatiile se fac in afara ei, fiecare cu testul ei:
   - discountul negativ prin API → refuzat de validarea fatadei `priceOffer` (avertizarea veche spunea deja ca e ignorat);
   - conventia stanga / dreapta pe perete (`wall.from`) → fixata printr-un test.
   - Celelalte doua se muta:
     - bifa „Activ” la feronerie schimba necesarul (`motor.js:755`) → in OR-2;
     - textul de valabilitate e in interfata veche, nu in motor → in OR-4.
   - Valorile de aur nu se schimba in OR-1.
5. **Integrarea in build:**
   - Dockerfile-urile (`Dockerfile.app`, backend, frontend);
   - `transpilePackages`;
   - scriptul `build:pricing`;
   - pasul din CI.

**Impact**
- Backend / frontend: doar dependinta noua, nefolosita inca de cod de produs.
- Fara DB, realtime sau audit.

**Plan de test manual**
- `pnpm -F @marketplace/pricing test` trece.
- Imaginea Docker se construieste si porneste cu pachetul inclus.
- Un import din backend si unul din frontend compileaza (`pnpm typecheck`).

**Checklist de acceptare**
- [ ] setul de aur extins, generat din motorul vechi, comis inainte de mutare
- [ ] toate testele de aur trec cu tolerantele de azi
- [ ] niciun test nu citeste date reale; `azi` e injectat
- [ ] discountul negativ e refuzat de fatada; conventia peretelui are test; `src/legacy/` e identic cu sursa de la `dff43fe` (verificat cu o suma de control), in afara randurilor schimbate pentru D-OR-5
- [ ] CI construieste pachetul; imaginea de productie il contine
- [ ] fara preturi, adaosuri sau date de contact ale unei firme reale in depozit (D-OR-5)

**DECIZIE NECESARA:** niciuna (D-OR-5 decisa de PO pe 2026-12-10).

---

## Sprint OR-2 — motorul v2: fronturi, roluri si retete, manopera, `layoutCorp`

**Obiectiv:** motorul calculeaza din date (roluri, retete, reguli), nu din id-uri scrise in cod. Cu setul de retete `v1`, rezultatul e identic cu motorul vechi.

**Module:** `packages/pricing` (motorul v2, langa `legacy/`).

**Tabele:** niciuna. Formele de date sunt tipuri si scheme zod in pachet: `Recipe`, `RecipeLine`, `PricingRules`, `ResolvedCatalog`, `PanelLayout` (`docs/19` §9).

**Presupuneri**
- D-OR-6 e confirmat de PO.
- Valorile implicite pentru firmele noi (confirmate odata cu D-OR-6, pe 2026-12-10): orele pe tip de corp, procentele B „cant cel mult 200 %” (hotarate de PO, `docs/19` §9.8), echipa 2 × 8 h.

**Livrabile**
1. **Rolurile si setul de retete `v1`.** Cantitatile si comportamentele la lipsa sunt copiate din `motor.js` (`docs/19` §9.2).
   - **Testul de paritate:** pe fiecare corp din setul de aur extins, liniile `(articol, cantitate, pret unitar, valoare)` sunt identice cu motorul vechi.
2. **Rezolvarea pe rol:**
   - articolul implicit al firmei;
   - suprascrierile pe camera, proiect si corp (maner, balama, sistem de sertar, picior);
   - comportamentele `WARN_EXCLUDE` / `SKIP` / `ZERO_PRICE` / `FALLBACK_FIRST_ACTIVE`;
   - grupurile (ÄDOOR) si retetele de rezerva.
3. **Fronturile:**
   - zonele camerei (jos / sus / coloane);
   - componentele (usa, fata de sertar, panou de capat, umplere, plinta, cornisa, front de electrocasnic; usa de sus / de jos la coloane);
   - ordinea de rezolvare (`docs/19` §9.6);
   - `materialId` pe fiecare piesa, cu costul, debitarea, planul de taiere, placile intregi si raportul PAL / MDF pe material;
   - inaltimi pe front, optionale.
4. **Manopera:**
   - **A:** orele pe tip de corp, ca date (cele 43 de `oreBaza` + cresterile), plus minutele pe operatii;
   - activitatile cu tariful lor;
   - echipa cu suprascriere;
   - termenul in zile lucratoare;
   - **B:** procentul pe categorie, cu baza fara adaos si cu pierderi (care se pot exclude), plus minimele;
   - A si B se calculeaza mereu; `pricedBy`; avertizare peste ±15 %;
   - regulile anti-dubla taxare.
5. **Montajul** (procent / pe corp / pe ml / pe ore) si **transportul** (fix + km).
6. **Constantele din cod devin reguli:**
   - grosimea placii din articol;
   - rosturile;
   - jocul;
   - balamalele pe inaltime;
   - cutia de sertar, cornisa, medianul ÄDOOR.
   - Valorile implicite sunt cele de azi.
7. **Bifa „Activ”** (reparatia mutata din OR-1):
   - un articol inactiv nu se mai taxeaza, la nicio regula de lipsa;
   - testul de paritate listeaza ca diferente asteptate doar articolele inactive din fotografia de catalog.
8. **Setul de retete `v2`:**
   - rolurile noi (euro, M4, suporti, sina de perete, anti-rasturnare, conectori intre corpuri, accesorii de plinta si blat, silicon, tampoane, adeziv, ambalaj);
   - articolele fara pret confirmat sunt marcate `ESTIMATED`;
   - liniile „de verificat” apar in rezultat.
9. **`layoutCabinet`** (`layoutCorp`):
   - panourile in mm, cu `materialId`, convertibile in `Panel3d`;
   - test: suprafata fronturilor desenate = suprafata platita.

**Impact:** doar pachetul. Fara DB, realtime sau audit.

**Plan de test manual**
- Un corp de baza cu usi, cu fronturi PAL sus si MDF jos: costul pe material, lista de debitare si planul de taiere separa materialele.
- A fata de B pe bucataria in L: diferenta e afisata corect.

**Checklist de acceptare**
- [ ] paritate la ban pe tot setul de aur extins, cu `recipe_set = v1`
- [ ] testele de aur din OR-1 trec neschimbate
- [ ] un corp vechi (doar `palFrontId`) da acelasi pret ca in motorul vechi
- [ ] fronturile pe zone si pe componenta schimba costul, debitarea si planul de taiere doar pe piesele vizate
- [ ] A si B mereu calculate; B nu contine adaos; pierderile se pot exclude
- [ ] montajul procentual si cel pe ore nu pot fi active deodata
- [ ] `v2` adauga liniile noi marcate „de verificat”; `v1` nu se schimba
- [ ] un articol de feronerie inactiv nu mai e taxat; diferentele fata de oracol sunt doar cele asteptate
- [ ] suprafata din `layoutCabinet` = suprafata platita

**D-OR-6:** confirmata de PO pe 2026-12-10, cu valorile implicite pentru firmele noi si procentele B implicite (`docs/07`, `docs/19` §9.8).

---

## Sprint OR-3 — datele in platforma (backend + admin)

**Obiectiv:**
- catalogul comun (Admin) si catalogul firmei;
- regulile firmei;
- proiectele cu versiuni inghetate;
- cheile de abonament cu limita lunara;
- scriptul de migrare.

**Module:**
- `supplier-catalog` (nou);
- `quoting` (nou: proiecte, versiuni, calcul, numerotare, sabloane);
- `entitlements` (consum si limita);
- `uploads` (tipuri noi);
- `packages/shared` (chei, permisiuni, coduri de eroare);
- `admin` (pagina catalogului comun).

**Tabele** (`docs/19` §3):
- `catalog_roles`, `supplier_catalog_items`, `company_catalog_selections`, `company_catalog_items`, `company_role_defaults`, `quantity_recipes`;
- `company_pricing_rules`;
- `quoting_projects`, `quoting_project_versions`, `quoting_project_sends`;
- `quoting_number_counters`, `quoting_templates`;
- `company_feature_usage`, `ai_usage_events`.
- Plus enum-urile noi. Totul se adauga in `docs/04` in acest sprint.

**Presupuneri**
- **Cursul EUR:**
  - din modulul `exchange-rate`, daca ramura BNR a fost unita;
  - altfel din `system_settings.eur_ron_rate`, cu data scrisa in versiune.
- **Cheile noi intra cu `enabled: false`.** Niciun plan nu le include pana la D-OR-8.
- **Permisiunile in firma** au valorile implicite din D-OR-7.

**Livrabile**
1. **Migratia Prisma** (o migratie noua, cu nota de rollback):
   - indexuri pe cheile straine folosite in filtre;
   - CHECK „exact unul” la `company_role_defaults`;
   - `deleted_at` / `anonymized_at` pe `quoting_projects`.
2. **Catalogul comun in Admin:**
   - lista, editare, roluri, retetele platformei;
   - import / export CSV-XLSX;
   - mostre de decor (`CATALOG_ITEM`);
   - `@Audit` pe schimbarile de pret.
3. **Catalogul firmei:**
   - bifa, pretul firmei (bate pretul de lista), articole proprii, articolul implicit pe rol, suprascrierea retetelor;
   - import / export;
   - `CatalogResolver` → `ResolvedCatalog` pentru motor, fara preturi de cost pentru cine nu are `QUOTING_COSTS_VIEW`.
4. **Regulile firmei:** `simple` / `advanced` / `labour` / `installation_transport` / `document`, validate cu schemele zod din pachet.
5. **Proiectele:**
   - ciorna cu `If-Match`;
   - inghetarea versiunii (`Idempotency-Key`), cu `price_snapshot`, `result`, `engine_version` si totalurile `NUMERIC`;
   - versiunile nu se modifica;
   - numerotarea pe firma, in tranzactie.
6. **Drepturile:**
   - `QUOTING_TOOL` si `AI_SKETCH_READS` in `PLAN_FEATURE_KEYS` / `PLAN_FEATURE_DEFAULTS`;
   - campurile lor in editorul de planuri din Admin (`plans-section.tsx`, `use-pending-ops.ts` au azi doar `MARKETPLACE_ACCESS`, scris de mana);
   - `limit_value` obligatoriu la cheile contorizate;
   - `EntitlementsService.consume`, atomic, pe luna `Europe/Bucharest`;
   - `PlanFeatureGuard` pe `/quoting/*`.
7. **Codurile de eroare noi** in `packages/shared` si `docs/ERROR_CODES.md` (`docs/19` §11).
8. **Scriptul de migrare** `import-ofertare-rapida.ts`:
   - cu `--dry-run`, idempotent;
   - acceptare pe oferta la ban fata de motorul vechi (asteapta OR-2);
   - raport de diferente.

**Impact**
- **Backend:** doua module noi si trei module schimbate.
- **DB:** 14 tabele noi.
- **Securitate:**
  - garzile de firma, de abonament si de permisiune;
  - preturile de cost ascunse;
  - documentele generate date prin adrese presemnate.
- **Audit:** reguli, preturi comune, import de catalog, migrare.
- **Realtime:** nimic nou.

**Plan de test manual**
- Admin adauga o balama Blum in catalogul comun.
- Firma o bifeaza, isi pune pretul si o face implicita pe rolul `HINGE`.
- Pretul unui corp se schimba doar pe linia balamalei.
- Inghetarea unei versiuni urmata de o schimbare de pret in catalog → versiunea ramane la pretul vechi.
- Un plan fara `QUOTING_TOOL` → 403 `PLAN_FEATURE_REQUIRED`; abonament expirat → comportamentul hotarat in D-OR-12.
- Limita de citiri = 2: a treia rezervare → 403 `PLAN_LIMIT_REACHED`. Doua cereri simultane la limita → exact una trece.

**Checklist de acceptare**
- [ ] `docs/04` actualizat cu tabelele si enum-urile noi
- [ ] versiunile nu se modifica (test); pretul inghetat nu urmeaza catalogul
- [ ] pretul firmei bate pretul de lista; articolul implicit pe rol inlocuieste „primul activ”
- [ ] cine nu are `QUOTING_COSTS_VIEW` nu primeste preturi de cost in niciun raspuns
- [ ] contorul lunar e atomic (test de concurenta) si se reseteaza la luna noua, la ora Bucurestiului
- [ ] `PlanFeatureGuard` acopera toate rutele `/quoting/*` (test pe lista de rute)
- [ ] migrarea, rulata pe un export de proba, da totaluri egale la ban cu motorul vechi; raportul listeaza diferentele asteptate
- [ ] fara date reale ale unei firme in depozit

**DECIZIE NECESARA:** D-OR-7 (permisiuni), D-OR-10 (cine actualizeaza preturile comune), D-OR-12 (abonament expirat).

---

## Sprint OR-4 — spatiul de lucru al firmei (Next.js, RO + EN, intai pentru PC)

**Obiectiv:**
- lista camerelor si a corpurilor;
- panoul lateral cu desen frontal live;
- modificarea in bloc;
- documentele;
- asistentul de pornire.
- Tinta: niciun scroll la 1366 × 768.

**Module:**
- frontend: `app/[locale]/quoting/*`, componente, interogari TanStack, starea de interfata in Zustand;
- backend: `QuotingDocumentsService`.

**Tabele:** niciuna noua.

**Presupuneri**
- Calculul pe loc ruleaza in browser cu `@marketplace/pricing`, doar pentru cine are `QUOTING_COSTS_VIEW` (din felia 2b dupa setarea firmei, D-OR-26). Ceilalti folosesc `POST /calculate`.
- Pretul pe loc prin `POST /calculate` (cine nu vede costurile) aduna modificarile: ciorna intreaga la fiecare apel, cel mult un apel in curs, cel putin 3 s intre apeluri, iar la 429 asteapta `Retry-After`. Altfel limitele din OR-3 (20 de calcule pe minut pe membru) se recalibreaza cand se construieste OR-4 (OR-3 runda 4). Recalibrat la punctul 1: limite pe membru pe fiecare ruta a spatiului de lucru, cu plafon pe IP pentru un birou (`docs/19` §5.1, „Limitele spatiului de lucru”).
- Sursa de adevar e calculul de pe server la inghetare.

**Livrabile**
1. **Lista:**
   - gruparea Jos / Sus / Coloane / Panouri;
   - pe fiecare rand: mostra decorului si eticheta colorata PAL / MDF / Sticla, materialul corpului, feroneria principala, orele, avertizarea ca text;
   - gruparea dupa front, cu subtotaluri;
   - editare in rand (latime, cantitate, material de front);
   - selectie multipla si modificare in bloc („doar fronturile corpurilor de sus”).
2. **Panoul lateral:**
   - desen frontal live, colorat dupa material, din `layoutCabinet`;
   - campurile in ordinea de lucru;
   - mereu vizibile: pretul, orele (A si B), avertizarile si „ce intra”;
   - filele „Pozitie” si „Avansat”;
   - pe telefon, pe tot ecranul.
3. **Ce se pastreaza din aplicatia veche:**
   - seriile („600 600 800”), sabloanele, estimarea pe metru;
   - modul de prezentare;
   - scurtaturile Enter, Ctrl+Enter, Esc.
4. **Documentele:**
   - oferta PDF pentru clientul din afara platformei, cu antetul firmei;
   - lista de debitare CSV, planul de taiere, etichetele;
   - necesarul pe furnizor, cu coduri; preturile de achizitie doar pentru cine are `QUOTING_COSTS_VIEW` dupa setarea firmei (D-OR-26), ceilalti primesc cantitatile si codurile (D-OR-26 (b), ceruta de brieful sprintului 01 din 2026-12-12).
   - Doar citire (abonament expirat, D-OR-12, sau plan fara `QUOTING_TOOL`, D-OR-16): documentele generate deja se descarca; documente noi doar din versiunile inghetate (D-OR-27, hotarata de PO si pentru D-OR-16 pe 2026-12-12); din ciorna, nimic.
   - Cel mult 50 de fisiere pe proiect (schite, poze si documente impreuna); regenerarea aceluiasi tip din aceeasi versiune inlocuieste fisierul vechi (D-OR-28).
   - Toate generate pe server si date prin adrese presemnate.
   - Textul de valabilitate din regulile documentului apare pe oferta (reparatia mutata din OR-1; in aplicatia veche `firma.valabilitate` nu ajungea pe document).
5. **Paginile:** catalogul, regulile („Preturi si procente” + „Avansat”), sabloanele.
6. **Asistentul de pornire:**
   1. datele firmei si logo;
   2. catalogul comun sau importul;
   3. procentele;
   4. manopera;
   5. o bucatarie exemplu.
7. **Meniul si textele:** „Ofertare” in meniul firmei; textele RO + EN in spatiile de nume noi.

**Impact**
- **Frontend:** majoritatea.
- **Backend:** documentele.
- **Securitate:**
  - preturile de cost ascunse in interfata si in retea, dupa permisiune (din felia 2b: permisiunea dupa setarea firmei, D-OR-26; testat cu setarea pornita si oprita);
  - fara date de contact ale clientilor din platforma.

**Plan de test manual**
- La 1366 × 768: un corp de baza cu usi se editeaza complet fara scroll in panou.
- Modificarea in bloc: fronturile corpurilor de sus trec pe MDF → doar acele piese isi schimba materialul si pretul.
- Asistentul: o firma noua ajunge la o bucatarie exemplu cu pret, fara ajutor, in cel mult 15 minute (D-OR-29, confirmata de PO 2026-12-12).

**Checklist de acceptare**
- [ ] niciun scroll in panou la 1366 × 768, pentru corpul de baza cu usi
- [ ] lista arata materialul, eticheta de categorie, feroneria, orele si avertizarea ca text
- [ ] modificarea in bloc atinge doar selectia
- [ ] desenul frontal si pretul vin din aceleasi cifre (`layoutCabinet`)
- [x] documentele sunt date prin adrese presemnate; niciun fisier servit de Nest (felia 2b; test de integrare)
- [ ] RO + EN complete; scurtaturile functioneaza
- [ ] un angajat fara `QUOTING_COSTS_VIEW` nu vede costuri nici in interfata, nici in retea

**Unde s-a ajuns dupa punctul 1 si rundele de reparatii 1 si 2 (2026-12-11)**
- Livrabilele 1 (lista) si 2 (panoul lateral): gata pentru PC. „Pe telefon, pe tot ecranul” (livrabilul 2) nu e facut → punctul 2.
- Presupunerea confirmata: `@marketplace/pricing` (CJS, `dist`) intra in bundle-ul Next prin `transpilePackages`.
- D-OR-18 hotarata de PO: orele de manopera vizibile pentru toti membrii, fara lei; orele raman pe fiecare corp.
- Din checklistul de mai sus, verificate (acceptarea ramane a PO):
  - niciun scroll in panou pentru corpul de baza cu usi, la 1366 × 768 si la 1366 × 650 (fereastra reala a unui laptop de 1366 × 768); verificat in browser: proprietar, angajat, doar citire, un proiect cu discount + montaj;
  - pretul, orele, avertizarile si „ce intra” stau mereu la vedere (rezumat fix sub zona derulata); avertizarile: numarul la vedere, cele care schimba pretul primele, restul dupa „+N”;
  - lista arata materialul, eticheta de categorie, feroneria, orele si avertizarea ca text;
  - modificarea in bloc atinge doar selectia (si respecta optiunile permise fiecarui tip; frontul in bloc trece si panourile laterale vizibile si fillerele, nu soclul si cornisa);
  - desenul frontal si pretul vin din aceleasi cifre (`layoutCabinet`); cat pretul asteapta, desenul urmeaza dimensiunile ciornei;
  - un angajat fara `QUOTING_COSTS_VIEW` nu vede costuri sau lei de manopera nici in interfata, nici in retea; vede orele (D-OR-18).
- Raman pentru punctele urmatoare: telefonul, seriile / sabloanele / modul de prezentare / scurtaturile (livrabilul 3), documentele (4), paginile catalogului / regulilor / sabloanelor (5), asistentul (6), traducerea EN revizuita.

**Unde s-a ajuns dupa felia 2a a punctului 2 (2026-12-12, necomisa la scriere)**
- Livrabilul 3 facut pentru PC: seria de latimi, sabloanele de camera (aplicarea; pagina sabloanelor ramane la livrabilul 5), estimarea pe metru (pe motorul v2, `packages/pricing`), modul de prezentare, scurtaturile Enter / Ctrl+Enter / Esc. Descrierea si abaterile voite: `docs/19` §5.2 „Ce se pastreaza din aplicatia veche” si §10.4.
- Reparatiile ramase din runda 3 a punctului 1 (punctele 0–5) si „Probleme cunoscute dupa OR-4, punctul 1” 1–4 si 6: `docs/19` §12. Ramane deschisa doar fereastra de la conectarea altui membru (5), care tine de autentificare.
- Numele tipurilor de corpuri in limba paginii (RO + EN).
- Bara de sus (R8): exportul ramane in ecran la orice latime de PC si in doar citire; masurat in browser la 960–1440 px.
- Din checklist, verificat in plus (acceptarea ramane a PO): „scurtaturile functioneaza” (in browser, ca proprietar: Enter si Esc in serie, Ctrl+Enter in panou si in estimare, Esc din panou si din prezentare; restul in testele componentelor); un angajat fara `QUOTING_COSTS_VIEW` nu vede costuri nici in estimarea pe metru si nici in prezentare, in interfata si in retea.
- Raman: telefonul (livrabilul 2), documentele (4), paginile (5), asistentul (6), traducerea EN revizuita (2b–2d).
- D-OR-26…D-OR-29 confirmate de PO pe 2026-12-12 (`docs/07`): costurile vazute dupa o setare a firmei, documentele dupa expirare, 50 de fisiere pe proiect, asistentul in 15 minute. Nimic implementat in 2a; D-OR-26 e prima parte a feliei 2b. La D-OR-26, cine schimba setarea, documentele si D-OR-15 cu setarea pornita sunt lectura coordonatorului, de confirmat cu PO.
- Runda 1 de reparatii a feliei 2a (2026-12-12, necomisa la scriere): estimarea pe metru a angajatului are ruta ei, `POST /quoting/projects/:id/estimate` (fara liniile extra si montajul proiectului; acces de scriere; acelasi contor ca `/calculate`); fereastra estimarii in doar citire, la inchidere si cu preturile vechi; biroul cu un singur birou la orice lungime; cele 18 puncte mici ale reviziei (13 din 2a, 5 dinainte: desenul si estomparea cat pretul asteapta, sabloanele si camerele lor, Ctrl+Enter, prezentarea, banda din lista, reincercarea cu ceasul dat inapoi); materialul neales spus simplu in interfata. Detalii: `docs/19` §5.1, §5.2 si §10 (estimarea pe metru).

**Unde s-a ajuns dupa felia 2b (2026-12-13)**
- D-OR-26 facuta: setarea firmei „angajatii obisnuiti vad costurile” (`companies.quoting_managed_see_costs`, implicit pornita), in pagina firmei, schimbata doar de OWNER si MANAGER; toate verificarile `QUOTING_COSTS_VIEW` trec prin `canInCompany` / `companyCan`; testat pe server cu setarea pornita si oprita (calcul, motor, catalog, documente) si in interfata (datele motorului se scot din memorie cand permisiunea dispare).
- Livrabilul 4 (documentele) facut: butonul „Documente” din bara de sus deschide versiunile inghetate (inghetarea cu ciorna salvata, in FULL) si cele 6 feluri: oferta PDF cu antetul firmei si valabilitatea, lista de debitare CSV, planul de taiere PDF, etichetele PDF, necesarul pe furnizor cu coduri (fara preturi, pentru oricine) si cu preturi de achizitie (doar cine vede costurile). D-OR-27 (doar citire: generare din versiuni si descarcare, fara stergere) si D-OR-28 (50 de fisiere, regenerarea inlocuieste, 409 cu mesaj) testate pe PostgreSQL real, inclusiv doua generari simultane. Fontul Inter e incorporat (ș, ț, ă, î, â verificate in PDF). Descrierea: `docs/19` §3.9.1 si §5.1.
- Modul de prezentare arata antetul firmei din aceleasi date ca oferta PDF.
- Textele gresite despre listele cornisei / LED-ului din 2a („Probleme cunoscute dupa OR-4, bucata 2a”, 2) corectate.
- Raman: telefonul (livrabilul 2), paginile (5), asistentul (6), traducerea EN revizuita (2c–2d).

**DECIZIE NECESARA:** niciuna pentru 2b. Rezolvate de PO pe 2026-12-12:
- D-OR-26: firmele existente / migrate primesc setarea pornita („Da, ca implicit”);
- D-OR-27: se aplica si modului doar citire din D-OR-16 („Da, la fel ca la expirare (Recommended)”).

**Unde s-a ajuns dupa felia 2c (2026-12-13)**
- Livrabilul 5 (paginile) facut pentru PC: `/quoting/catalog` (articolele firmei cu pretul de lista si pretul firmei, articolele implicite pe rol, preturile vechi, cautarea si bifa in catalogul comun, importul si exportul Excel / CSV cu previzualizarea diferentelor — D-OR-10), `/quoting/rules` („Preturi si procente” + „Avansat”, cu retetele, numerotarea si textele documentelor) si `/quoting/templates` (creare, editare, stergere). In spatiul de lucru, „Salvează camera ca șablon”. Descrierea: `docs/19` §5.1 si §5.2.
- Comutatorul D-OR-26 s-a mutat pe pagina regulilor; pagina firmei pastreaza doar trimiterea spre ea.
- Permisiunile: paginile se schimba doar cu `QUOTING_CATALOG_MANAGE` (OWNER, MANAGER) si unealta activa; se vad si in doar citire, cu campurile oprite; preturile si regulile doar pentru cine vede costurile (D-OR-26). Sabloanele se scriu din 2c doar cu `QUOTING_CATALOG_MANAGE` (inainte: `QUOTING_USE`), cum cere livrabilul 5.
- O schimbare de pret, de reguli sau de catalog schimba amprenta catalogului: pagina reciteste accesul si datele motorului, deci un proiect deschis se recalculeaza (pe calea din browser si pe cea prin server); testat pe server (+0,5 la adaosul pe materiale creste produsele la urmatorul calcul).
- Implicitele unui proiect nou: montajul, transportul si discountul din reguli se scriu in ajustarile ciornei la creare (`docs/19` §3.7). Motorul, fixture-urile si testele de aur nu s-au schimbat.
- Presupuneri (fara decizie de produs noua): Excel se face in browser din CSV-ul serverului (fara biblioteca si fara ruta noua); un sablon are cel putin un corp; `transportPerKm` nu apare pe pagina (nu exista distanta in proiect); meniul principal si telefonul raman la 2d.
- Raman: telefonul (livrabilul 2), asistentul (6), traducerea EN revizuita (2d).

**DECIZIE NECESARA:** niciuna blocanta pentru 2c. Propusa (din OR-3, gasita la verificarea 2c): articolele proprii fara cod de furnizor ies in export, dar nu se pot schimba prin import (cheia D-OR-10 = furnizor + cod; randurile lor se sar, fara efect) — o coloana cu id-ul articolului sau scoaterea lor din export (`docs/19`, „Probleme cunoscute dupa OR-4 2c”, punctul 1).

**Unde s-a ajuns dupa felia 2d (2026-12-13) — OR-4 inchis**
- Livrabilul 6 (asistentul de pornire) facut: `/quoting/onboarding`, cinci pasi cu valori propuse, „Sari peste”, reluare din legaturile Ofertare („Pornire”) si un card pe `/quoting` cand catalogul firmei e gol. Backend: `GET /quoting/onboarding`, `POST /quoting/onboarding/common-catalog` (catalogul comun + implicitele pe rol dintr-un clic, fara a atinge ce a ales firma), logo-ul firmei (presemnare, confirmare dupa scan, stergere) in antetul ofertei PDF si in modul de prezentare. Descrierea: `docs/19` §5.1 si §5.2.
- D-OR-29 masurat in browser (Chrome headless pe GTX 1070, baza locala, firma noua goala): de la autentificare la bucataria exemplu cu pret, 14,7 s cu un parcurs scriptat; 7 ecrane (lista, cei 5 pasi, spatiul de lucru), 7 clicuri, niciun camp obligatoriu gol (singurul camp scris, telefonul, e optional); bucataria: 10 corpuri pe 3 m, 11.303,82 lei, 22,1 h; reincarcarea nu o dubleaza. Timpul unui om nu e masurat: estimat la cateva minute, sub tinta de 15.
- Livrabilul 2 (telefonul) facut: sub 1024 px panoul corpului pe tot ecranul, cu „Înapoi la listă”; bara de sus pe doua (sub 640 px trei) randuri, cu cele patru butoane mereu la vedere; butoane de cel putin 44 × 44 px, randuri de cel putin 56 px; capturi la 375 × 812 si 768 × 1024. `docs/19` §5.2 „Telefonul si tableta”.
- Livrabilul 7 facut: „Ofertare” in meniul firmei dupa acces (FULL / READ_ONLY; ascuns la NONE si la eroare); textele RO + EN au aceleasi chei si aceleasi argumente ICU (test nou pe toate cele 6.784 de chei: `messages-parity.test.ts`), fara litere romanesti in textele englezesti Ofertare; numele celor 43 de tipuri de corpuri raman acoperite de testul lor.
- Motorul, fixture-urile si testele de aur nu s-au schimbat. Fara tabel nou si fara migrare (logo-ul e un atasament `QUOTING_LOGO`).

**Checklistul OR-4 la inchidere** (acceptarea ramane a PO):
- [x] niciun scroll in panou la 1366 × 768, pentru corpul de baza cu usi (verificat la punctul 1 si din nou in 2d la 1366 × 650, pe bucataria exemplu)
- [x] lista arata materialul, eticheta de categorie, feroneria, orele si avertizarea ca text
- [x] modificarea in bloc atinge doar selectia
- [x] desenul frontal si pretul vin din aceleasi cifre (`layoutCabinet`)
- [x] documentele sunt date prin adrese presemnate; niciun fisier servit de Nest (felia 2b; test de integrare); logo-ul la fel (2d)
- [x] RO + EN complete; scurtaturile functioneaza (paritatea cheilor si a argumentelor ICU are test din 2d)
- [x] un angajat fara `QUOTING_COSTS_VIEW` nu vede costuri nici in interfata, nici in retea (punctul 1, 2a, 2b cu D-OR-26; asistentul nu-i este deschis)
- [x] asistentul: o firma noua ajunge la o bucatarie exemplu cu pret, singura (D-OR-29: parcurs scriptat 14,7 s; timpul unui om estimat, nemasurat)
- Ramase: `docs/19` §12, „Probleme cunoscute dupa OR-4” (si listele dinainte, care raman deschise).

**DECIZIE NECESARA:** niciuna blocanta pentru 2d. Propusa: valorile din asistent (TVA 21 %, adaosuri 30 %, 50 lei / ora), alese de coordonator (`docs/19`, „Probleme cunoscute dupa OR-4”, punctul 2).

---

## Sprint PL-1 — planurile Silver / Gold / Platinum, cheile de plan, limitele AI din Admin (D-OR-30)

Data: 2026-12-13. Sursa: D-OR-8 (punctele 1–3), D-OR-30, D-OR-16, D-OR-24, D-OR-27 (`docs/07`). Depinde de OR-4 (comis `046a5a4`).

**1. Obiectivul**
- Grila de pornire (valori de seed, toate modificabile din Admin; numele sunt date, nu cod):

| Plan (cod) | Pret / luna, fara TVA | Credite incluse | Chei |
|---|---|---|---|
| Silver (`SILVER`) | 899 lei | 15 (neschimbat) | `MARKETPLACE_ACCESS` |
| Gold (`GOLD`) | 1.499 lei | 50 (neschimbat) | Silver + `QUOTING_TOOL` + `AI_SKETCH_READS` 10 / luna + `AI_3D_CHAT` 30 / luna |
| Platinum (`PLATINUM`) | 2.999 lei | 120 (neschimbat) | Gold + `AI_SKETCH_READS` 50 / luna + `AI_3D_CHAT` 150 / luna + `PORTFOLIO_INSPIRATION` + `BRANDED_REQUEST_FORM` |

- Chei noi de plan: `AI_3D_CHAT` (contorizata lunar, separata de `AI_SKETCH_READS`, D-OR-8 punctul 3), `PORTFOLIO_INSPIRATION` si `BRANDED_REQUEST_FORM` (doar cheile si afisarea lor; functiile vin in PL-3).
- **Propunerea pentru `AI_3D_CHAT`** (de confirmat de PO; se schimba din Admin): unitatea = un raspuns AI in chatul 3D (un mesaj trimis si raspuns; un raspuns esuat la furnizor se restituie, ca la citiri). Gold 30 / luna, Platinum 150 / luna: o discutie pe un proiect are de obicei cateva mesaje, deci de ~3 ori citirile de schite ale planului. OR-7c consuma cheia asa cum e definita aici.
- „Ce plan deblocheaza o cheie”: o functie pura in `packages/shared` (`cheapestPlanWithFeature`): cel mai ieftin plan activ si cumparabil (pret > 0) care are cheia pornita (la cheile contorizate: si limita > 0); la pret egal decide codul. Fara un astfel de plan → textul general („Vezi planurile”). Folosita pentru „Disponibil cu Gold” (D-OR-24; butonul vine in OR-5a) si in Ofertare, pe un plan fara unealta.
- Trecerea de pe Gold / Platinum pe Silver: Ofertarea intra in doar citire si export, cu documente noi doar din versiunile inghetate (D-OR-16 + D-OR-27). Regula exista din OR-3 / OR-4; PL-1 o acopera cu un test pe grila reala.

**2. Impactul**
- Backend: registrul cheilor (shared), DTO-urile Admin (creare / modificare plan), seed-ul (grila doar pentru planurile care nu exista: un seed rulat din nou nu mai suprascrie preturile si creditele schimbate din Admin si nu adauga functii planurilor existente), un script idempotent pentru productie (functiile si numele; preturile le pune PO din Admin). Fara ruta noua.
- Frontend: editorul planurilor din Admin (toate cheile si limitele), cardurile planurilor din Portofel (toate cheile, cu limitele), „Disponibil cu {plan}” pe ecranul Ofertare fara unealta, pe bannerul doar-citire „plan fara Ofertare” si la abonamentul curent din Portofel. Legatura „Ofertare” din meniu ramane ascunsa la `NONE` (alegerea din OR-4 2d).
- DB: **fara migrare** (`feature_key` e text; randurile noi sunt date).
- Realtime: nimic. Securitate: nimic nou (cheile noi nu deschid nicio ruta; garzile citesc planul la fiecare cerere, fara cache, deci o limita schimbata din Admin se aplica la urmatoarea cerere).
- Audit: `PLAN_CREATED` / `PLAN_UPDATED` existente; snapshotul trece prin registrul cheilor, deci cheile noi intra cu `enabled` / `limit` (test).

**3. Fisierele**
- `packages/shared/src/plan-features.ts` (+ test), `packages/shared/src/admin.schemas.ts`.
- `apps/backend/src/modules/billing/plan-grid.ts` (grila + aplicarea ei), `prisma/seed.ts`, `prisma/pl1-plan-grid.ts` (scriptul de productie), `modules/admin` (DTO, `createPlan`), `modules/entitlements` (comentariu D-OR-16), teste unit + integrare.
- Frontend: `admin/settings/_components` (plans-section, use-pending-ops, settings-drafts), `marketplace/wallet/_components/subscription-section.tsx`, `quoting/_components/access-notice.tsx`, componenta „Disponibil cu”, `messages/ro.json` + `en.json`.

**4–7. Codul, Prisma, DTO-uri, componente:** in commit; Prisma neschimbat.

**8. Planul de test manual**
1. Baza noua cu seed: Admin → Setari → Planuri arata Silver 899, Gold 1.499, Platinum 2.999, cu cheile si limitele din tabel.
2. Firma pe Gold: `/quoting` deschis complet; citirile AI 10 / luna (a 11-a → `PLAN_LIMIT_REACHED`).
3. Firma pe Platinum: tot, cu 50 de citiri si 150 de mesaje 3D; Portofelul arata si portofoliul in Caietul de idei si formularul cu brandul firmei.
4. Firma pe Silver fara proiecte: `/quoting` arata „Disponibil cu Gold”; Portofelul, la abonamentul curent, „Ofertare: disponibil cu Gold”.
5. Din Admin, limita Gold la 2: firma Gold primeste refuzul la a 3-a citire, fara repornire.
6. Firma Gold cu proiecte, trecuta pe Silver (acordare din Admin): bannerul „Planul tău nu include Ofertare”, cu „Disponibil cu Gold”; documentele din versiunile inghetate se genereaza, din ciorna nu.

**9. Checklistul de acceptare**
- [x] Gold: Ofertarea si 10 citiri; Platinum: tot si 50; Silver: „Disponibil cu Gold”
- [x] toate cheile, limitele si preturile se editeaza din Admin, cu jurnal de audit; limitele se aplica imediat
- [x] creditele incluse neschimbate (15 / 50 / 120)
- [x] textele planurilor RO + EN
- [x] pasii de productie scrisi (Admin + scriptul idempotent, nerulat pe productie)

**10. DECIZIE NECESARA**
- Niciuna blocanta. Propuse: valorile de pornire `AI_3D_CHAT` (30 / 150, unitatea = un raspuns AI); `trial_plan` ramane `GOLD`, deci perioada de proba da acum si Ofertarea cu citirile AI (dupa proba: doar citire, D-OR-16) — PO poate pune `SILVER` din Admin.

**11. `CHANGELOG.md`:** la inchidere.

**Pasii pe productie (PO; nimic rulat de sprint pe productie).** Seed-ul nu ruleaza la lansare si scrie grila doar pe o baza noua; productia are planurile vechi (Silver 149 / Gold 399 / Platinum 899, doar marketplace).
1. Dupa lansarea codului PL-1: Admin → Setari → Planuri. La fiecare plan: numele RO / EN (Silver, Gold, Platinum — provizorii), pretul fara TVA (899 / 1.499 / 2.999), comutatoarele si limitele din tabelul de mai sus; creditele incluse raman 15 / 50 / 120. „Salvează” → fiecare plan intra in jurnal (`PLAN_UPDATED`).
2. Varianta cu script, doar pentru functii si nume (preturile tot din Admin), cu `DATABASE_URL`-ul productiei pus in mediu (ca la celelalte scripturi rulate de PO; fara el, Prisma ia `apps/backend/.env`, adica baza locala): `pnpm -F backend exec tsx prisma/pl1-plan-grid.ts` (doar lista schimbarilor; prima linie arata serverul si baza tinta, fara parola), apoi aceeasi comanda cu `--apply` (o tranzactie, un rand `PLAN_GRID_ALIGNED` in jurnal). Idempotent: a doua rulare spune „Nimic de schimbat”. Nu creeaza planuri si nu atinge preturile sau creditele.
3. Verificare: pagina Portofel a unei firme arata cele trei carduri cu cheile noi; `/quoting` pe o firma Silver arata „Disponibil cu Gold”.
4. De hotarat de PO odata cu pasul 1: `trial_plan` (azi `GOLD`: proba da Ofertarea si citirile AI).

**Unde s-a ajuns (2026-12-13)**
- Facut tot ce e mai sus; Prisma neschimbat. Testele noi: `plan-features.test.ts` (shared), `admin-plans.spec.ts`, `audit-snapshot.spec.ts`, `plan-grid.integration.spec.ts` (grila pe baza reala: Gold FULL + 10 citiri, Platinum 50, Silver NONE si „deblocat de Gold”, limita schimbata din Admin aplicata imediat, Gold → Silver doar citire, seed-ul nu rescrie Admin, scriptul idempotent), `quoting-documents.integration.spec.ts` (Gold → Silver: documente din versiuni da, stergere nu, cu motivul planului), frontend: `access-notice.test.tsx`, `subscription-section.test.tsx`, `use-pending-ops.plans.test.tsx`.

---

## Sprint OR-Z — corpurile cu zone: compartimente diferite in acelasi corp (D-OR-31, D-OR-22)

Data: 2026-12-13. Sursa: D-OR-31 si D-OR-22 (`docs/07`), cu cuvintele PO: „Putem sa facem incat motorul sa aibe compartimente diferite? Daca da putem sa le oferim firmelor sa isi deseneze corpul in configuratorul de pe site si sa defineasca fiecare zona astfel incat ofertarea sa fie cat mai exacta si mai usoara pentru firme”. Depinde de OR-4 si PL-1 (comis `ec6557d`).

**1. Obiectivul**
- Un corp standard (forma `standard` a motorului: corpuri de jos, suspendate, coloane, dulapuri, comode, biblioteci) poate avea optional **zone**: coloane cu latimi, fiecare impartita pe inaltime in compartimente cu continutul lor. Un dulap cu „haine · polite · 4 sertare” se oferteaza ca **un singur corp**, cu piesele, feroneria si manopera lui.
- **Corpurile fara zone dau exact preturile de azi** (testele de paritate si de aur neschimbate). Un corp cu o singura zona egala cu forma lui de azi da acelasi pret ca forma de azi (testul `v2-zones-parity`).
- Firma deseneaza zonele in panoul corpului (fila „Zone”): imparte o coloana, imparte un compartiment, alege continutul, trage de separatoare sau scrie cotele; presetari; tastatura; RO + EN.

**Modelul de date** (campul `zones` pe corp, in ciorna proiectului; JSON, fara migrare). Aliniat cu configuratorul 3D al clientului (`packages/shared/src/questionnaire/piece3d/config.ts`: `columns[].zones[]`, tipurile active `OPEN` / `DOOR` / `DRAWERS`, umpluturile `SHELVES` / `HANGING`, `count`, inaltimea / latimea „blocata sau impartita egal”), ca importul din OR-5a sa fie unu la unu (metri × 1000 = mm):

```ts
zones?: {
  columns: {                    // de la stanga la dreapta, 1…10
    widthMm?: number;           // latimea LIBERA (interioara) blocata; lipsa = imparte egal restul (ca widthM)
    cells: {                    // compartimentele, de sus in jos, 1…10 pe coloana (ca zones[] din configurator)
      type: 'OPEN' | 'DOOR' | 'DRAWERS' | 'FLAP';
      fill?: 'SHELVES' | 'HANGING' | 'SHOE_RACK';   // doar la OPEN / DOOR; lipsa = gol
      count?: number;           // sertare (1…10) / polite (0…20) / bare (1…3) / polite de pantofi (1…10)
      heightMm?: number;        // inaltimea LIBERA blocata; lipsa = imparte egal restul (ca heightM)
      doorLeaves?: 1 | 2;       // DOOR: cate foi; lipsa = 1 pana la 600 mm latime de front, apoi 2
      joinAbove?: boolean;      // DOOR: aceeasi usa cu compartimentul DOOR de deasupra (usa comuna)
      frontMaterialId?: string; // DOOR / DRAWERS / FLAP: materialul fronturilor compartimentului
    }[];
  }[];
}
```

- Cotele sunt in mm, **libere** (fara grosimea placilor): intre laterale, despartitoare si capac / fund, ca in configurator (acolo `PANEL_T` = 18 mm fix; aici grosimea vine din placa de carcasa). Ultima coloana si ultimul compartiment al unei coloane nu se blocheaza (iau restul), ca `normalizePieceConfig`; asa seria si estimarea pe metru pot schimba latimea fara sa rupa sumele.
- Intre coloane: despartitor vertical pe toata inaltimea interioara. Intre compartimente: despartitor orizontal (polita fixa) pe latimea coloanei. Asa sunt si in configurator (`PANEL_T` intre zone).
- Fronturile acopera carcasa ca azi (rost 2 + 2 mm): frontul unui compartiment merge pana la mijlocul despartitorului vecin, iar la margine pana la muchia carcasei. Un corp cu o singura zona are deci exact usile / sertarele de azi.
- **Materialele pe front (OR-2)** raman: `frontMaterialId` al compartimentului → `frontMaterials[DOOR | DRAWER_FRONT]` al corpului → zona camerei → materialul fronturilor corpului. Exemplul „usa de sus PAL, sertarele de jos MDF” merge si prin `frontMaterials`, si pe compartiment. `fronts[]` (pe indice) nu se mai citeste la un corp cu zone: indicii s-ar muta la fiecare reordonare.
- Usile glisante: deschiderea corpului `glisante` → cate o usa glisanta pe coloana, pe toata inaltimea (minim 2), ca `doorMode: 'SLIDING'` din configurator. Compartimentele `DOOR` din spatele lor se calculeaza ca `OPEN`.
- Campurile vechi ale corpului (`usi`, `sertare`, `polite`, `bara`, `inaltimeUsi`, `usiStivuite`, `nisa`, `fronts`) **nu se citesc** la un corp cu zone; editorul le goleste cand porneste zonele, iar motorul spune intr-o avertizare ce a ignorat (date venite prin API sau import).
- Zonele se aplica doar formei `standard`. Pe alt tip (colt, jolly, clapeta, front, panou, masa) se ignora, cu avertizare. Schimbarea tipului in editor pastreaza zonele doar intre tipuri standard.

**Diferentele fata de configurator (mici, notate aici; nu schimba importul):**
- `FLAP` (clapeta) si `SHOE_RACK` (raft de pantofi) exista doar in ofertare. In configurator, `TILT_OUT` e un tip vechi migrat la `DRAWERS` (`normalizePieceConfig`); importul il primeste deja migrat. `SHELVES` / `HANGING` ca tip (vechi) se citesc ca `OPEN` + fill, la fel ca in configurator.
- Usa comuna (`joinAbove`) e doar pe aceeasi coloana; o usa peste doua coloane nu exista (ar sta peste despartitor).
- Minimele de ofertare sunt cele ale motorului, nu ale configuratorului: sertarul 165 mm (100 tandembox) fata de 150 mm in configurator. Diferenta da avertizare, nu blocheaza.

**Regulile de calcul ale zonelor** (motorul v2, `packages/pricing`):
- Piesele noi:
  - „Despărțitor vertical (median)” (inaltimea interioara × adancimea, ca medianul de azi);
  - „Despărțitor orizontal” (latimea coloanei × adancimea);
  - „Poliță” (latimea coloanei × adancime − 30, ca azi);
  - „Poliță pantofi” (la fel);
  - fronturile de usa / sertar / clapeta pe compartiment;
  - cutiile de sertar ca azi (`cutieSertar`, pe latimea coloanei).
- Feroneria si consumabilele vin din aceleasi retete, cu aceleasi evenimente:
  - 4 puncte de imbinare pe fiecare despartitor (vertical sau orizontal, ca polita fixa a nisei de azi);
  - `SHELF` pe polita (si pe cea de pantofi);
  - `COMPARTMENT`/`RAIL` pe bara;
  - `DRAWER` cu lungimea glisierei din adancime;
  - `HINGE` dupa inaltimea fiecarei usi; `HANDLE` pe usa / sertar / clapeta;
  - clapeta: 2 balamale si `CABINET`/`LIFT` (pistonul).
  - Fara roluri noi in catalog: bara de haine din catalog include suportii (ca azi); polita de pantofi se calculeaza ca polita.
- Manopera A, pe corp:
  - fiecare despartitor vertical: `MEDIAN`;
  - fiecare despartitor orizontal: `NICHE_FIXED_SHELF` (polita fixa);
  - polita: `SHELF`; bara: `HANGING_RAIL`;
  - usa / clapeta: `DOOR_HINGED`; sertarul: ca azi.
- Manopera A, pe operatii:
  - despartitoarele (ambele): `opMedianMin`;
  - polite: `opPolitaMin`; usi si clapete: `opUsaMin`; bare: `opBaraMin`; sertare: ca azi.
- Manopera B: automat, din costul fiecarei piese (procentele pe categorii, ca azi).
- Cantul: muchia din fata a despartitoarelor si politelor (0,4); fronturile ca azi.
- `layoutCorp` / `layoutCabinet` intorc si zonele (`zones`: coloanele si compartimentele in mm, cu continutul), iar piesele zonelor stau la locul lor in desen si in 3D.

**Validarea** (o singura functie pura, `resolveCabinetZones`, folosita de motor, de desen si de editor):
- **Limitele de numar** (zod in `@marketplace/shared` + motor, `PricingInputError CABINET_COUNT_TOO_LARGE`, ca `MAX_CABINET_COUNT`, acelasi cod): 10 coloane, 10 compartimente pe coloana, `count` pe tip (sertare 10, polite 20, bare 3, pantofi 10), cel mult 50 de usi / sertare / polite pe corp in total.
- **Geometria** (avertizari, nu exceptii):
  - suma latimilor si a inaltimilor blocate trebuie sa incapa, cu despartitoarele;
  - o coloana are minim 150 mm liberi, un compartiment minim 100 mm.
  - Daca nu incap, interiorul si fronturile nu intra in pret: avertizarea „Zonele corpului nu încap … — interiorul și fronturile NU au fost incluse în preț”. Carcasa ramane in pret.
- **Pe compartiment** (avertizari):
  - sertare sub minimul motorului → sertarele compartimentului nu intra in pret;
  - bara: adancime sub 550 mm, sau sub 800 mm de inaltime pe bara (ca in configurator);
  - polite mai late de 900 mm;
  - usi mai late de 600 mm (ca azi);
  - `joinAbove` fara usa deasupra → usa proprie.

**2. Impactul**
- Motorul: ramura noua in `calculeazaCorp` doar cand corpul are zone valide si forma `standard`; corpurile fara zone trec prin codul de azi, neschimbat. `layoutFromResult` aseaza piesele zonelor dupa geometria rezolvata.
- Shared: schema zod `zones` pe corp (limitele); `MAX_*` egale cu cele din motor (test).
- Backend: fara ruta noua; vederea corpului (`quoting-workspace.view.ts`) trece si zonele din layout; sabloanele curata `frontMaterialId` din zone (un sablon nu poarta materiale).
- Frontend: fila „Zone” in panoul corpului (editorul), rezumatul zonelor in lista, seria / sablonul / estimarea pe metru pastreaza zonele, vederea din browser trece zonele.
- DB: fara migrare (ciorna e JSON). Realtime, securitate, audit: nimic nou (limitele de numar protejeaza calculul pe server).

**3. Fisierele**
- `packages/pricing/src/v2/zones.ts` (modelul, rezolvarea, validarea), `engine.js` (ramura zonelor), `layout.ts`, `index.ts`; testele `v2-zones*.test.ts`.
- `packages/shared/src/quoting.schemas.ts` (+ test).
- `apps/backend/src/modules/quoting/quoting-workspace.view.ts`, `quoting-templates.clean.ts` (+ teste).
- Frontend: `quoting/_components/zone-editor.tsx` (nou), `side-panel.tsx`, `cabinet-list.tsx`, `lib/quoting/zones.ts` (presetari, rezumat, editari), `workspace-model.ts`, `series-templates.ts`, `price-local.ts`, `types.ts`, `messages/ro.json` + `en.json`.

**4–7. Codul, Prisma, DTO-uri, componente:** in commit; Prisma neschimbat.

**8. Planul de test manual**
1. Proiect nou, corp „Dulap” 1800 × 2400 × 600, fila „Zone”, presetarea „Dulap 3 coloane: haine · polițe · sertare”: desenul arata 3 coloane; lista arata „3 coloane: haine · polițe · 4 sertare”; pretul include 2 despartitoare verticale, bara, politele, 4 sertare cu glisiere si usile.
2. Trag de separatorul dintre coloane (mouse si sageti): latimea se schimba, pretul se recalculeaza; scriu 700 in latimea coloanei: se blocheaza.
3. Pun 7 sertare intr-un compartiment de 600 mm: avertizarea spune ca sertarele nu intra in pret.
4. Usa de sus PAL, sertarele de jos MDF (materialul pe compartiment): „Ce intră” arata fronturile pe doua materiale.
5. „Fără zone”: corpul revine la campurile de azi, cu pretul de azi.
6. La 1366 × 650, dulapul cu 3 coloane se editeaza fara derulare in panou; tot editorul merge doar cu tastatura.
7. Ca angajat obisnuit (costurile oprite): editorul merge, pretul vine de pe server; nu apar lei de manopera.

**9. Checklistul de acceptare**
- [x] dulapul cu coloane diferite = un corp, cu piese, feronerie si manopera corecte (3–5 exemple de test, fara date reale)
- [x] corpurile fara zone: aceleasi preturi (paritate + aur neschimbate); o zona egala cu forma de azi = acelasi pret
- [x] validarea: sume, minime, limite → avertizari clare
- [x] editorul: impartire, continut, tras de separatoare, cote, presetari, tastatura, RO + EN, fara derulare la 1366 × 650
- [x] lista, sabloanele si seria pastreaza zonele (estimarea pe metru nu are zone: vezi „Unde s-a ajuns”)
- [x] suita completa; revizia fara nimic mediu sau grav

**10. DECIZIE NECESARA** (mici, neblocante)
- Suportii barei de haine ca articol separat in catalog (azi bara din catalog e „cu suporti”). Propunere: raman in bara; un rol nou (`HANGING_RAIL_SUPPORT`) doar daca PO il cere.
- Raftul de pantofi ca accesoriu cumparat (gratar metalic) in loc de polite din placa. Propunere: polite din placa acum; un rol nou mai tarziu, la cerere.

**Unde s-a ajuns (2026-12-13)**
- Motorul: ramura zonelor in `calculeazaCorp`, cu 5 exemple de test scrise de mana (dulap 3 coloane, comoda 2 × 4 sertare, biblioteca cu usa comuna, pantofar cu clapeta si material pe compartiment, dulap glisant) si paritatea pe 6 corpuri × 5 variante (v1 / v2, pe corp / pe operatii, A / B): o zona egala cu forma de azi da acelasi pret, la ban. Paritatea si testele de aur vechi neschimbate.
- Abateri mici fata de text, toate aliniate cu configuratorul sau cu codul existent:
  - limitele de numar folosesc codul existent `CABINET_COUNT_TOO_LARGE` (nu un cod nou), deci fara chei noi in `ERROR_CODES` si in `apiErrors`;
  - textele editorului stau sub `Quoting.cabinetZones` (`Quoting.zones` exista deja pentru grupele listei);
  - „Fără zone” readuce bucatile implicite ale tipului (ca un corp nou), nu campurile de dinainte de pornirea zonelor (acelea se golesc la pornire, ca pretul sa vina doar din zone);
  - estimarea pe metru (2a) compune corpuri tipice fara zone, deci nu are zone de pastrat; seria din corpul deschis (acelasi tip) si sabloanele le pastreaza.
- Verificat in browser (Chrome headless pe GTX 1070, 1366 × 650, baza locala cu catalogul sintetic anonimizat): dulap 1800 × 2400 × 600, presetarea „Dulap 3 coloane”, tastatura si tragerea separatorului; nicio derulare in panou pe fila „Zone” (proprietar si angajat); proprietarul (calcul in browser) si angajatul obisnuit fara costuri (calcul pe server) vad acelasi pret; angajatul vede orele fara lei; lista si panoul in RO si EN.

- Revizia independenta (Workflow: 4 zone + un sceptic pe fiecare problema, apoi cinci revizii restranse ale reparatiilor): 16 probleme medii confirmate si reparate, fiecare cu test (glisierele pe tipurile fara sertare cand zonele au sertare, usa / clapeta fara fronturi sau in spatele glisantelor cu avertizare, minimul 1 la bara si pantofi in motor, schema si editor, limita de 50 respectata de editor, „Fără zone” si schimbarea tipului si seria cu optiunile golite / refacute, pornirea din corpul de azi cu aceleasi usi, sertare, polite si bare ca motorul, cu un test pe toate tipurile standard la 4 latimi, in afara abaterilor stiute din `docs/19`, si un test ca zonele de pornire se rezolva mereu, si cu campurile schimbate de om; glisantele cu o coloana pe usa; usile doar jos si cu sertare). Verificarea in browser de mai sus a fost facuta inainte de aceste reparatii; schimbarile de dupa (campurile de cota ale ultimului compartiment, tipurile oferite, butoanele de impartire) sunt acoperite de teste, nu si in browser. Cele mici ramase in `docs/19` „Probleme cunoscute dupa OR-Z”.

**11. `CHANGELOG.md`:** scris la inchidere.

---

## Sprint OR-P — piesele fara corp in ofertare: pat, masa, banca, taburet, oglinda, canapea, fotoliu, lavoar (D-OR-32, D-OR-23)

Data: 2026-12-13. Sursa: D-OR-32 si D-OR-23 (`docs/07`), cu cuvintele PO: „Pai cred ca putem sa le adaugam in aplicatia de ofertare si pe acestea, incat sa le fie cat mai bine si usor firmelor”. Depinde de OR-4, PL-1 si OR-Z (comis `c46815f`). Il foloseste importul din OR-5a.

**Inainte de cod: modulele, tabelele, presupunerile**
- Module: `packages/pricing` (tipuri, motor, retete, roluri, desen), `packages/shared` (schema ciornei, grupa de catalog, driverele retetelor), backend `quoting` (vederea, documentele, catalogul), frontend (spatiul de lucru si pagina catalogului).
- Tabele: `catalog_roles` (randuri noi) si enumul `catalog_item_group` (valoarea `PRODUCT`). Ciorna e JSON: fara coloane noi.
- Presupuneri (ajustari mici fata de propunerea de pornire, notate aici):
  1. Piesele sunt **randuri in `corpuri`**, ca biroul de azi (forma `masa`), cu tipuri noi in registrul motorului si forme noi. Asa primesc fara cod nou lista, cantitatea, camera, prezentarea, PDF-ul, versiunile si sabloanele. Nu sunt linii `extra`.
  2. Produsele cumparate (canapea, fotoliu, lavoar, taburet tapitat, „produs din catalog”) sunt articole ale firmei in grupa noua de catalog **`PRODUCT`** („Produse”), cu pret pe bucata.
     - Pretul lor ia **adaosul pe materiale**, ca liniile extra de azi; nu exista o regula noua de adaos.
     - Nu au manopera A sau B. Montajul optional = ore × tariful de manopera (la fel sub A si sub B), cu adaosul pe manopera.
  3. Articolele de proba pentru rolurile noi (picioare, lamele, somiera, mecanism de lada, sticla oglinda, prindere oglinda, produse) stau in catalogul **sintetic** anonimizat al testelor (D-OR-5). Nu le scrie o migratie in catalogul comun de productie: acolo le adauga Admin din pagina catalogului comun (pe lista PO: „preturile reale din catalogul comun”).
  4. „Blocheaza trimiterea”: trimiterea catre client vine in OR-6. Pana atunci:
     - inghetarea versiunii merge, dar versiunea poarta lista `deCompletat`;
     - spatiul de lucru arata avertizarea blocanta;
     - **oferta PDF pentru client a unei astfel de versiuni se refuza** (`QUOTING_PRICE_TO_COMPLETE`); celelalte documente (debitarea, necesarul) merg;
     - OR-6 citeste aceeasi lista si refuza trimiterea.
  5. Studio 3D nu are oglinda, lavoar sau taburet din lemn ca piese; are BED, TABLE, BENCH, SOFA, ARMCHAIR, OTTOMAN. Dimensiunile de pornire vin din configurator unde exista; pentru oglinda, lavoar si taburetul din lemn le-am ales aici.

**1. Obiectivul**
- O firma adauga din lista (grupa noua **„Mobilier”**) un pat, o masa, o banca, un taburet sau o oglinda. Motorul le calculeaza din placi: dimensiuni, materialul corpului (si al fronturilor, la sertarele patului), cant, feronerie din retete, manopera A si B.
- Adauga o canapea, un fotoliu, un lavoar, un taburet tapitat sau orice „produs din catalog”. Pretul vine din catalogul firmei, pe bucata; montajul e optional.
- Un produs fara pret in catalog apare cu **„preț de completat”** (0 lei, cu avertizare). O versiune inghetata cu asa ceva nu poate fi trimisa clientului pana nu se completeaza pretul si se ingheata o versiune noua.
- **Preturile corpurilor existente nu se schimba.** Paritatea si testele de aur raman neschimbate, iar un test verifica ca aceeasi camera, cu si fara un pat si o canapea, da aceleasi linii pentru corpuri si pentru camera.

**Tipurile noi** (registrul `packages/pricing/src/v2/furniture-types.ts`, alaturi de cele 43 generate; datele generate raman neatinse):

| id | Nume | Forma | Camera | L × H × A (mm) | Pornire |
|---|---|---|---|---|---|
| `mob_pat` | Pat | `pat` | dormitor | 1730 × 1000 × 2200 | configurator BED (saltea 160, cadru 45 mm); tablie, lamele, fara lada |
| `mob_masa` | Masă | `masa_libera` | living | 1400 × 750 × 800 | configurator TABLE (DINING, RECTANGULAR); rama, 4 picioare |
| `mob_banca` | Bancă | `banca` | hol | 1200 × 450 × 400 | configurator BENCH (SIMPLE) |
| `mob_taburet` | Taburet din lemn | `taburet` | living | 400 × 450 × 400 | ales aici; rama, 4 picioare |
| `mob_oglinda` | Oglindă | `oglinda` | hol | 600 × 900 × 25 | ales aici; rama de 50 mm |
| `prod_canapea` | Canapea | `produs` | living | 2200 × 850 × 950 | configurator SOFA; rol `PRODUCT_SOFA`; montaj 0,5 h |
| `prod_fotoliu` | Fotoliu | `produs` | living | 900 × 850 × 900 | configurator ARMCHAIR; `PRODUCT_ARMCHAIR`; 0,25 h |
| `prod_taburet_tapitat` | Taburet tapițat | `produs` | living | 800 × 430 × 600 | configurator OTTOMAN; `PRODUCT_OTTOMAN`; 0,25 h |
| `prod_lavoar` | Lavoar | `produs` | baie | 600 × 150 × 450 | ales aici; `PRODUCT_WASHBASIN`; 1 h |
| `prod_catalog` | Produs din catalog | `produs` | — | 1000 × 1000 × 1000 | articolul ales din grupa „Produse”; 0,5 h |

**Campurile noi pe corp** (in ciorna, validate de zod). Valorile sunt cele din configurator, ca importul din OR-5a sa fie unu la unu:
- `piesa?`, cu cheile:
  - `depozitare`: `'NONE' | 'LIFT_UP' | 'DRAWERS'` (`bed.storage`);
  - `tablie`: boolean;
  - `baza`: `'LAMELE' | 'SOMIERA'`;
  - `tapitat`: boolean (`bed.upholstered`, `bench.upholsteredSeat`);
  - `forma`: `'RECTANGULAR' | 'ROUND' | 'EXTENDABLE'` (`table.shape`);
  - `rama`: boolean;
  - `picioare`: 3…8;
  - `stil`: `'SIMPLE' | 'WITH_STORAGE' | 'WITH_SHOE_SPACE'` (`bench.style`).
- `produsId?: string`: articolul din catalog; lipsa = articolul implicit al rolului tipului.
- `montaj?: boolean` si `oreMontaj?`: 0…24.
- Cotele:
  - latimea si adancimea = gabaritul piesei (la pat: cadrul, ca `bedFootprint`);
  - inaltimea = inaltimea piesei (la pat: varful tabliei; la banca si la masa: sezutul, respectiv blatul).

**Regulile de calcul** (motorul v2: ramuri noi in `calculeazaCorp`, inaintea formei standard; produsele intr-o functie separata):
- **Pat:**
  - 2 laterale (A × 300 mm; 350 mm cu lada sau cu sertare), capatul de la picioare, tablia (L × H) sau capatul de la cap, 2 rigle de sprijin;
  - peste 1200 mm interior: traversa centrala si 2 picioare reglabile (`LEG`);
  - baza: `BED_SLATS` (set de lamele) sau `BED_SPRING_BASE` (somiera), una sau doua dupa latime;
  - lada: fund din PFL si `BED_LIFT` (mecanismul);
  - sertare: 4, cate 2 pe fiecare latura, cu fronturile din materialul fronturilor; cutiile si glisierele ca la corpuri;
  - tapitat: avertizarea „tapițeria nu e calculată”.
- **Masa:**
  - blatul (cant pe 4 muchii), rama (2 + 2 sipci de 80 mm), picioarele din catalog (`FURNITURE_LEG`, 4 suruburi pe picior);
  - rotunda: placa si cantul se calculeaza pe dreptunghiul blatului, cu avertizare „de verificat”;
  - extensibila: mecanismul nu e inclus (avertizare).
- **Banca:**
  - sezutul, 2 laterale (ca la birou) si traversa;
  - cu lada: fata, spatele, fundul si 2 balamale pe capac;
  - cu loc de pantofi: o polita.
- **Taburet:** sezutul, rama optionala, picioarele din catalog.
- **Oglinda:** sticla oglinda la m² (`MIRROR_GLASS`, articol pe m²), prinderea (`MIRROR_MOUNT`), rama optionala (2 + 2 sipci de 50 mm) si, cand are rama, spatele din PFL.
- **Pentru toate piesele din placi:**
  - feroneria din retete, cu driverele noi `BED_BASE`, `BED_LIFT`, `FURNITURE_LEG` si `MIRROR`; imbinarile ca la corpuri;
  - cantul din muchiile fiecarei piese;
  - manopera A pe tip (`oreBaza`; orele de baza ale tipurilor noi se adauga si regulilor salvate ale firmelor, doar pentru tipurile noi) si pe operatii (asamblarea ca la birou); manopera B automat, din piese;
  - fara soclu, plinta, panouri de capat, LED sau blat (optiunile corpului nu se aplica).
- **Produsele:**
  - o linie din catalog, cu pret pe bucata, si montajul optional; fara piese, cant sau retete;
  - articol lipsa, inactiv sau fara pret → „preț de completat” (0 lei) si avertizare.
- **Rolurile noi** (in `PLATFORM_ROLES` si in `catalog_roles`):
  - HARDWARE: `FURNITURE_LEG`, `BED_SLATS`, `BED_SPRING_BASE`, `BED_LIFT`, `MIRROR_GLASS`, `MIRROR_MOUNT`;
  - PRODUCT: `PRODUCT_SOFA`, `PRODUCT_ARMCHAIR`, `PRODUCT_OTTOMAN`, `PRODUCT_WASHBASIN`;
  - fara articol implicit ales, un rol nou ia primul articol activ al rolului din catalogul firmei. Asta se aplica doar rolurilor noi; cele vechi raman cum sunt.
- **Totalurile:** costul produselor intra in costul ofertei; lista `deCompletat` (corpul si numele) intra in rezultat.
- **Documentele:**
  - necesarul: piesele din placi la placi, cant si feronerie; produsele la „elemente de comandat”, pe furnizor;
  - lista de debitare si etichetele: piesele din placi.
- **Desenul:** piesele isi stiu locul (`at`). Picioarele, sticla oglinzii si conturul produsului se deseneaza fara sa intre in pret.

**2. Impactul**
- **Motorul:** tipuri, forme, retete, roluri, `liniiProduse`, `deCompletat`; corpurile de azi trec prin acelasi cod.
- **Shared:** `piesa`, `produsId`, `montaj` si `oreMontaj` pe corp; grupa `PRODUCT`; driverele noi.
- **Backend:**
  - doua migratii (valoarea de enum; rolurile);
  - vederea: grupa „Mobilier”, linia produsului fara pret pentru angajatul fara costuri, `deCompletat`;
  - PDF-ul ofertei refuzat pentru o versiune cu pret de completat (cod nou `QUOTING_PRICE_TO_COMPLETE`).
- **Frontend:** grupa „Mobilier”, alegerea tipului, editorul piesei / produsului in panou, eticheta, avertizarea la inghetare, grupa „Produse” in catalog; RO + EN.
- **DB:** enumul si randurile din `catalog_roles`.
- **Realtime:** nimic nou.
- **Securitate:** pretul produsului e un cost, deci e ascuns angajatului fara `QUOTING_COSTS_VIEW`, inclusiv in raspunsurile din retea.
- **Audit:** ca azi.

**3. Fisierele:** in commit (lista e in CHANGELOG).

**4–7. Codul, DTO-urile, componentele:** in commit. Prisma: doua migratii.

**8. Planul de test manual**
1. Proiect nou, „Adaugă” → grupa „Mobilier” → Pat:
   - lista arata grupa „Mobilier” cu patul;
   - desenul arata cadrul si tablia;
   - pretul include placa, cantul si lamelele.
2. Patul cu lada, apoi cu sertare: apare mecanismul, apoi 4 fronturi si glisierele.
3. Masa 1800 × 900 cu 4 picioare din catalog; varianta rotunda da avertizarea „de verificat”.
4. Canapea fara pret in catalog:
   - apare „preț de completat”, cu avertizare;
   - la inghetarea versiunii apare avertizarea blocanta, iar PDF-ul ofertei e refuzat;
   - dupa ce completezi pretul si ingheti o versiune noua, PDF-ul merge.
5. Lista de debitare cuprinde patul; necesarul cuprinde canapeaua la elementele de comandat.
6. Angajatul fara costuri vede pretul de vanzare al canapelei, nu pretul de catalog.
7. Textele in RO si EN.

**9. Checklistul de acceptare**
- [x] pat, masa, banca, taburet, oglinda calculate din placi (exemple de test, fara date reale)
- [x] canapea, fotoliu, lavoar, taburet tapitat, produs din catalog: pret pe bucata, montaj optional
- [x] pret lipsa → „preț de completat”; PDF-ul versiunii refuzat pana la o versiune completa
- [x] preturile corpurilor existente neschimbate (paritatea, aurul, testul cu si fara piese)
- [x] documentele: debitarea si necesarul includ piesele; produsele apar in necesar
- [x] prezentarea si PDF-ul: linii normale (produsul fara pret: „preț de completat”, nu 0 lei; pagina HTML a ofertei testata, PDF-ul real neverificat local)
- [x] RO + EN; suita completa; revizia fara nimic mediu sau grav

**10. DECIZIE NECESARA** (mici, neblocante)
- Adaosul produselor cumparate = adaosul pe materiale, ca la liniile extra. Un adaos separat pentru „produse revandute” ar cere o regula noua. Propunere: doar daca il cere PO.
- Tapiteria patului si a bancii nu se calculeaza (avertizare). Propunere: se adauga ca produs sau ca linie extra.
- PDF-ul ofertei refuzat pentru o versiune cu „preț de completat”: asa am tradus aici „blocheaza trimiterea”, pana la OR-6.

**Abateri mici (notate la implementare)**
- Montajul produsului: orele × tariful de manopera (acelasi la A si B), cu adaosul pe manopera; maxim 24 h pe bucata. Montajul pe corp / pe metru liniar / procentual al regulilor nu se aplica produselor (nu sunt corpuri montate); la procent, reducerea ofertei se imparte proportional, deci o reducere fixa in lei muta o parte din ea pe produs (montajul corpurilor creste putin).
- Un articol in EUR fara curs valid, inactiv sau cu pret 0 = „preț de completat” (nu „calculat cu 0” in tacere).
- Avertizarea produsului nu are suma in text, ca angajatul fara costuri sa o vada (filtrul avertizarilor cu bani).
- Sabloanele pastreaza optiunile piesei si montajul, nu si produsul ales (articolul e al catalogului de azi).

**11. `CHANGELOG.md`:** scris la inchidere.

---

## Sprint OR-5a — piesele 3D ale clientului in oferta firmei, in doi pasi (import determinist, fara AI)

Stare: **LIVRAT** (2026-12-13; rescrisa la inceputul sprintului, dupa hotararile PO din 2026-12-12; ce s-a schimbat la revizie e in `docs/19` §3.8.1, §6.4–§6.6 si „Probleme cunoscute dupa OR-5a”). Inlocuieste varianta „dintr-un clic” din propunerea de la 2026-12-11. Preia din OR-5 importul fara AI (partea `config3d` si Studio 3D).

**Ce s-a schimbat fata de propunere (hotararile PO):**
- **D-OR-19 (b), in doi pasi** — in locul variantei (a) „un clic + rezumat”: pasul 1 arata lista cu ce s-ar adauga (pret, semnele „de verificat” si „alege”); firma bifeaza; pasul 2, „Adauga”, scrie in proiect. Importul se poate anula dupa aceea.
- **D-OR-22 / D-OR-31, un corp cu zone** — in locul impartirii in corpuri dupa coloane (varianta a): fiecare piesa cu coloane devine **un singur corp cu zonele ei**, unu la unu cu `config.ts` (coloane → coloane, zone → compartimente, metri × 1000 = mm). Nu mai exista semnul „impartit in N corpuri”, impartirea politelor pe compartimentele motorului sau `inaltimeUsi` pentru sertare.
- **D-OR-23 / D-OR-32, tipuri in ofertare** — in locul liniilor extra la 0 lei: patul, masa, banca devin `mob_pat`, `mob_masa`, `mob_banca` (calculate din placi); canapeaua, fotoliul, taburetul tapitat si lavoarul devin produse (`prod_*`) cu produsul de ales din catalogul firmei („alege”). Linia extra nu primeste `sursa`.
- **D-OR-24 (a)** — firma fara unealta (Silver) vede butonul inactiv, cu „Disponibil cu {plan}” (`cheapestPlanWithFeature` din PL-1, numele planului din Admin). Fara previzualizare gratuita (varianta c respinsa).
- **D-OR-25 / D-OR-33** — bucatariile nu se deseneaza inca in Studio 3D (sprintul PL-4), dar importul accepta de acum **formatul unei bucatarii 3D** (schema `kitchen3d` din `packages/shared`), testat cu date de proba. PL-4 scrie doar datele; importul nu se schimba.

**Obiectiv**
- Pe fisa de lucru a unei cereri preluate, butonul „Adaugă în ofertă piesele clientului (N)” deschide pasul 1; „Adaugă” pune piesele bifate in proiectul de ofertare al preluarii, cu pretul calculat pe loc din catalogul firmei.
- Maparea e determinista, fara AI: aceeasi cerere da mereu aceleasi corpuri (aceleasi id-uri).
- Ce clientul nu alege (decorul, feroneria, soclul) vine din implicitele firmei, marcat „de verificat” sau „alege”.
- Al doilea import nu dubleaza corpurile; o piesa schimbata de client dupa import primeste un semn.

**Module**
- `packages/shared`: `quoting-import.ts` — maparea pura (piesa 3D → corpuri ale ciornei, bucataria 3D → corpuri pe pereti), schema `kitchen3d`, semnele, amprenta sursei; tipurile raspunsurilor.
- Backend `quoting`: `QuotingImportService` + `QuotingImportController` (rutele de mai jos); citeste cererea doar prin `QuotesService.getClaimContext` (vederea fisei de lucru: mascarea, preluarile limitate).
- Frontend: fisa de lucru `marketplace/claims/[claimSlotId]` (butonul si dialogul in doi pasi), spatiul de lucru `quoting/[projectId]` (semnele pe corp, „Anulează importul”, piesa schimbata).

**Tabele**
- `quoting_import_sources` (nou): `id`, `project_id`, `source_key` (unic pe proiect), `request_version`, `fingerprint`, `batch_id`, `status` (`ADDED` / `REMOVED`), `cabinet_ids` (text[]), `created_at`, `updated_at`.
- `quoting_projects`: index unic partial pe `claim_slot_id` pentru proiectele nesterse — un singur proiect viu pe loc de preluare (presupunerea 1 din propunere, confirmata: nimic nu scria inca `claim_slot_id`).

**Presupuneri**
1. Sursa = camera cererii `PIECE_<tip>` cu `answers.config3d` valid, plus camera `KITCHEN` cu `answers.kitchen3d` (formatul D-OR-33). Cheia = `room:<requestRoomId>` (id-ul camerei ramane la editarea cererii: `writeRooms` pastreaza `sourceLocalId`). Scenele Studio (`requestEntryIds`) dau doar gruparea pe camere de ofertare si numele lor; scenele vechi fara legatura nu dau piese (ar dubla camerele cererii).
2. Importul doar cu un loc de preluare al firmei in `ACTIVE` sau `OFFER_SENT`; altfel 403 `QUOTING_REQUEST_NOT_CLAIMED`. La preluare limitata (REDACTED / TOMBSTONE) nu se citeste si nu se scrie nimic.
3. **Inaltimea:** carcasa = inaltimea totala a clientului minus soclul firmei (`plinthHeightMm`, la bucatarie `plinthHeightKitchenMm`) la piesele pe soclu / picioare; semn „de verificat” cand soclul firmei difera de al clientului (6 cm soclu, 12 cm picioare).
4. **Adancimea:** carcasa = adancimea clientului (in configurator lateralele au adancimea piesei; frontul sta in fata).
5. Piesele fara `config3d` (ajutor la proiectare) nu se importa.
6. Cererea schimbata dupa import: nimic nu se rescrie singur (`docs/19` §6.4); piesa primeste semnul „s-a schimbat în cerere”, iar firma o poate actualiza din pasul 1 (decorul, materialele si produsul alese de firma raman).

**Livrabile**
1. **Butonul** pe fisa de lucru, in fila Oferta (deasupra `OfferBuilder`) si in fila Proiect: „Adaugă în ofertă piesele clientului (N)”. Fara unealta: inactiv, cu „Disponibil cu {plan}”; in doar citire sau fara `QUOTING_USE`: inactiv, cu motivul lui.
2. **Rutele** (garzile `/quoting`: `QUOTING_TOOL` scriere, `QUOTING_USE`; limite pe membru):
   - `POST /quoting/claims/:claimSlotId/import-preview` — pasul 1: piesele, starea fiecareia (noua, deja in oferta, scoasa de firma, schimbata in cerere, nu se poate adauga automat), corpurile propuse cu semnele, pretul de vanzare pe piesa si total (din `salesOfferView`, fara costuri), versiunea cererii si amprenta fiecarei piese. Nu scrie nimic.
   - `POST /quoting/claims/:claimSlotId/import` cu `Idempotency-Key` — pasul 2 `{keys, fingerprints}`: serverul refoloseste maparea (nu primeste corpuri de la client); 409 `QUOTING_IMPORT_SOURCE_CHANGED` daca o piesa s-a schimbat intre pasi; gaseste sau creeaza proiectul preluarii (`requestId`, `claimSlotId`, `sourceRequestVersion`); o singura tranzactie; creste `draftRevision`; intoarce proiectul, lotul si sumarul.
   - `POST /quoting/projects/:id/import/:batchId/undo` — scoate din ciorna corpurile lotului (si camerele ramase goale create de el); sursele trec in `REMOVED`.
   - `GET /quoting/projects/:id/request-sources` — starea surselor proiectului pentru semnele din spatiul de lucru.
3. **Maparea** (functie pura in `packages/shared`, teste de aur):
   - piesele cu coloane (dulap, biblioteca, comoda TV, pantofar, comoda, noptiera, bufet, corp suspendat) → un corp cu `zones`; `usi` / `sertare` / `polite` = 0 si `bara` = false scrise explicit; latimile si inaltimile blocate trec in mm (cel putin o coloana si un compartiment pe coloana raman libere, ca soclul firmei sa nu rupa zonele); `doorLeaves` explicit (2 peste 650 mm, ca in configurator); dulapul glisant → `dor_dulap_glisant` (usile din compartimente devin deschise);
   - deschiderea: `PUSH` → `push`; `HANDLE` → `balamale` + semn „mânerul firmei”; pistoanele cerute → semn;
   - soclul: picioare → `picioare`, soclu → `plinta`, fara (suspendat, birou) → `fara`;
   - frontul: categoria din raspunsul `material`; implicitul firmei din aceeasi grupa → folosit, cu „de verificat” (decorul); altfel „alege”; „recomandarea firmei” → implicitul, „de verificat”; culoarea din 3D doar ca nota;
   - patul, masa, banca → `mob_*` cu `piesa` (depozitarea, forma, stilul); canapeaua, fotoliul, taburetul tapitat, lavoarul → `prod_*` cu produsul „alege”;
   - biroul → `bir_birou` + cate un `bir_corp_sertare` cu zone pe casetiera; lavoarul → masca (`bai_masca` / `bai_masca_suspendata`) + `prod_lavoar` pe cuva; holul → `hol_pantofar` + `hol_cuier` (+ `mob_oglinda`); toate „de verificat”;
   - bucataria 3D (`kitchen3d`): corpurile jos / sus / coloane pe pereti, coltul, electrocasnicele → tipurile `buc_*`, cu pozitia (perete, ordine, cota de la stanga, inaltimea de montaj) in `sursa.pozitie`;
   - peste limitele zonelor (`MAX_ZONE_TOTAL` 50) → piesa „nu se poate adăuga automat”, fara sa opreasca restul.
4. **Ciorna:** `sursa` pe corp (`cheie`, `lot`, `parte`, `semne`, `pozitie`), validata; nu se copiaza la dublare, serie, sablon. Camerele de ofertare: una pe scena Studio (numele cum il vede membrul) plus „Piese din cerere”, cu tipul dedus din piese.
5. **Spatiul de lucru:** semnele pe randul corpului („de verificat”, „alege”, „s-a schimbat în cerere”), „Am verificat”, „Anulează importul”.

**Impact**
- **Backend:** serviciu si controler noi, o migratie, schema ciornei (`sursa`), codul `QUOTING_IMPORT_SOURCE_CHANGED`.
- **Frontend:** fisa de lucru, spatiul de lucru, textele RO + EN.
- **Securitate si confidentialitate:** nicio data de contact in proiect (`client*` goale); textele (numele scenelor si pieselor) exact cum le vede membrul; fara costuri pentru cine nu are `QUOTING_COSTS_VIEW` (doar vanzarea); `@Audit` fara continut.
- **Bani:** niciun efect asupra creditelor, marimii S/M/L sau termenului; pretul ramane al firmei. Preturile corpurilor existente nu se schimba.
- **Docs:** `docs/19` §6.2 (tabelul `config3d` si formatul `kitchen3d`), §5.1, §7.2; `docs/04`; `docs/ERROR_CODES.md`.

**Plan de test manual**
- Cerere preluata cu un dulap cu coloane diferite, un pat si o masa → pasul 1 arata 3 piese cu pret si semne → „Adaugă” → proiectul are 3 corpuri, pretul pe loc, fara date de contact.
- Al doilea import → piesele apar „deja în ofertă”, nebifate; nimic nu se dubleaza.
- Clientul schimba dulapul si republica → doar dulapul e marcat; actualizarea pastreaza decorul ales.
- „Anulează importul” → doar corpurile lotului pleaca.
- Firma Silver → butonul inactiv, „Disponibil cu Gold”.

**Checklist de acceptare**
- [ ] fara loc activ → 403 `QUOTING_REQUEST_NOT_CLAIMED`; la preluare limitata nu se scrie nimic
- [ ] dublu clic / aceeasi cheie / doua importuri simultane → un singur proiect, fara corpuri dublate
- [ ] teste de aur pe toate tipurile `PIECE3D_KINDS` (tipul, mm, zonele, semnele) si pe bucataria de proba
- [ ] zonele se rezolva in motor pentru configuratia implicita si initiala a fiecarui tip, cu soclul firmei diferit
- [ ] pretul piesei din pasul 1 = pretul corpului din proiect dupa import
- [ ] un rand sters de firma nu revine singur; „Anulează importul” sterge doar lotul
- [ ] o schimbare a clientului marcheaza doar piesa ei
- [ ] import cu proiectul deschis in alt tab → 409 `QUOTING_DRAFT_CONFLICT` acolo, fara pierderi
- [ ] angajatul fara `QUOTING_COSTS_VIEW` poate importa si nu vede lei de cost, nici in retea
- [ ] Silver: buton inactiv „Disponibil cu Gold”; rutele → 403
- [ ] RO + EN complete

**DECIZIE NECESARA:** niciuna care blocheaza. Alegeri mici, notate in `docs/19`: maparea biroului, lavoarului si holului pe mai multe corpuri; tipul camerei de ofertare dedus din piese.

---

## Sprint OR-5 — AI (schita) si importul din cererea clientului

Stare: **LIVRAT** (2026-12-13; descrierea tehnica in `docs/19` §2.2 `QuotingAiService` si „Probleme cunoscute dupa OR-5”). **Pornirea pe productie asteapta politica de confidentialitate actualizata (D-OR-13):** cheia `ANTHROPIC_API_KEY` nu se pune pe productie, iar comutatorul pozelor clientului ramane oprit, pana atunci.

Presupuneri luate in sprint (fara decizie noua in `docs/07`):
- propunerea AI nu se salveaza pe server; ramane in dialog si revine la „Adauga” semnata (HMAC, 24 h), ca sa nu pastram raspunsul brut;
- mentiunile firmei castiga peste ce citeste modelul, pe fiecare zona pe care o numesc (cererea PO cu „fronturi PAL sus, MDF jos”);
- o citire = un apel la Claude, indiferent de numarul de schite (1–5); citirile au o limita si pe minut (6 pe membru), pe langa limita lunara;
- `Adauga` nu consuma din limita.

**Obiectiv:**
- citirea schitei pe server, cu cheia platformei si limita lunara;
- importul cererii preluate intr-un proiect, cu propunerea de corpuri.

**Module:**
- `quoting`: `QuotingAiService`, `QuotingImportService`;
- `entitlements`: consumul;
- frontend: ecranul de import si de confirmare.

**Tabele:** `ai_usage_events` si `company_feature_usage` (create in OR-3). Atasamentele `QUOTING_PROJECT`.

**Presupuneri**
- Furnizorul AI si numarul de citiri pe plan sunt hotarate (D-OR-8).
- Politica de confidentialitate numeste furnizorul inainte de pornire (D-OR-13).
- Importul se face doar cu un loc de preluare activ (importul inainte de preluare = D-OR-11, in afara acestui sprint).

**Livrabile**
1. **Citirea schitei:**
   - rezervarea citirii, apelul, validarea zod, restituirea la esec;
   - schema noua: materiale pe zone, obligatorii (categoria + id-ul din catalogul firmei, din lista trimisa ca perechi id + nume), suprascriere pe front, ordinea si legatura dintre pereti, optiunile lipsa (flacon, polita rotativa, imbinare, umpleri, tip de maner);
   - reguli explicite in prompt;
   - promptul construit din catalogul si practica firmei.
2. **Ce se pastreaza:**
   - nota, observatiile, increderea, peretele si ordinea, pe proiect si pe corp;
   - un decor necunoscut apare marcat „nu e in catalog — alege”.
3. **Confirmarea.** Nimic nu intra in proiect fara confirmarea firmei. „Adauga in oferta” e idempotent: a doua apasare nu dubleaza corpurile.
4. **Importul din cerere** (`docs/19` §6):
   - *Daca D-OR-19 = da:* `config3d` si Studio 3D intra deja din OR-5a (dintr-un clic); aici raman bucatariile si regresia pe importul OR-5a.
   - camerele, dimensiunile in mm, materialele pe zone ca **categorie**, laturile si electrocasnicele bucatariei;
   - `config3d` al pieselor ghidate ca intrare;
   - pozele ca referinte;
   - Studio 3D;
   - `source_request_version`.
   - Fara datele de contact ale clientului.
5. **Cererea schimbata dupa import:** marcaj vizibil si reimport pe camera.

**Impact**
- **Backend:** apeluri externe catre furnizorul AI; idempotenta pe citire si import.
- **Securitate si confidentialitate:**
  - textul trimis si imaginile nu se pastreaza;
  - `@Audit` fara continut;
  - pozele clientului ajung la furnizorul AI doar daca D-OR-13 o permite.
- **Realtime:** progresul citirii prin `EventBusService`.

**Plan de test manual**
- O schita cu nota „PAL sus, MDF jos” → zonele propuse corect, cu id-uri din catalogul firmei.
- Limita atinsa → mesaj clar, fara apel catre furnizor.
- Import dintr-o cerere de bucatarie preluata → camere, laturi, categorii pe zone, poze vizibile, fara date de contact.

**Checklist de acceptare**
- [x] cheia AI exista doar pe server; nu ajunge in browser sau in jurnale (clientul jurnalizeaza doar clasa erorii si statusul)
- [x] limita lunara se respecta, inclusiv la apeluri simultane; esecul furnizorului restituie citirea
- [x] raspunsul AI trece prin zod; un raspuns invalid nu atinge proiectul
- [x] a doua apasare pe „Adauga” nu dubleaza corpurile
- [x] importul cere un loc de preluare activ (403 `QUOTING_REQUEST_NOT_CLAIMED` altfel)
- [x] niciun camp de contact al clientului in proiectul importat (nici in textul trimis la AI)
- [x] o schita cu „fronturi PAL sus, MDF jos” da corpuri cu materialele corecte, fara corecturi (test de aur in mapare si pe PostgreSQL)
- [ ] Politica de confidentialitate actualizata inainte de pornirea pe productie (PO + avocat; D-OR-13)

**DECIZIE NECESARA:** D-OR-13 partea 2 (clientii din afara platformei, PO + avocat). Hotarate pe 2026-12-12: D-OR-8 (doar Claude; 10 / 50 de citiri pe luna, din Admin), D-OR-13 partea 1 (pozele clientului la AI, pornite din Admin dupa politica de confidentialitate).

---

## Sprint OR-6 — oferta ajunge la client

**Obiectiv:** o versiune inghetata pleaca drept `Quote` / `QuoteVersion` pe cererea clientului, prin regulile existente, cu descrierea pe camere, PDF-ul „Detaliu oferta” si desenele 2D ca atasamente.

**Ce s-a schimbat fata de planul initial (sprintul 09, 2026-12-13):**
- **D-OR-14 hotarata:** datele firmei nu se ascund de client. „Detaliul ofertei” are acelasi bloc cu datele firmei ca PDF-ul ofertei din platforma (`quote-pdf.service.ts`: nume, CUI, nr. Reg. Com., adresa). Datele de contact (telefonul si e-mailul din antetul documentelor) nu intra in detaliu si nici in descrierea generata: urmeaza regula de azi pana la PL-2 (D-OR-34).
- **D-OR-9 („Intai imagini, apoi 3D”):** 3D-ul vine in OR-7a (sprintul 11). Imaginile de acum sunt desenele 2D din spatiul de lucru: vederea frontala pe camere (si pe pereti, cand corpurile au peretele din import / AI), cu cote, generate pe server din rezultatul inghetat, ca atasamente PNG ale versiunii. Imaginile vin dintr-o lista de surse cu `kind` (`front_2d` acum); OR-7a adauga cadrele 3D ca o sursa noua, fara cod nou de trimitere.
- **Zonele (OR-Z) si piesele fara corp (OR-P)** apar in descriere si in detaliu (compartimentele pe coloane; patul, masa, produsele cumparate cu numele lor).

**Module:**
- `quoting/send`: `QuotingSendService`, `QuotingSendController`, modelul pur (descrierea, detaliul, desenele, impartirea pe camere);
- `quotes`: fara tabele noi; un carlig optional in tranzactia metodelor existente (`createQuote` / `reviseQuote` / `reofferModify` / `extraVersion`) care scrie legatura cu proiectul; citirea campurilor editabile pentru rolul membrului;
- frontend: ecranul de trimitere din proiect.

**Tabele:** `quoting_project_sends` (creat in OR-3), `quoting_projects.status` (`SENT`). Fara migratii.

**Presupuneri**
- Unealta nu ocoleste nicio regula a ofertelor: loc activ, cerere deschisa, `EMPLOYEE_MANAGED` nu poate, permisiuni pe campuri, cel mult 3 versiuni, `revise` / `reoffer` / `extra` doar in conditiile lor. Trimiterea cheama metodele `QuotesService`; erorile lor ajung neschimbate pe ecran.
- `reoffer` doar pe oferta expirata (docs/19 §7.1; codul ofertelor l-ar permite si pe `SENT`, unealta e mai stricta).
- Doar citire (abonament expirat sau plan fara unealta, D-OR-16 / D-OR-27): trimiterea e `WRITE`, deci refuzata; ecranul spune de ce.
- Pretul nu se scrie pe ecran: vine din versiunea inghetata, in regimul de TVA si moneda alese. Firma neplatitoare de TVA (`Company.isVatPayer = false`) trimite doar `net_total` cu `NOT_VAT_PAYER`.
- Cota TVA a ofertei e cea a platformei (`vat_rate`, inghetata de `QuotesService`). Daca difera de cota din regulile firmei (cea din versiune), regimurile cu TVA se refuza cu motivul pe ecran (pretul si eticheta „include TVA x %” s-ar contrazice).
- Garantia nu exista in regulile documentului: se completeaza pe ecran (precompletata din varianta precedenta a ofertei). Proiectarea cu plata (cererea cu `includesPaidDesign`) cere pe ecran onorariul si ce include, ca in formularul de azi.
- O versiune inghetata se trimite o singura data (`quoting_project_sends.project_version_id` unic); pentru alta varianta se ingheata alta versiune.

**Livrabile**
1. **`GET /quoting/projects/:id/versions/:versionNo/send-options`:** calea posibila (create / revise / reoffer / extra / niciuna), cu motivul pe ecran; campurile precompletate; regimurile de TVA permise; impartirea pe camere (sau motivul lipsei); imaginile disponibile (cu previzualizare SVG).
2. **Completarea campurilor** (`docs/19` §7.2):
   - pretul dupa regimul de TVA (`NOT_VAT_PAYER` la firma neplatitoare);
   - moneda cu cursul inghetat in versiune;
   - `roomPrices` doar daca toate corpurile sunt legate de camere ale cererii si fiecare camera a cererii are o parte > 0;
   - termenul din manopera A (zilele livrarii din rezultat);
   - transport si montaj (adevarat cand linia e > 0);
   - valabilitatea din reguli;
   - descrierea generata si editabila (≤ 5000, fara suruburi, fara costuri).
3. **PDF-ul „Detaliu oferta”** din versiune + desenele 2D, ca atasamente `QUOTE_VERSION` (≤ 5 impreuna: PDF-ul + cel mult 4 imagini).
4. **`POST /quoting/projects/:id/versions/:versionNo/send`** (cheie de idempotenta): in aceeasi tranzactie cu varianta ofertei se scrie `quoting_project_sends` si proiectul trece in `SENT`; notificarile existente ale ofertelor, neschimbate. Raspunsul e oferta (`QuoteDto`).
5. **Ecranul de trimitere** in proiect, RO + EN.

**Impact**
- **Backend:** apeluri catre `QuotesService`; idempotenta pe trimitere (raspunsul ofertei pastrat in aceeasi tranzactie).
- **Securitate:** fara costuri, adaosuri, lei de manopera sau cantitati de suruburi catre client; fara date de contact ale firmei in fisiere sau in descrierea generata.
- **Audit:** `QUOTING_PROJECT_SENT`.

**Plan de test manual**
- Firma preia o cerere, importa, calculeaza, ingheata si trimite → clientul vede oferta cu pretul, descrierea, PDF-ul si desenele.
- Clientul cere o modificare → firma poate trimite o versiune noua (`revise`). Fara cerere de modificare → ecranul explica de ce nu se poate.
- Firma neplatitoare de TVA → `NOT_VAT_PAYER`, pret fara TVA.

**Checklist de acceptare**
- [x] nicio cale de trimitere in afara regulilor `QuotesService` (teste pe fiecare cale: create / revise / reoffer / extra / niciuna, cu motivul)
- [x] pretul trimis e egal cu totalul versiunii inghetate, in regimul de TVA ales
- [x] suma `roomPrices` = pretul, la ban; lipseste cand legatura camerelor nu e completa
- [x] descrierea generata si PDF-ul nu contin date de contact ale firmei (blocul firmei = cel din PDF-ul platformei), nici costuri, adaosuri, lei de manopera sau suruburi
- [x] zonele si piesele fara corp apar in descriere si in detaliu
- [x] a doua trimitere cu aceeasi cheie nu creeaza o a doua versiune; aceeasi versiune nu se trimite de doua ori
- [x] doar citire si `EMPLOYEE_MANAGED`: nu se poate trimite
- [x] desenele sunt o lista de surse (`front_2d`), pregatita pentru cadrele 3D din OR-7a

**DECIZIE NECESARA:** niciuna blocanta. D-OR-9 si D-OR-14 hotarate pe 2026-12-12. Mica (jurnal): garantia pe ecran, nu in reguli.

---

## Sprint PL-2 — datele clientului ascunse in perioada de gratie; „Vezi datele acum” (D-OR-34, D-OR-14)

Scrisa la inceputul sprintului 10 (2026-12-13), dupa contractul `sprint-delivery`.

**Obiectiv:** cat timp firma poate renunta gratuit la o preluare, nu poate afla datele de contact ale clientului pe nicio cale. Firma poate alege „Vezi datele acum”: vede imediat datele si pierde renuntarea gratuita. La finalul gratiei datele apar singure. Din acelasi moment clientul primeste datele de contact ale firmei.

**Raspunsurile de la inceput (date de orchestrator din cuvintele PO din D-OR-14; aplicat dupa cuvintele PO, de confirmat):**
1. Datele de contact ale firmei (persoana responsabila: nume, e-mail, telefon) ajung la client in acelasi moment in care firma vede datele clientului: la finalul gratiei sau la „Vezi datele acum” („toate informatiile devin valabile pentru ambele parti”). Numele firmei, CUI-ul, nr. Reg. Com. si adresa nu se ascund de client deloc (D-OR-14).
2. `AFTER_GRACE` devine valoarea implicita a platformei (`SETTING_DEFAULTS` + seed). Seed-ul nu suprascrie o valoare existenta (`update: {}`): pe productie pasul se face din Admin (Setari → Contact → „Cand vede firma datele clientului” = „Dupa primele 30 de minute”). Daca productia nu are randul, implicitul din cod se aplica la lansare.

**Regula unica (predicatul „date ascunse in gratie”)** — o singura functie pura, langa `resolveClaimContextAccess`, folosita de fisa de lucru, chat, oferte, clarificari, liste, PDF-uri, retragere, previzualizarea retragerii, cardul „Cine vede cererea” si datele firmei catre client. Datele clientului sunt ascunse firmei cand TOATE sunt adevarate:
- politica e `AFTER_GRACE`;
- preluarea e deschisa (`ACTIVE` / `OFFER_SENT`) si cererea nu e decontata (fara oferta acceptata; status in afara `REQUEST_SETTLED_STATUSES`) — o oferta acceptata in primele 30 de minute inchide renuntarea, deci datele apar;
- `now < claim_slots.created_at + VOLUNTARY_WITHDRAWAL_GRACE_MS`;
- `claim_slots.client_data_revealed_at` e gol.

Gratia gratuita a retragerii (`withinGrace`) = aceeasi fereastra, oprita la `client_data_revealed_at`. Fereastra in care un membru obisnuit isi poate retrage singur preluarea (`mayWithdraw`, Î18) ramane pe ceasul de perete de 30 de minute: e o regula de permisiune, nu de gratuitate (dupa „Vezi datele acum”, retragerea lui are penalizare).

**Ce vede firma in gratie: nu mai mult decat vedea in piata inainte de preluare (D-OR-11).**
- fisa de lucru: fara nume, contacte, adresa exacta; textele libere mascate (exista deja la `AFTER_GRACE`);
- atasamentele cererii si pozele: aceleasi fisiere ca in piata, cu nume neutre (`attachment-N.ext`);
- chat: numele clientului inlocuit cu „Client”, textul mesajelor clientului mascat (`maskFreeText`), atasamentele cu nume neutre, previzualizarea ultimului mesaj si titlul cererii mascate in lista; mesajul de sistem cu cererea de modificare mascat la citire;
- clarificari: raspunsul clientului mascat;
- oferte (`getQuoteForCompany`, `listQuotesForCompany`, fisa): raspunsul clientului la invitatia de consultatie mascat, adresa consultatiei scoasa;
- titlul cererii mascat in lista preluarilor si pe tabloul firmei;
- ce nu se poate retrage dupa trimitere (e-mailuri, notificari salvate, titlul adaugat de outbox, PDF-ul ofertei, PDF-ul „Detaliu oferta”): titlul se mascheaza cand se creeaza, daca in acel moment datele sunt ascunse;
- ofertarea: importul si AI-ul trec deja prin fisa (`getClaimContext`); raman pe textul mascat.
Masca se aplica la citire, dupa acces; textul stocat ramane al clientului, deci dupa gratie apare singur.

**„Vezi datele acum”**
- `POST /claims/:claimSlotId/reveal-client-data` (fara corp). Pot apasa: proprietarul, managerul si membrul care a preluat sau caruia i s-a atribuit preluarea (aceiasi ca la retragere; `EMPLOYEE_MANAGED` neatribuit nu).
- In tranzactia `claim` cu `SELECT … FROM requests … FOR UPDATE` (acelasi lacat ca retragerea), slotul se reciteste: deschis, nedecontat, fara retragere in asteptare, in gratie, inca neales → `updateMany … WHERE client_data_revealed_at IS NULL` cu ora si membrul.
- Politica `ON_CLAIM` → 409 `CLIENT_DATA_REVEAL_NOT_AVAILABLE` (firma nu-si pierde gratia degeaba); butonul nu apare. Deja ales sau gratia trecuta → 200, fara schimbare.
- Raspunsul nu contine date ale clientului: ecranul reincarca fisa.
- Audit: `CLAIM_CLIENT_DATA_REVEALED` (`claim_slot`, membrul, ora in `after`). Fara eveniment de domeniu: fisa membrului care a ales se reincarca prin mutatie (si chatul); ceilalti vad schimbarea la urmatoarea citire (docs/19, Probleme cunoscute dupa PL-2, 2).
- Retragerea voluntara recalculeaza gratia sub acelasi lacat; daca s-a schimbat fata de ce a vazut firma → 409 `WITHDRAWAL_OUTCOME_CHANGED`, fara efecte. Cursa „vezi acum” + „renunt” nu poate da niciodata ambele: rambursare si date vazute.
- Confirmarea pe ecran: „Vezi datele clientului acum? Renunti la retragerea gratuita: daca renunti mai tarziu la preluare, creditele nu se mai returneaza si primesti puncte de penalizare.”

**La finalul gratiei:** fara job; accesul se calculeaza la fiecare citire. Ecranul isi reincarca fisa la `clientVisibleFrom`.

**Clientul (regula e1-1 actualizata):** cardul „Cine vede cererea” arata, pentru fiecare firma care a trecut de gratie sau a ales „Vezi datele acum”, persoana responsabila (nume, e-mail, telefon), dupa aceeasi alegere ca `resolveClientContact`. Dupa acceptare, panoul „Ce urmeaza” ramane cum e. Numele firmei, CUI-ul si adresa nu se ascund.

**Module:** `claims` (constante, predicatul, ruta „vezi acum”, retragerea), `quotes` (fisa, DTO-urile ofertei, PDF), `chat`, `claims/clarifications`, `companies` (tablou), `requests` (cardul clientului), `outbox` / `notifications` (titlul), `quoting/send` (titlul in detaliu), `common/settings` + seed; frontend: fisa preluarii (butonul si confirmarea), cardul clientului, panoul de retragere.

**Tabele:** `claim_slots` + `client_data_revealed_at TIMESTAMPTZ NULL`, `client_data_revealed_by_user_id UUID NULL` (FK `users`); migratie aditiva. `system_settings.claim_contact_reveal_policy` = `AFTER_GRACE` implicit.

**Presupuneri**
- Fisierele trimise de client in chat in gratie nu pot fi mascate in continut; primesc nume neutre (problema mica, docs/19).
- Documentele OR-6 nu primesc acum telefonul si e-mailul firmei (raman ca in OR-6; de revazut in sprintul 11).
- Pagina publicata cu regulile firmelor afiseaza deja textul existent pentru `AFTER_GRACE` (`contactsAfterGrace`); textul nou despre „Vezi datele acum” e doar propunere (mai jos), de verificat cu avocatul.

**Propunerea de text juridic (DE VERIFICAT CU AVOCATUL; nu e pusa in paginile publicate)**
- RO: „Datele de contact ale clientului și adresa completă devin vizibile după primele {graceMinutes} de la preluare, perioadă în care firma poate renunța la preluare fără penalizare. Firma poate alege să vadă datele mai devreme («Vezi datele acum»); din acel moment renunțarea gratuită nu mai este posibilă, iar o renunțare ulterioară urmează regulile cu penalizare. Din același moment clientul vede persoana de contact a firmei (nume, e-mail, telefon). Numele firmei, CUI-ul și adresa sunt vizibile clientului oricând.”
- EN: „The client's contact details and full address become visible {graceMinutes} after the claim, the period in which the firm may withdraw without a penalty. The firm may choose to see the details earlier («See details now»); from that moment the free withdrawal is no longer possible and a later withdrawal follows the penalty rules. From the same moment the client sees the firm's contact person (name, e-mail, phone). The firm's name, tax ID and address are visible to the client at all times.”

**Plan de test manual**
- Firma preia o cerere (politica implicita) → fisa, chatul, clarificarile, oferta, lista si tabloul nu arata numele, contactele, adresa sau textele cu telefon; previzualizarea retragerii spune „rambursare”.
- „Vezi datele acum” → confirmare → datele apar; retragerea spune acum „cu penalizare”; jurnalul de audit are randul cu membrul si ora; clientul vede persoana de contact a firmei.
- Alta preluare: dupa 30 de minute datele apar fara actiune.

**Checklist de acceptare**
- [x] in gratie, niciun raspuns API catre firma nu contine numele, e-mailul, telefonul, adresa exacta a clientului sau contactele scrise in texte (test cu valori-santinela pe fiecare ruta a firmei, cu control pozitiv dupa „Vezi acum” si dupa gratie)
- [x] e-mailurile, notificarile si PDF-urile create in gratie nu contin santinelele
- [x] „Vezi datele acum” inchide retragerea gratuita; randul de audit exista
- [x] cursa „vezi acum” / „renunt” (Postgres real, repetata): niciodata rambursare + date vazute
- [x] `ON_CLAIM`: butonul lipseste, ruta raspunde 409; comportamentul vechi neschimbat
- [x] clientul vede persoana de contact a firmei exact din acelasi moment
- [x] `AFTER_GRACE` e implicit pe o baza noua

**DECIZIE NECESARA:** niciuna blocanta. Punctele 1–2 de mai sus: aplicate dupa cuvintele PO, de confirmat. Textul juridic: de verificat cu avocatul.

---

## Sprint OR-7a — vizualizarea 3D; 3D-ul ofertei la client (D-OR-9, partea a doua)

Scrisa la inceputul sprintului 11 (2026-12-13), dupa contractul `sprint-delivery`. Sursa: §OR-7 si §OR-7a de mai jos, docs/19 (3D), cercetarea `06-3d-threejs.md`, D-OR-9, D-OR-31, D-OR-32.

**Obiectiv:** firma vede proiectul in 3D, pe peretii camerelor, cu culorile din catalog; clientul vede in pagina ofertei primite 3D-ul variantei trimise (rotire, zoom, prezentarile camerei), din versiunea inghetata, fara costuri; cadrele 3D intra in imaginile trimise.

**Module**
- `packages/pricing`: `v2/scene3d.ts` (scena pura: asezarea pe pereti, piesele in coordonatele camerei, aspectul materialelor, vederea compacta `sceneView`), `v2/scene-sample.ts` (bucataria in L de proba, date inventate);
- `packages/shared`: `amplasare` pe corp si `pereti` pe camera in schema proiectului (optionale, stricte); `Scene3dDto` (lista alba catre client); `view_3d` in tipurile de imagini; `has3d` pe varianta ofertei;
- backend: `quoting/scene` (scena unei versiuni, aspectul din fotografie, inghetarea locurilor, vederea axonometrica SVG), inghetarea scrie locurile si aspectul, sursa noua de imagini `view_3d`, ruta clientului `GET /client/quotes/:id/versions/:versionId/scene-3d`;
- frontend: `components/quoting3d` (canvasul nou al uneltei, fereastra 3D), `lib/quoting/scene-3d.ts` (scena din vederile pe corp ale listei), butonul 3D din spatiul de lucru, butonul „Vezi oferta in 3D” pe cardul ofertei la client, `/dev/scene-3d` (doar in dezvoltare), `ShowroomBatches` extins la un material pe panou.

**Tabele:** niciuna noua, fara migratii. Locurile stau in datele versiunii (`quoting_project_versions.data`: `corpuri[].amplasare`, `camere[].pereti`), aspectul materialelor in fotografia ei (`price_snapshot.visuals`). Ciorna nu se atinge la inghetare.

**Presupuneri si reguli**
1. Coordonatele: X la dreapta, Y in sus, Z spre privitor, mm. Primul perete e cel din spate; al doilea se lipeste la capatul cu coltul (cota de pe peretii 1–2 se masoara de la colt, ca in kitchen3d); al treilea la celalalt capat (la bucataria in U, cu colt la ambele capete: al doilea la stanga, al treilea la dreapta, fiecare dupa bratul coltului lui); de la al patrulea, siruri libere (aproximativ). Corpurile fara pozitii merg pe un singur perete, in ordinea listei, ca desenul 2D (aceeasi functie `placeAlongWall`).
2. Piesele fara corp (pat, masa, banca, taburet, oglinda, produs) stau libere in fata, cu formele simple din motor.
3. „Fiecare panou platit apare o data” = Σ piese × cantitate din rezultatul motorului = piesele scenei (fara piesele doar de desen: picioare, oglinda, produs, blat).
4. Culorile: `colorHex` / `gloss` / `grain` din catalog; lipsa = culoarea neutra a categoriei (marcata `fromCatalog: false`). Versiunile inghetate inainte de OR-7a nu au aspectul: primesc culorile neutre, nu culorile de azi ale catalogului.
5. Clientul primeste doar lista alba `Scene3dDto`: geometria (mm, rotunjita), aspectul materialelor (fara id-uri), numerele si numele corpurilor curatate de date de contact, iar din 2026-12-28 si marimea din calcul a corpului (`size`) si semnul ca sta pe perete (`hung`). Fara preturi, costuri, surse, id-uri. Ruta cere rolul CLIENT si clientul cererii; raspunsul nu se pune in cache.
6. PL-2: scena nu contine date ale clientului (numele camerelor si al corpurilor sunt scrise de firma); ruta e a clientului, nu a firmei, deci nu ocoleste perioada de gratie.
7. Randarea doar la schimbare (`frameloop="demand"`). „Rapid” = fara umbre, fara antialias, dpr 1, fara reflexii; „calitate” = umbre, antialias, dpr ≤ 1,75, reflexiile de studio.

**Abateri (scrise si in raport)**
- Cadrele 3D trimise clientului sunt o vedere axonometrica desenata pe server (SVG → PNG, ca desenele 2D din OR-6): serverul nu are WebGL. In pagina ofertei clientul are 3D-ul interactiv real.
- Textura = fibra procedurala a primitivelor showroom (de-a lungul fiecarui panou; `grain` spune doar daca decorul are fibra); `textureAttachmentId` din catalog nu e folosit inca.
- Colturile sunt aproximative (usile bifold au latimea din pret, mai mare cu 20 mm decat cea taiata); camera cu colt e marcata „aproximativ”. Din 2026-12-28 foaia 2 si a doua latura stau pe bratul al doilea, iar blatul acopera amandoua bratele; versiunile trimise inainte de regulile de asezare raman desenate ca atunci (`docs/23` §2.2).
- Oglinda (piesa fara corp) sta libera pe podea, nu pe perete.
- Peretii 4+ sunt siruri libere.

**Acceptare**
- [x] fiecare panou platit apare o data (testul pricing `v2-scene3d`)
- [x] culorile vin din catalog; modul „pe categorii” (PAL / MDF / sticla / blat)
- [x] ≥ 30 fps pe GTX 1070 la bucataria in L, la „calitate” (cifrele in raportul or7a)
- [x] fara randare cand scena nu se schimba (`gl.info.render.frame` constant in repaus)
- [x] locurile si aspectul se ingheata cu versiunea; ciorna nu se schimba
- [x] cadrele 3D sunt o sursa noua de imagini (`view_3d`), fara cod nou de trimitere
- [x] clientul cererii vede 3D-ul variantei trimise; altcineva primeste 404

**DECIZIE NECESARA:** niciuna blocanta.

---

## Sprint OR-7b — planificatorul 3D (mutare, adaugare, capete si perechi automate)

Scrisa la inceputul sprintului 12 (2026-12-14), dupa contractul `sprint-delivery`. Sursa: §OR-7b de mai jos, ce a construit OR-7a (`buildScene`, `amplasare` / `pereti`), D-OR-31 (zonele), D-OR-26 (angajatul fara costuri), D-OR-12 (doar citire).

**Obiectiv:** in spatiul de lucru, firma muta si adauga corpuri direct in 3D, pe peretii camerei, cu „magnet” la vecini si la colturi si fara suprapuneri; o mutare schimba in acelasi pas locul, panourile de capat, umplerile si perechile de corpuri alaturate, deci pretul si lista; un clic pe corp ii deschide panoul (si zonele OR-Z); anulare / refacere; in doar citire 3D-ul se vede, dar nu se poate modifica.

**Module**
- `packages/pricing`: motorul citeste optiunea camerei `perechiVecine` (numarul real de perechi alaturate, scris doar de planificator); fara ea ramane estimarea de azi (`corpuri cu carcasa − 1`), deci preturile existente nu se schimba;
- frontend: `lib/quoting/planner.ts` (geometria pura: peretii si normalele lor, amprentele corpurilor, magnetul, coliziunile prin `studio-placement-geometry` din `@marketplace/shared`, laturile libere / umplerile / perechile, editarea ciornei), `lib/quoting/edit-history.ts` (anulare / refacere), `components/quoting3d/planner-canvas.tsx` (alegerea si tragerea corpului, fara editare in timpul tragerii), `app/[locale]/quoting/_components/planner-view.tsx` (modul „3D” al spatiului de lucru: camera 3D in locul listei, panoul corpului in dreapta, bara de sus cu totalurile ramane).

**Tabele:** niciuna noua, fara migratii. Locurile stau in ciorna (`corpuri[].amplasare`, `camere[].pereti`, din OR-7a), capetele / umplerile in optiunile corpului (`lateralaVazutaSt/Dr`, `umplereSt/Dr`, existente), perechile in optiunile camerei (`camere[].optiuni.perechiVecine`, obiect liber in schema).

**Presupuneri si reguli**
1. Prima editare din 3D intr-o camera scrie locurile TUTUROR bucatilor camerei si peretii ei (asezarea automata din OR-7a devine fixa), apoi aplica mutarea: altfel corpurile neasezate s-ar reaseza peste cele mutate.
2. Geometria planificatorului = carcasa desenata (piesele layoutului, fara panourile de capat si umplerile, ca ele sa nu-si schimbe singure starea); corpurile fara calcul inca (adaugate acum) folosesc latimea / inaltimea / adancimea din ciorna.
3. Se muta doar corpurile de perete: jos, sus si coloane, cu adancime de cel putin 60 mm. Panourile / fronturile subtiri si piesele fara corp (pat, masa …) raman pe loc si sunt obstacole. Coltul se muta doar de-a lungul peretelui lui. Peretii oblici nu primesc corpuri.
4. Magnetul: la tragere, o muchie la cel mult 60 mm de muchia unui vecin sau de un perete se lipeste de ea. Tastatura (sagetile) muta cu 10 mm, cu Shift cu 100 mm, fara magnet. Suprapunerea e refuzata (corpul se opreste lipit de obstacol sau ramane pe loc); verificarea finala e `studioFootprintsOverlap` (aceeasi regula ca in Studio, in plan si pe inaltime), deci un suspendat poate sta deasupra unui corp de jos.
5. Laturile: o latura e „lipita” cand golul pana la un vecin sau un perete e de cel mult 10 mm (rostul de montaj, fara umplere); „umplere” cand golul e de 10…150 mm (pragul implicit `latimeMaxUmplere` al motorului; golul dintre doi corpuri primeste o singura umplere, a corpului care apare primul in lista); altfel „libera” → panou de capat. Se aplica doar la corpurile cu optiunile de pozitie (tipurile cu carcasa), cu cantitatea 1, fara colt; doar laturile a caror stare s-a schimbat la editarea respectiva se rescriu (alegerea manuala din panou ramane cat timp geometria laturii nu se schimba).
6. Perechile: doua bucati cu carcasa (jos / sus / coloane, nu panouri si nu piese fara corp) care se ating (gol de cel mult 10 mm, rostul de la laturi) fata in fata pe cel putin 100 mm, la aceeasi inaltime. Numarul se scrie in `perechiVecine` la fiecare editare din 3D a camerei; motorul il limiteaza la `corpuri cu carcasa − 1`. O editare din lista care schimba corpurile camerei il sterge (motorul revine la estimarea `corpuri − 1`) pana la urmatoarea editare din 3D.
7. Trasul nu editeaza ciorna: in timpul lui se misca doar bucata in canvas (randare la cerere); la eliberare se face o singura editare (locul + capetele + umplerile + perechile), deci un singur calcul si un singur pas de anulare. Apasarile repetate de sageti pe acelasi corp se unesc intr-un pas.
8. Anularea / refacerea (Ctrl+Z, Ctrl+Y, Ctrl+Shift+Z si butoanele) acopera toate editarile facute cat modul 3D e deschis (si cele din panoul corpului); nu fura Ctrl+Z din campurile de text; stiva se goleste la iesirea din 3D, la conflictul de salvare si la reincarcare.
9. Doar citire (abonament expirat, Silver = `READ_ONLY`, D-OR-12): 3D-ul si panoul se vad, dar canvasul nu are tragere, sageti sau adaugare, iar butoanele de editare lipsesc. Angajatul fara costuri (D-OR-26) muta si adauga, dar vede doar ce vede si in lista (fara costuri).
10. Clientul (OR-7a) nu primeste nimic din planificator: fereastra lui ramane doar vizualizare.
11. Piesele prinse: o piesa subtire fara carcasa aflata in plan in amprenta unui corp cu carcasa, la aceeasi inaltime (frontul frigiderului in coloana lui), e prinsa de el: nu conteaza ca suprapunere si se muta (si se roteste) odata cu corpul, in aceeasi editare. Gasit la verificarea in browser pe bucataria in L.

**Acceptare**
- [x] o mutare schimba pretul in acelasi pas (o singura editare: locul, capetele, umplerile si perechile; testul de pret local)
- [x] fara suprapuneri (magnetul si coliziunile; testele `planner`)
- [x] perechile de corpuri vecine (driverul `ADJACENT_PAIR`) se recalculeaza (`perechiVecine`, motorul)
- [x] panourile de capat si umplerile apar si dispar automat
- [x] clic pe corp → panoul lui, cu zonele OR-Z
- [x] Ctrl+Z / Ctrl+Y; sagetile pentru mutari fine
- [x] doar citire: se vede, nu se modifica
- [x] ≥ 30 fps pe GTX 1070 in timp ce tragi un corp (masurat: 116–124 cadre desenate / s in timpul tragerii, rAF 128–141 fps; 0,17 ms pe cadru la „rapid”, 1,3–1,5 ms la „calitate”)

**DECIZIE NECESARA:** niciuna blocanta. Pragurile (magnet 60 mm, rost fara umplere ≤ 10 mm, perechea cere un gol ≤ 10 mm (acelasi rost) si o fata comuna ≥ 100 mm, umplere ≤ 150 mm) sunt alese prudent, de confirmat de PO.

---

## Sprint OR-7c — chatul AI pe 3D (operatii pe date, limita lui separata)

Scrisa la inceputul sprintului 13 (2026-12-14), dupa contractul `sprint-delivery`. Sursa: §OR-7c de mai jos, D-OR-8 („Doar Claude”; chatul are limita lui separata, cheia `AI_3D_CHAT` din PL-1, modificabila din Admin), planificatorul OR-7b, fluxul AI din OR-5 (consumul, restituirea, evenimentele), D-OR-26 (angajatul fara costuri), PL-2 (mascarea datelor clientului), D-OR-13 (poarta de productie).

**Obiectiv:** in planificatorul 3D firma scrie ce vrea schimbat („muta frigiderul la stanga”, „insula de 2,4 m”); Claude raspunde DOAR cu operatii pe date (schema zod: mutare, adaugare, stergere, redimensionare, material, zone), niciodata cod; serverul le verifica si le aplica prin aceleasi functii ca planificatorul, iar 3D-ul si pretul se schimba in acelasi pas; o operatie invalida e refuzata fara efect si cu explicatie; orice schimbare se poate anula; fiecare mesaj e numarat in `AI_3D_CHAT`, separat de citirile de schite.

**Module**
- `packages/pricing/src/workspace/` (in afara motorului v2, care nu importa codul vechi): functiile pure ale planificatorului (`planner3d`, mutate din `frontend/lib/quoting/planner.ts`) si ale editarii ciornei (`draftEdit`, din `workspace-model.ts` / `zones.ts`), ca serverul sa foloseasca exact acelasi cod; frontendul le reexporta (fisierele lui raman subtiri). Pachetul ramane fara dependente: regula de suprapunere (`plannerFootprintsOverlap`) si limitele ciornei sunt copii ale celor din `@marketplace/shared`, verificate de un test din backend.
- `packages/shared`: `quoting-ai-chat.ts` (operatiile, cererea, raspunsul, motivele de refuz, schema JSON pentru iesirile structurate);
- backend: `ai/quoting-chat3d.apply.ts` (aplicarea, functie pura), `ai/quoting-chat3d.prompt.ts` (instructiunile si proiectia proiectului pe lista alba), `ai/quoting-chat3d.service.ts` (ordinea mesajului), doua rute noi in `QuotingAiController`, limita pe minut `aiChat` (10 / membru, contor propriu);
- frontend: `planner-chat.tsx` (sub camera 3D), `useChat3dUsage` / `useChat3dMessage`, textele `Planner3d.chat` (RO + EN).

**Rute:** `GET /quoting/ai/chat3d/usage` (READ, `QUOTING_USE`) · `POST /quoting/projects/:id/ai/chat3d` (WRITE, `QUOTING_USE`, Idempotency-Key fara raspuns pastrat, audit `QUOTING_AI_CHAT3D_MESSAGE`).

**Tabele:** niciuna noua, fara migratii. Consumul in `feature_usage` (cheia `AI_3D_CHAT`, existenta din PL-1), evenimentele in `ai_usage_events` (`feature_key = AI_3D_CHAT`; doar id-uri, tokenii si durata). Mesajul si raspunsul nu se pastreaza.

**Presupuneri si reguli**
1. Ordinea unui mesaj (ca citirea schitei): cheia platformei lipsa → 503 fara consum; ciorna trimisa se citeste ca la `/calculate` (cine nu vede costurile primeste extra / montajul stocate) si se calculeaza o data INAINTE de consum (o ciorna refuzata de motor nu costa); consum atomic; la limita 403 `PLAN_LIMIT_REACHED`, fara apel la Claude, eveniment `REFUSED_LIMIT`; apelul in afara tranzactiilor; esecul furnizorului (indisponibil, refuz, raspuns taiat, JSON care nu trece schema) → restituire o singura data, eveniment `FAILED`, 503.
2. Un raspuns valid se numara chiar daca operatiile lui sunt refuzate de server (raspunsul AI a venit; altfel un mesaj invalid ar fi gratuit si repetabil). Se restituie doar esecurile de la furnizor.
3. Mesajul e atomic: operatiile se aplica in ordine pe o copie; prima care nu se poate aplica opreste tot si nimic nu se schimba (motivul + numarul pasului). Dupa fiecare operatie scena se reface (o redimensionare schimba amprentele pentru urmatoarea mutare), ciorna trece prin schema de salvare, iar la final motorul trebuie sa calculeze ciorna.
4. Operatiile folosesc functiile planificatorului: MUTA = `resolveMove` (tastatura pentru „cu X mm”, tragerea pentru „langa corp” / „la X mm de capatul stang”) + `commitMove` (capete, umpleri, perechi, piesele prinse); ADAUGA = `addCabinet` + `commitAdd` (loc liber pe perete); STERGE / REDIMENSIONEAZA = editarea din lista + laturile refacute, cu refuz daca noua amprenta se suprapune; MATERIAL = grupa potrivita rolului (carcasa = placi, front = placi sau MDF, blat = blaturi), doar din catalogul activ al firmei; ZONE = `cabinetZonesSchema` + `enableZonesPatch`, doar la corpurile de forma standard.
5. Stanga / dreapta = privind peretele din camera (+X local al corpului, ca laturile din planificator). Pozitia ceruta trebuie gasita: daca magnetul sau un vecin muta corpul departe de ea (> 60 mm la tragere, > 1 mm la „cu X mm”), operatia e refuzata ca suprapunere.
6. Serverul NU salveaza ciorna: o intoarce interfetei, care o pune printr-o singura editare (un pas de anulare, aceeasi salvare automata si acelasi calcul ca orice editare). Daca proiectul s-a schimbat cat a asteptat raspunsul, interfata nu-l aplica (spune de ce).
7. La Claude pleaca doar o proiectie pe lista alba: camerele (tip, nume mascat, peretii cu lungimea), corpurile (id, tip, nume mascat, cote, cantitate, peretele si distanta de la capatul stang, daca se muta, daca pot avea zone, id-urile materialelor, rezumatul zonelor), materialele firmei (id | nume) si mesajul mascat. Nu pleaca: datele clientului, nota proiectului, sursa importului, liniile extra, ajustarile, niciun pret sau cost — pentru nimeni (operatiile nu au nevoie de ele). Fara poze.
8. Conversatia are un singur pas (fiecare mesaj vine cu proiectul de acum, fara istoric); ramane doar in pagina.
9. Doar citire (D-OR-12): chatul nu apare ca editabil si nu intreaba serverul; ruta cere WRITE. Angajatul fara costuri (D-OR-26) foloseste chatul; ciorna intoarsa lui nu are campurile ascunse.
10. Poarta D-OR-13 ramane: pe productie cheia `ANTHROPIC_API_KEY` nu se pune pana la politica de confidentialitate actualizata; fara cheie chatul arata „nu e disponibil” si nu consuma.

**Acceptare**
- [x] o modificare invalida e refuzata fara efect (ciorna identica, motivul; testele aplicatorului si integrarea)
- [x] fiecare modificare poate fi anulata (un raspuns = o editare = un pas de anulare; testul interfetei)
- [x] consumul e numarat (`AI_3D_CHAT`, separat de citiri; la limita fara apel; esecul furnizorului restituit; corect la apeluri simultane — integrarea pe PostgreSQL)

**DECIZIE NECESARA:** niciuna blocanta. Alese prudent (de confirmat de PO): raspunsul valid cu operatii refuzate se numara; niciun cost nu pleaca la Claude, nici pentru cine le vede; conversatia fara istoric; limita pe minut 10 mesaje / membru.

---

## Sprint PR-1 — calculul intr-o piscina de workeri (conditie inainte de productie)

Scrisa la inceputul sprintului 14 (2026-12-14), dupa contractul `sprint-delivery`. Sursa: `docs/19`, „Probleme cunoscute dupa OR-3”, punctul 3 (calculul ruleaza in bucla de evenimente, cu masuratorile rundelor 4 si 5), §OR-8 de mai jos (8b cere piscina: estimarea ruleaza pe server la fiecare cerere publicata).

**Obiectiv:** niciun calcul al motorului nu mai ruleaza in bucla de evenimente a procesului Nest. Pretul, lista de debitare (cu nesting), necesarul, geometria si oracolul migrarii ruleaza intr-o piscina `worker_threads` (1–2 workeri), cu o coada limitata, o limita pe firma si un timp maxim pe cerere. Peste timp, workerul e oprit si repornit; coada plina sau timpul depasit dau 503 cu un mesaj clar in interfata. Preturile raman identice (testele de aur si de paritate neschimbate).

**Module**
- `packages/pricing/src/compute/draft-compute.ts` (nou, functie pura, fara Node): compozitia de azi a backend-ului, mutata ca sa ruleze la fel in worker si in teste — intrarea motorului pentru o ciorna (`engineCall`), placile din nesting, `priceDraft` (debitare → pret pe placi intregi → avertizarile catalogului), `priceDraftGeometry`, `cutListForDraft`, `supplyNeedsForDraft`, `legacyTotals` (oracolul migrarii). Un singur punct de intrare: `computeDraft(job)`.
- `packages/pricing/src/compute/engine-worker.ts` (nou, doar Node, NU e exportat din `index.ts` — pachetul se foloseste si in browser): workerul; primeste o lucrare, raspunde cu rezultatul sau cu eroarea (`PricingInputError` trimisa explicit: cod + mesaj).
- backend `modules/quoting/engine/`: `engine-pool.ts` (piscina, clasa simpla, fara Nest — o foloseste si scriptul de migrare), `quoting-engine.service.ts` (providerul Nest: configuratia, erorile 503, oprirea la inchiderea modulului), testele.
- Apelantii trec toti prin piscina: `/calculate`, `/estimate` (estimarea pe metru; estimarea OR-8a o va folosi la fel), inghetarea versiunii, documentele (lista de debitare, planul, etichetele, necesarul), previzualizarea importului OR-5a, pretul propus de AI (OR-5), scena chatului pe 3D (OR-7c), scriptul de mutare a ofertelor vechi (`import-ofertare-rapida.ts`). Un test de paza pica daca un fisier din `apps/backend/src` cheama motorul direct.
- `packages/shared`: codurile `QUOTING_ENGINE_BUSY` si `QUOTING_ENGINE_TIMEOUT`.
- frontend: textele `Quoting.apiErrors` (RO + EN); planificatorul calculului nu reincearca singur un `QUOTING_ENGINE_TIMEOUT` (acelasi calcul ar depasi din nou timpul), doar „Reîncearcă”.

**Rute:** niciuna noua. **Tabele:** niciuna, fara migratii.

**Presupuneri si reguli**
1. Timpul maxim se numara de la intrarea in coada: o lucrare care a asteptat prea mult nu mai porneste (503 `QUOTING_ENGINE_BUSY`, `WAITED_TOO_LONG`); una care ruleaza peste timp e oprita (`worker.terminate()`) si workerul e repornit. Daca a rulat cel putin jumatate din timp, calculul insusi e prea greu: 503 `QUOTING_ENGINE_TIMEOUT` (`TIME`), pe care interfata nu il reia singura; altfel a asteptat mai mult decat a rulat: 503 `QUOTING_ENGINE_BUSY` (`WAITED_TOO_LONG`), care se reia. Memoria depasita (`resourceLimits`) → `QUOTING_ENGINE_TIMEOUT` (`MEMORY`); un worker cazut din alt motiv sau care nu poate porni → `QUOTING_ENGINE_BUSY` (`WORKER_LOST`); workerul e repornit. (Revizia PR-1: inainte, si lucrarile mici pornite tarziu, si workerii cazuti primeau „proiectul e prea mare”.)
2. Coada plina → 503 `QUOTING_ENGINE_BUSY` imediat, cu `Retry-After`. Limita pe firma (lucrari in coada + in lucru) margineste cat ocupa o firma din coada; un worker eliberat ia lucrarea firmei cu cele mai putine lucrari in lucru (la egalitate, cea mai veche), deci o firma cu multe calcule grele nu tine pe loc alta firma (revizia PR-1: coada era FIFO).
3. Inghetarea calculeaza intai in afara tranzactiei (fara blocare `FOR UPDATE` si fara conexiune tinuta cat asteapta piscina); in tranzactie verifica ca ciorna, datele motorului si ziua sunt aceleasi cu ale calculului. Daca s-au schimbat intre timp (alt membru, catalogul, regulile, cursul), a doua incercare calculeaza sub blocare, ca inainte de PR-1, cu cel mult 15 s (incape in tranzactia de scriere de 20 s): inghetarea nu pica din cauza schimbarilor concurente. (PR-1: varianta cu 409 la a doua nepotrivire a picat o data in suita completa, fara editare concurenta; cauza probabila, nereprodusa izolat: alte teste care schimbau in paralel datele comune sau ordinea randurilor fara `orderBy` la rezolvarea catalogului.)
4. Rezultatul trece intre fire prin clonare structurata; workerul face aceeasi copie JSON ca inainte unde o facea backend-ul (`priceDraft`), deci forma raspunsului nu se schimba. La worker pleaca doar `catalog`, `resolved` si avertizarile (fara randurile catalogului, care pot avea valori Decimal / Date).
5. Pretul propus de AI la citirea schitei ramane informativ: o piscina ocupata lasa corpurile fara pret (ca o eroare a motorului), nu pierde citirea platita. Chatul pe 3D: calculul de dinainte de consum da 503 fara consum; daca piscina e ocupata dupa raspunsul AI (cat se aplica operatiile), consumul se restituie si raspunsul e 503 (vina serverului, nu a firmei).
6. Scriptul de migrare foloseste aceeasi piscina (aceleasi limite din configuratie); o oferta care depaseste timpul apare in raport ca eroare, restul continua.
7. Ce ramane pe firul principal (de masurat, nu de mutat in acest sprint): citirea zod a ciornei (cel mult 1 MB), catalogul din baza, `salesOfferView` / vederea angajatului, serializarea raspunsului.

**Configuratia (productie)** — `config.schema.ts`, cu valori implicite sigure (o linie goala = valoarea implicita):
- `QUOTING_ENGINE_WORKERS` — numarul de workeri, 1–4; implicit `min(2, nuclee − 1)`, cel putin 1;
- `QUOTING_ENGINE_TIMEOUT_MS` — timpul maxim pe cerere (coada + calcul), 1.000–120.000; implicit 30.000 (cel mai greu proiect masurat, 550 de corpuri + 100 de retete × 50 de linii, ~11 s; vezi docs/19 punctul 3);
- `QUOTING_ENGINE_QUEUE_MAX` — lucrari care pot astepta, 0–64; implicit 16;
- `QUOTING_ENGINE_COMPANY_MAX` — lucrari ale unei firme (in coada + in lucru), 1–16; implicit 8 (un birou de 8 membri care calculeaza deodata nu primeste 503; doua firme in plin incap amandoua — gasit la integrare: cu 2, testul biroului de 8 membri si cel al chatului 3D primeau 503);
- `QUOTING_ENGINE_MAX_HEAP_MB` — memoria unui worker, 128–4.096; implicit 512.

**Acceptare**
- [x] un calcul greu nu mai blocheaza alte cereri (test: o cerere mica primeste raspuns repede cat ruleaza un calcul greu; masurat inainte / dupa pe proiectele din `docs/19`)
- [x] preturile sunt identice (testele de aur si de paritate neschimbate; test de paritate worker = in proces pe toate felurile de lucrari, si pe calea de eroare)
- [x] timp depasit → worker oprit si repornit, urmatoarea lucrare reuseste; coada plina → 503 imediat; mesajele in interfata (RO + EN)
- [x] toate locurile de calcul trec prin piscina (test de paza pe sursele backend)
- [x] `docs/19`, punctul 3 din „Probleme cunoscute dupa OR-3” inchis

**DECIZIE NECESARA:** niciuna de produs. Alese prudent (de confirmat de PO): valorile implicite din configuratie; restituirea consumului chatului 3D cand piscina e ocupata dupa raspunsul AI.

---

## Sprint OR-7 — 3D (vizualizare → planificator → chat AI)

**Obiectiv:**
- 3D-ul se construieste determinist din `layoutCabinet` si din pozitiile pe pereti;
- se randeaza cu primitivele showroom existente, extinse la un material pe panou.

**Module:**
- frontend: un canvas nou pentru unealta, nu `piece-canvas`;
- extinderea `ShowroomBatches` / `ShowroomPanel` la un material pe panou;
- Studio 3D pentru camera;
- `packages/pricing`: pozitiile pe pereti.

**Tabele:** niciuna noua; pozitiile stau in datele proiectului (versionate).

**Presupuneri**
- R3F 9, drei 10, three 0.169, ca in configuratorul clientilor.
- Masurarea se face pe GTX 1070, cu flagurile GPU (nu pe randare software).

### OR-7a — vizualizare
- Asezarea automata pe pereti, din schita (OR-5) sau din cerere (Studio).
- Pozele si modul de prezentare.
- Culoare, textura si luciu din catalog, plus modul „colorat pe categorii”.
- Randare doar la schimbare, cu nivelurile „rapid” si „calitate”.
- **Acceptare:**
  - [x] fiecare panou platit apare o data
  - [x] culorile vin din catalog
  - [x] ≥ 30 fps pe GTX 1070 la bucataria in L, la nivelul „calitate” (prag propus, de confirmat; masurat in OR-7a)
  - [x] fara randare cand scena nu se schimba

### OR-7b — planificator
- Mutare si adaugare pe perete, cu „magnet” la vecini si la colturi (`studio-placement-geometry` pentru coliziuni).
- Pretul si lista se schimba pe loc.
- Panourile de capat si umplerile apar si dispar automat.
- **Acceptare:**
  - [ ] o mutare schimba pretul in acelasi pas
  - [ ] fara suprapuneri
  - [ ] perechile de corpuri vecine (driverul `ADJACENT_PAIR`) se recalculeaza

### OR-7c — chat AI pe 3D
- Firma scrie: „muta frigiderul la stanga, insula de 2,4 m”.
- AI-ul raspunde cu o **modificare de date** (schema zod), validata si apoi aplicata in 3D si in pret, in acelasi pas.
- AI-ul nu scrie cod. Consuma din aceeasi limita lunara (sau dintr-o cheie separata: D-OR-8).
- **Acceptare:**
  - [x] o modificare invalida e refuzata fara efect
  - [x] fiecare modificare poate fi anulata
  - [x] consumul e numarat

**Impact**
- **Frontend:** majoritatea.
- **Pachetul:** pozitiile.
- **Performanta:** verificata pe placa video.

**DECIZIE NECESARA:** niciuna. Hotarate pe 2026-12-12: D-OR-9 (3D-ul ajunge la client, in OR-7a), D-OR-8 (chatul are limita lui separata, cheia de plan din PL-1).

---

## Sprint OR-8 — estimarea marimii proiectului din raspunsuri si din motor

Stare: **8a LIVRAT** (sprintul 15, 2026-12-14); **8b LIVRAT** (sprintul 16, 2026-12-14; comutatoarele oprite; marimea din ore, creditele din valoare; pragurile implicite 10 / 20 ore, ajustate de PO pe productie). Sectiunea a fost scrisa inainte de deciziile PO si actualizata la inceputul sprintului 15 cu D-OR-20, D-OR-21 si D-OR-33 (hotarate pe 2026-12-12).

**Deciziile PO (finale)**
- **D-OR-20 — „Da, inlocuieste punctajul”:** creditele preluarii, marimea S/M/L si termenul de raspuns vor veni din estimare. Trecerea se face in **sprintul 16 (8b)**, dintr-un comutator in Admin (oprit implicit, ca sa se poata reveni), cu creditele inghetate la publicare. In 8a scorul de azi ramane neschimbat.
- **D-OR-21 — „Si un interval in lei pentru client”:** firma vede volumul (fara lei) si **inainte** de preluare, iar dupa preluare volumul si intervalul cu preturile ei. Clientul vede un interval orientativ in lei, din catalogul comun, cu textul „orientativ, ofertele firmelor pot diferi”. Ambele in **8b**.
- **D-OR-33:** bucataria propusa din raspunsuri apare si in importul in doi pasi (OR-5a), marcata **„propunere — de verificat”** (8a). Bucataria desenata in 3D (`kitchen3d`) are intaietate.
- D-OR-31 (corpuri cu zone) si D-OR-32 (piese fara corp) intra prin maparea OR-5a.

**Obiectiv**
- Din raspunsurile formularului si din `config3d` se face o propunere **determinista si versionata** de corpuri, calculata cu motorul.
- Rezulta, **langa** scorul de azi (nu in locul lui, pana la comutatorul din 8b):
  - **„Volum estimat”**, fara lei: corpuri, metri liniari de mobilier (jos / sus / coloane), fronturi, orele de referinta si acoperirea (ce camere au intrat in calcul);
  - **„Estimare cu preturile tale”**: un interval in lei, din catalogul si regulile firmei, dupa preluare.

**Module**
- Backend `modules/quoting/estimate/` (nou):
  - `request-to-draft.ts` — `requestToDraft`, pur, cu `ESTIMATE_MAPPING_VERSION`: camerele cererii → planuri de corpuri (forma `ImportCabinetSpec` din OR-5a), volumul si acoperirea. Sta in backend pentru ca aici se intalnesc `@marketplace/shared` (maparea OR-5a, fluxurile) si `@marketplace/pricing` (modulele compozitiei, tipurile de corp), care nu se importa unul pe altul;
  - `estimate-widths.ts` — tabelul latimilor pe tip de camera (slotul formularului → tipul de corp), cu un test care trece prin toate fluxurile si versiunile din `FLOW_REGISTRY`;
  - `reference-catalog.ts` — catalogul sintetic al orelor de referinta (o placa, regulile unei firme noi, data fixa);
  - `request-estimate.service.ts` — estimarea firmei (ruta noua) si volumul stocat; calculul DOAR prin `QuotingEngineService` (piscina PR-1).
- Compozitia bucatariei: modulele si ponderile din `PER_METER_COMPOSITIONS.bucatarie` (portul OR-4 al `COMPOZITII` / `distribuieModule` din `legacy/rapid.js`, `packages/pricing/src/v2/per-meter.ts`), asezate pe laturi cu `distributeModules`. `composePerMeter` si compozitiile raman neschimbate (le folosesc estimarea pe metru din OR-4 si testul de paritate cu aplicatia veche).
- `quoting` (importul OR-5a: bucataria propusa), `admin` (raportul), `packages/shared` (semnul `proposal`, DTO-urile).
- Frontend: fisa de lucru (celula „Estimare cu prețurile tale”, cu „Pe ce se bazează”), dialogul importului (semnul nou), Admin → Marime proiect (raportul).

**Tabele:** `request_size_estimates` (nou, 8a). Fara coloane noi pe `requests`. Contine:
- cererea si versiunea ei (`request_versions.version`);
- versiunea maparii, a motorului si a catalogului de referinta;
- corpurile, metrii liniari (jos / sus / coloane), fronturile si orele de referinta;
- acoperirea (camerele acoperite si excluse, cu motivul), semnele, starea (`OK` / `PARTIAL` / `FAILED`) si data.
- Fara lei si fara firma: volumul e al cererii, la fel pentru toate firmele. Unic pe (cerere, versiunea cererii, versiunea maparii). In 8a randul se scrie la prima citire (raportul din Admin, ruta firmei); in 8b se scrie dupa publicare si dupa editari, printr-un eveniment.

**Presupuneri si reguli**
- **Nu exista catalog de preturi al platformei** (articolele comune nu sunt populate, agentul de preturi n-a pornit). La nivel de platforma estimarea nu are lei: in raportul din Admin „estimarea” inseamna volumul si orele de referinta.
- **Orele de referinta — verificarea trecuta.** Fara catalogul unei firme, motorul calculeaza orele pe un catalog sintetic doar cu o placa, cu regulile unei firme noi (`NEW_FIRM_DEFAULTS`, ore pe tip de corp). Verificat la inceputul sprintului: bucatarie dreapta 3,0 / 3,9 / 12 m → 20,6 / 29,0 / 86,6 ore. Leii acestui catalog nu se folosesc nicaieri; ziua calculului e fixa, ca aceeasi versiune a cererii sa dea mereu aceleasi ore.
- **Se citesc raspunsurile brute, nu `request_items`** (acolo „decide firma” si cuartul devin `ALTUL`).
- **Camerele fara masuri se exclud si se listeaza:** ajutor la proiectare, proiect propriu fara masuri (lungimea aproximativa nu se transforma in corpuri), raspunsuri lipsa, versiune de flux necunoscuta, formularul liber „Alta piesa”, piesele de catalog fara configurator 3D. Nu primesc 3 m si nu devin bucatarie.
- **Firma la estimare:** soclul si grupa implicita a fronturilor vin din regulile si catalogul firmei (ca la import). Volumul platformei foloseste regulile unei firme noi.

**Livrabile**
1. **Propunerea de corpuri** (`requestToDraft`):
   - **Piesele `PIECE_*` cu `config3d`:** maparea din OR-5a (`planForRoom`), cu zonele (D-OR-31) si piesele fara corp (D-OR-32). Piesele vechi fara `config3d`: latimea ceruta → tipul piesei.
   - **Bucataria cu `kitchen3d`:** maparea din OR-5a.
   - **Bucataria din raspunsuri** (toate versiunile): se construieste o bucatarie in formatul `kitchen3d` si se trece prin aceeasi mapare:
     - laturile A / B / C ca lungimi de front (la v1, `PARALLEL` = doua laturi fara colt);
     - un corp de colt la L, doua la U; coltul ocupa 900 mm pe fiecare latura, iar suprapunerea (adancimea) se scade o singura data din metrii liniari (semn); la U cu latura din mijloc sub 1,8 m, bratele celor doua colturi isi impart latura; sub 1,2 m ramane un singur colt (revizia 8a);
     - randul de jos si cel de sus din modulele compozitiei (`distributeModules`); randul de sus doar daca nu e „Fara corpuri suspendate” (compozitia veche il pune mereu);
     - insula: un rand de jos pe lungimea ei;
     - chiuveta (mereu), cuptorul, masina de vase, frigiderul incorporabil (`BUILT_IN`) si hota → corpurile lor (frigiderul independent sau nehotarat nu da coloana: semn);
     - inaltimea coloanelor din inaltimea tavanului (tavanul − 400 mm, intre 2.000 si 2.400 mm).
   - **Celelalte camere:** fiecare latime ceruta (sloturile `countsTowardLinear`) → tipul ei, in module de cel mult 900 mm. Piesele dintr-o bucata (birou, masa, banca, oglinda) raman una. Dressingul: laturile cu modulele compozitiei de dressing.
   - **Camara, spalatoria, balconul:** camera cea mai apropiata, cu semnul „tip apropiat”.
2. **„Estimare cu preturile tale”** (dupa preluare) — `GET /quoting/claims/:claimSlotId/estimate` (nou):
   - garzile `/quoting` (firma aprobata, plan cu unealta, `QUOTING_USE`) si locul activ (`ACTIVE` / `OFFER_SENT`), cu cererea vazuta intreg; expirat (doar citire) → 403, ca la import; limita de calcul a membrului;
   - propunerea se calculeaza prin piscina, pe catalogul firmei, cu aceeasi materializare ca importul OR-5a;
   - intervalul (preturi de vanzare, fara TVA si cu TVA):
     - capatul de jos = fronturile din cel mai ieftin articol al firmei din categoria ceruta (pe m²);
     - capatul de sus = cel mai scump; la „decide firma”, `ALTUL` sau categorii diferite pe camere, toate categoriile de front din catalogul firmei;
     - implicitul firmei e mereu inauntru (capetele cuprind si calculul cu materialele implicite, cel al importului);
   - intervalul se largeste cand increderea e mica (mare 0 %, medie 10 %, mica 25 %) si se rotunjeste la 500 lei (jos in jos, sus in sus);
   - se memoreaza in proces pe (preluare, versiunea cererii, amprenta catalogului, versiunea maparii) — abatere: nu in baza;
   - intervalul e in preturi de vanzare, ca totalul din spatiul de lucru, deci il vede orice membru cu unealta; costurile (cost, manopera in lei) si orele de productie ale firmei (din regulile ei) raman doar pentru cine are `QUOTING_COSTS_VIEW` (D-OR-18, D-OR-26; la import `ore` / `hours` sunt tot chei de cost). Volumul si orele de referinta ale platformei (catalogul sintetic) le vede orice membru.
3. **„Volum estimat” stocat** (8b): calculat dupa publicare si dupa fiecare editare, printr-un eveniment, in afara tranzactiei; nu in `POST /requests/estimate` (public, chemat la fiecare schimbare din formular). Aceeasi versiune a cererii da mereu aceleasi cifre. In 8a tabelul exista si se umple la citire.
4. **Afisarea:**
   - fisa de lucru (8a): celula „Estimare cu prețurile tale” in tabul ofertei, sub butonul importului (tot doar la cererea vazuta intreg), cu volumul, intervalul, increderea (costurile si orele doar cu `QUOTING_COSTS_VIEW`) si „Pe ce se bazează” (camerele acoperite, cele excluse cu motivul, presupunerile) — doar tipuri de camera si coduri, fara textul clientului;
   - spatiul de lucru: „Estimare initiala”, langa totalul pe loc, pana la importul din OR-5a (8b);
   - tabelul „Preluari” si „Cereri disponibile” (volumul, inainte de preluare: 8b, D-OR-21).
5. **Raportul din Admin** (8a) — `GET /admin/sizing/estimate-report`, Admin → Marime proiect: pe ultimele 200 de cereri publicate, scorul de azi (marimea, creditele, punctele) langa volum si orele de referinta, plus sumarul pe marimi (mediana corpurilor, metrilor si orelor). Calculul volumului lipsa ruleaza prin piscina cu o cheie proprie (`platform:estimate-report`), cate doua odata si cel mult 40 pe o citire; cele ramase apar „necalculate” si se completeaza la reincarcare. Raportul se cere la apasare. E dovada pentru pragurile din 8b (D-OR-20, D-E5-3): pe productie, PO alege pragurile din el.

**Ordine:**
- **8a (sprintul 15):** livrabilele 1, 2, 4 (fisa de lucru), 5, tabelul, D-OR-33 in import.
- **8b (sprintul 16):** livrabilul 3, afisarea inainte de preluare si in spatiul de lucru, comutatorul D-OR-20 (credite, S/M/L, termen din estimare, inghetate la publicare), intervalul clientului (D-OR-21), termenii pentru firme (PO + avocat).

**Impact**
- **Backend:** un modul nou, doua rute noi (`/quoting/claims/:claimSlotId/estimate`, `/admin/sizing/estimate-report`), tabelul nou. `SizingService`, `ClaimsService`, `MarketplaceBudgetEstimator`, fluxurile si `collectScoreEntries` nu se schimba.
- **Frontend:** celula de pe fisa de lucru, semnul din import, raportul din Admin. Etichetele noi nu refolosesc „Marime”; fara „atelier” sau „lucrare” in texte.
- **Securitate si confidentialitate:**
  - leii vin doar din catalogul firmei care cere si nu ajung la alta firma sau la client;
  - volumul nu are preturi si nici date ale clientului;
  - calculul se face doar pe server, prin piscina.
- **Bani:** nimic nu se schimba in 8a.
  - Raman identice: `computeSizing`, `baseScore`, `credit_cost`, pragurile S/M/L, zilele de raspuns, glisorul clientului, `claim_cost_credits_snapshot` si rezerva din registru.
  - Estimarea nu emite intrari de scor.
  - Folosirea pentru credite = 8b, din comutator, cu inghetare la publicare.

**Plan de test manual**
- Bucatarie in L, 4,2 m, „Fara corpuri suspendate”, preluata → pe fisa de lucru: un singur corp de colt, fara rand de sus, interval in lei si increderea.
- Cerere cu o camera cu ajutor la proiectare → camera apare „neacoperita”, nu calculata.
- Angajat fara costuri → vede intervalul in preturi de vanzare si orele, fara costuri si fara leii manoperei.

**Checklist de acceptare — 8a**
- [x] `size_score`, `project_size`, `credit_cost` si `POST /requests/estimate` sunt neschimbate (estimarea nu e legata de scor); instantaneele `score-invariance*` si testele `score-v6` / `score-v7` sunt neschimbate
- [x] bucatarii drepte PAL de 3,0 / 3,9 / 12 m → corpuri, metri si ore strict crescatoare (azi 3,0 m si 3,9 m au acelasi scor)
- [x] „Fara corpuri suspendate” → fara rand de sus; L → un singur corp de colt
- [x] camera fara masuri → „neacoperita”, niciodata 3 m sau bucatarie
- [x] nicio suma in lei in raspunsurile pentru client, in „Cereri disponibile” sau catre alta firma
- [x] angajatul fara `QUOTING_COSTS_VIEW` primeste intervalul de vanzare, fara costuri, orele firmei, adaosuri sau leii manoperei, nici in retea (orele firmei tin de costuri, ca la import)
- [x] importul OR-5a fara modificari da un total in intervalul aratat inainte
- [x] bucataria propusa apare in importul in doi pasi, marcata „propunere — de verificat”; o bucatarie 3D are intaietate
- [x] raportul din Admin pe ultimele 200 de cereri publicate (testat pe cereri de proba)
- [x] RO + EN; `glossary.test.ts` trece

**Livrat in 8b (sprintul 16, 2026-12-14)** — totul oprit implicit; cu comutatoarele oprite, banii si ecranele sunt ca azi.
- **Volumul stocat** (livrabilul 3): dupa fiecare publicare si editare, dupa commit, o lucrare in coada `request-size-estimate` (BullMQ, 6 incercari, cheia de piscina `platform:volume`) scrie randul din `request_size_estimates` pentru versiunea cererii; sare peste cererile sterse, nepublicate sau editate intre timp. Un esec nu blocheaza publicarea. Versiunea maparii `or8b-1` (randul de sus la L / U ajunge in colt, docs/19 OR-8a punctul 1).
- **Comutatorul D-OR-20** (`sizing_source`, Admin → Setari → Preluari si credite): `SCORE` implicit. Raspunsul PO din 2026-12-14 (dupa STOP-ul de praguri): **marimea din timpul de lucru, creditele din valoare**, decuplate („un dressing din MDF de ~35.000 lei costa ~35 de credite, dar e un proiect mediu ca durata”). Pragurile (orele de la care e M si L, zilele S / M / L) sunt setari separate, livrate cu valori implicite **M de la 10 ore, L de la 20 ore, zile 3 / 3 / 5** (derivate din cererile demo, tabelul in raportul sprintului; PO le ajusteaza pe productie din raportul din Admin); Admin refuza `ESTIMATE` pana sunt toate completate. Cu `ESTIMATE`:
  - la publicare / editare, inainte de tranzactie, prin piscina (cheia `platform:publish`, cel mult 5 s pentru tot, fara scriere), in paralel: volumul (orele de lucru de referinta) si valoarea;
  - **marimea** = ore ≥ L → L, ore ≥ M → M, altfel S; zilele = cele din Admin pentru marime. Orele = orele de atelier ale motorului pe tip de corp plus adaosurile (usi, sertare, polite…), pe catalogul de referinta — aceleasi pentru PAL sau MDF. Motorul nu are ore de montaj la client pentru corpuri (montajul e in lei); **decizia PO din 2026-12-14: „a, mergi pe orele de atelier”** — marimea iese din orele de atelier de referinta (docs/19 OR-8b punctul 7);
  - **creditele** = `ceil(valoare / credit_value_ron)` (1.000 lei azi), intre `claim_cost_min` si `claim_cost_max`. Valoarea = aceeasi baza ca intervalul clientului (preturile de lista ale catalogului comun + regulile unei firme noi, cu TVA), media dintre frontul cel mai ieftin si cel mai scump din categoria ceruta, fara largire si fara rotunjirea intervalului; nu depinde de comutatorul intervalului;
  - se ingheata in cerere: `project_size`, `credit_cost`, `sizing_source = ESTIMATE`, `sla_working_days`; preluarea copiaza mai departe `credit_cost` in `claim_cost_credits_snapshot` (neschimbat) si termenul din `sla_working_days`;
  - totul sau nimic: volum care nu e OK cu ore > 0, valoarea lipsa (catalogul comun fara preturi, camere lasate deoparte, produse fara pret), depasirea timpului sau o eroare → punctajul de azi intreg pentru cererea aceea (`sizing_source = SCORE`), niciodata o rescriere ulterioara a creditelor;
  - Regulile pentru firme (`GET /legal/firm-rules`) arata zilele din Admin cand comutatorul e pornit si pragurile sunt complete.
- **Intervalul clientului** (D-OR-21, `client_price_range_enabled`, oprit implicit): `GET /requests/:id/price-range` (doar clientul cererii, dupa publicare, 30 / min). Catalogul = articolele active din catalogul comun cu pret de lista > 0 (cel mai ieftin pe rol), retetele platformei, regulile unei firme noi (`NEW_FIRM_DEFAULTS`) cu manopera procentuala B, adaos 30 % si TVA 21 % (valorile propuse la onboarding). Fara pret pentru PAL, PFL, cant sau feronerie → nimic. Trei variante (implicitul, frontul cel mai ieftin, cel mai scump) prin piscina (`platform:client-range`), largite cu 15 % plus increderea, rotunjite la 1.000 lei, cu TVA. Pe pagina cererii clientului, celula „Interval orientativ”, langa „Buget”, cu „orientativ, ofertele firmelor pot diferi” (si o nota cand lipsesc camere). Nu ajunge la nicio firma.
- **„Cereri disponibile”**: cardul si detaliul arata „Volum estimat” (corpuri · metri liniari · fronturi, „estimare parțială” la PARTIAL), fara lei; detaliul arata termenul din zilele inghetate.
- **Abateri:** publicarea asteapta estimarea doar cu comutatorul pornit (cel mult 5 s); tabelul „Preluari” si „Estimare initiala” din spatiul de lucru raman pentru un sprint urmator; intervalul live in formular (ideea PO din 2026-12-14) ramane urmare (docs/19 „Probleme cunoscute dupa OR-8b”).

**Propunere de text pentru termenii firmelor — DE VERIFICAT CU AVOCATUL** (textele publicate si `LEGAL_TERMS_VERSION` NU s-au schimbat; se aplica doar dupa avocat si dupa pornirea comutatorului)
- Termenii pentru firme, sectiunea 5 (`Legal.firmTerms.sections.claims.b`), primul punct:
  - RO: „mărimea proiectului și termenul de răspuns se stabilesc la publicarea cererii (și la fiecare modificare a ei) din timpul de lucru estimat — ore de lucru de referință, la fel pentru orice material — iar costul în credite al unei preluări, din valoarea estimată a cererii, de regulă un credit pentru fiecare 1.000 de lei; ambele estimări se fac automat de platformă din răspunsurile Clientului și din prețurile de listă ale catalogului comun, sunt orientative și nu descriu lucrarea sau prețul final. Costul este afișat înainte de preluare și rămâne cel din momentul preluării;”
  - EN: “the project size and the response deadline are set when the request is published (and whenever it is edited) from the estimated working time — reference working hours, the same for any material — and the credit cost of a claim from the estimated value of the request, as a rule one credit for every 1,000 lei; both estimates are made automatically by the platform from the Client’s answers and the common catalog list prices, are indicative and do not describe the final work or price. The cost is shown before you claim and stays the one from the moment of the claim;”
- Regulile pentru firme, sectiunea 3 (`Legal.firmRules.sections.credits.b`), dupa prima propozitie:
  - RO: „Costul se calculează din valoarea estimată a cererii (de regulă un credit pentru fiecare 1.000 de lei), în limitele minime și maxime în vigoare la publicare; valoarea nu este o ofertă și nu vă obligă. Pe cerere vedeți înainte de preluare costul și volumul estimat (corpuri, metri liniari, fronturi).”
  - EN: “The cost is calculated from the request’s estimated value (as a rule one credit for every 1,000 lei), within the minimum and maximum limits in force at publication; the value is not an offer and does not bind you. Before you claim, the request shows the cost and the estimated volume (cabinets, linear metres, fronts).”
- Regulile pentru firme, sectiunea 5 (`Legal.firmRules.sections.sla.b`), dupa prima propozitie:
  - RO: „Mărimea proiectului (S, M sau L) se stabilește la publicarea cererii din timpul de lucru estimat, nu din valoare; termenul unei preluări este cel afișat pe cerere în momentul preluării.”
  - EN: “The project size (S, M or L) is set when the request is published from the estimated working time, not from the value; the deadline of a claim is the one shown on the request at the moment of the claim.”
- Fraza noua (oriunde se descrie ce vede clientul), de confirmat cu avocatul ca nu creeaza o obligatie de pret pentru firme:
  - RO: „Clientul poate vedea un interval orientativ de preț calculat de platformă din prețurile de listă ale catalogului comun; intervalul nu provine de la nicio firmă și nu obligă firmele.”
  - EN: “The Client may see an indicative price range calculated by the platform from the common catalog list prices; the range does not come from any firm and does not bind firms.”

**Checklist de acceptare — 8b**
- [x] publicarea nu devine mai lenta (comutatorul oprit: neatinsa; pornit: cel mult 5 s, abatere in docs/19 OR-8b punctul 2); un esec lasa `FAILED` si nu blocheaza publicarea
- [x] cu comutatorul oprit totul e identic cu azi; pornit, creditele (din valoare) / S/M/L si termenul (din ore) vin din estimare, inghetate la publicare
- [x] intervalul clientului apare corect sau deloc; „Cereri disponibile” arata doar volumul, fara lei

**DECIZIE NECESARA:** niciuna de produs. Raman la PO + avocat termenii pentru firme (8b); marimea din orele de atelier de referinta = decizia PO din 2026-12-14 („a, mergi pe orele de atelier”). Alese prudent in 8a (de confirmat de PO): latimile la 900 mm, coltul de 900 mm, inaltimea coloanelor din tavan, largirea intervalului dupa incredere, memorarea intervalului in proces.

---

## Sprint PL-3 — avantajele Platinum: portofoliul in Caietul de idei, formularul de cerere cu brandul firmei (D-OR-30)

Scrisa la inceputul sprintului 17 (2026-12-14), dupa contractul `sprint-delivery`. Surse: D-OR-30, D-OR-8; cheile `PORTFOLIO_INSPIRATION` si `BRANDED_REQUEST_FORM` exista din PL-1. Hotararile noi: D-OR-36.

**Obiectiv**
- Firma cu `PORTFOLIO_INSPIRATION` alege poze din portofoliu; dupa aprobarea unui administrator, ele apar in „Caietul de idei” (`/inspiration`) cu numele firmei.
- Firma cu `BRANDED_REQUEST_FORM`, pornita din Admin, are un formular de cerere cu brandul ei, la `cozyhome.ro/f/<slug>`. Cererea trimisa de acolo ajunge doar la acea firma si nu o costa credite.
- O firma fara cheie nu are niciuna dintre ele. Nu exista scurgeri intre firme si nicio incorporare (iframe / script).

**Raspunsurile PO de la inceput (date de orchestrator, 2026-12-14; „R” = recomandarea acceptata)**
1. Firma alege poze din portofoliu, nu cate una pe proiect: fiecare poza aleasa e un cartonas separat, cu camera lui (dintr-un proiect pot iesi o bucatarie si un living).
2. Fiecare poza trimisa trece prin aprobarea unui administrator.
3. R: pozele firmelor apar amestecate in grila existenta, cu numele firmei, un link spre ideile firmei si filtrul „Firma”. Pozele „pe prima pagina” raman primele.
4. R: daca firma iese din planul cu cheia, pozele ei se ascund (nu se sterg) si revin daca planul o include din nou. Cererile deja publicate le pastreaza.
5. Adaugarea pozelor din Admin ramane, independenta de plan.
6. Cererile NORMALE din marketplace: cand un client foloseste ca inspiratie o poza din portofoliul unei firme, cererea merge in marketplace ca de obicei, iar firma primeste un e-mail. E-mailul nu are datele clientului si nu ocoleste masca PL-2; respecta preferintele de e-mail si dezabonarea.
7. R: clientul isi face cont Cozyhome la ultimul pas si accepta termenii Cozyhome; „prin Cozyhome” se vede mereu.
8. R: logo, culoare, titlu si text de bun venit (RO / EN), editate de proprietar dupa pornire. Adminul le poate edita si el (PO pregateste versiuni dupa site-ul firmei).
9. R: linkul `cozyhome.ro/f/<slug>`. Slug-ul il alege adminul (litere mici, cifre, cratima, unic, fara nume rezervate) si il poate schimba; linkul vechi nu mai merge.
10. Doar link, FARA incorporare: fara iframe sau script, fara domenii permise; antetele anti-incadrare raman. Cererea din formularul firmei merge DOAR la acea firma, fara marketplace, GRATUIT (fara credite). Optiunea clientului „daca firma refuza sau nu raspunde la timp, o poate trimite in marketplace” ramane — de confirmat de PO.
11. R: adminul porneste / opreste formularul pe fiecare firma; merge doar daca planul are cheia. Daca firma iese din plan, linkul arata „Formularul nu mai e disponibil” cu link spre cozyhome.ro. Cererile deja trimise raman la firma.

**Partea 1 — portofoliul in Caiet**
- `inspiration_photos` primeste `source` (`ADMIN` / `COMPANY`), `portfolio_item_id` (unic), `review_status` (`PENDING` / `APPROVED` / `REJECTED`, doar pentru `COMPANY`, CHECK in DB), `rejection_reason`, `submitted_at`, `reviewed_at`.
- O poza a firmei se vede public (galerie, alegerea la cerere, colectii) doar cand: e aprobata, publicata, nestearsa, firma e aprobata si planul ei activ include `PORTFOLIO_INSPIRATION` (o singura conditie, `visiblePhotoWhere`, folosita peste tot).
- Firma (`COMPANY_PROFILE_EDIT` + cheia): trimite, modifica (inapoi la verificare), retrage. Retragerea si lista merg si fara cheie.
- Inlocuirea pozei proiectului trimite cartonasul inapoi la verificare; stergerea proiectului sterge cartonasul (soft).
- Adminul: filtrul „De verificat”, „Aproba” / „Respinge” cu motiv (3–300 caractere), cu audit. Pozele firmelor nu se publica manual si nu li se schimba imaginea din Admin (409 `INSPIRATION_COMPANY_PHOTO_LOCKED`).
- E-mailul catre firma (punctul 6): evenimentul `inspiration.portfolio_used`, doar e-mail, catre proprietar si manageri, cu cheia `inspiration.portfolio_used:<cerere>:<firma>` (o data pe cerere si firma, si la editare). Contine doar titlurile pozelor si numele firmei; fara titlul, orasul sau id-ul cererii. Nu se trimite pentru cererile directe (partea 2).

**Partea 2 — formularul cu brandul firmei**
- Tabel nou `company_branded_forms` (unul pe firma): `slug` unic, `enabled` (comutatorul adminului), `primary_color` (#RRGGBB), `title_ro` / `title_en`, `welcome_ro` / `welcome_en`. Logo-ul = atasament `BRANDED_FORM_LOGO` (imagine re-encodata, verificata dupa continut, max 2 MB, unul activ).
- Formularul e disponibil doar daca: randul exista, `enabled`, firma e aprobata si nestearsa, planul activ include `BRANDED_REQUEST_FORM`. Altfel ruta publica raspunde la fel pentru slug necunoscut, oprit sau fara plan: „nu e disponibil”.
- Pagina `/f/<slug>`: brandul firmei si „prin Cozyhome”, apoi formularul de cerere obisnuit, cu banda „Cererea merge doar la <firma>, prin Cozyhome”. Aceleasi reguli de date ale clientului ca formularul normal; contul si termenii Cozyhome la ultimul pas.
- Cererea: `requests.direct_company_id` (firma care o primeste in exclusivitate; se goleste la trimiterea in marketplace) si `requests.branded_form_company_id` (de unde a venit; nu se schimba). Legarea se face pe server, la crearea ciornei din pagina firmei; editarea ciornei nu o poate schimba. La publicare formularul se reverifica.
- Celelalte firme nu vad cererea directa nicaieri (marketplace, cautare, notificari de cereri noi, alerte de zona); fara anuntul „nicio firma in zona”.
- **Cum o preia firma — variantă (a), recomandata, IN ASTEPTAREA raspunsului PO:** doar firma tinta o vede, o preia cu „Preia”, la 0 credite; termenul de raspuns, gratia de 30 de minute (PL-2) si persoana atribuita pornesc la preluare. Daca nu o preia sau renunta, clientul vede „Trimite in marketplace”: cererea devine una normala (cu credite), cu data de publicare si expirarea noi. Firma primeste e-mail la sosirea cererii directe.
- Admin: pe pagina firmei, „Formularul cu brandul firmei”: comutatorul, slug-ul, culoarea, textele, logo-ul, linkul. Proprietarul (`COMPANY_PROFILE_EDIT`): aceleasi, fara comutator si fara slug, doar cand formularul e pornit.

**Module**
- `packages/shared`: schemele inspiratiei (trimitere, verificare), ale formularului (slug, setari, raspunsul public), codurile de eroare noi.
- backend: `inspiration` (vizibilitatea, verificarea, `CompanyInspirationService`), `entitlements` (`companiesWithFeature`), `uploads` / `companies` (inlocuirea si stergerea proiectului), `notifications` (e-mailul portofoliului si al cererii directe), modul nou `branded-forms`, `requests` (ciorna, publicarea, trimiterea in marketplace), `marketplace` / `claims` (excluderea si preluarea gratuita).
- frontend: `/inspiration` (filtrul „Firma”), Admin inspiratie (verificarea), portofoliul firmei (randul „Caietul de idei”), `/f/[slug]`, formularul de cerere (banda), Admin firma, setarile firmei, cererea clientului („Trimite in marketplace”), marketplace-ul firmei (eticheta „Cerere directa”).

**Tabele**
- `inspiration_photos`: coloanele de mai sus + enum-urile `inspiration_photo_source`, `inspiration_review_status` (migratie aditiva; randurile vechi = `ADMIN`).
- `company_branded_forms` (nou).
- `requests`: `direct_company_id`, `branded_form_company_id` (UUID NULL, FK `companies`, index).

**Presupuneri**
- „Planul are cheia” = abonamentul activ cel mai nou al firmei, aceeasi regula ca `EntitlementsService.forCompany`.
- Antetul `X-Frame-Options: DENY` si `frame-ancestors 'none'` acopera deja toate paginile, deci si `/f/*`; un test il fixeaza.
- Linkul vechi dupa schimbarea slug-ului raspunde „nu e disponibil” (nu redirectioneaza).

**Plan de test manual**
- Firma Platinum: trimite o poza din portofoliu → Admin o aproba → apare in Caiet cu numele firmei; filtrul „Firma” arata doar ideile ei. Firma trece pe Silver → poza dispare; inapoi pe Platinum → revine.
- Un client foloseste poza intr-o cerere normala → firma primeste e-mailul, fara datele clientului.
- Admin porneste formularul unei firme Platinum, alege slug-ul → `/f/<slug>` arata brandul; clientul trimite cererea → doar acea firma o vede, o preia fara credite. Alta firma din zona nu o vede.
- Firma iese din Platinum → `/f/<slug>` arata „Formularul nu mai e disponibil”.

**Checklist de acceptare**
- [x] o firma fara cheie nu poate trimite poze, iar pozele ei aprobate nu apar public; cu cheia apar dupa aprobare (test integrare, Postgres real)
- [x] e-mailul portofoliului nu contine datele cererii sau ale clientului
- [x] slug-ul: format, unicitate, nume rezervate; linkul vechi nu mai merge
- [x] ruta publica raspunde identic pentru necunoscut / oprit / fara plan
- [x] cererea directa nu apare la alta firma pe nicio ruta; firma tinta o preia la 0 credite
- [x] `/f/*` are antetele anti-incadrare (test)
- [x] toate textele noi exista in RO si EN

**Decizii PO (2026-12-14, prin orchestrator):** (1) preluarea cererii directe — varianta (a), cuvantul PO: „A”: cererea e vizibila doar firmei tinta, la 0 credite, firma apasa „Preia” ca de obicei; termenul, gratia PL-2 si responsabilul pornesc de la preluare. (2) Punctul 10, cuvintele PO: „Cand firma refuza, ii oferim clientului sa isi publice cererea pe marketplace, dar nu o facem automat” — la refuz (renuntare) si la termen depasit clientul vede „Trimite la toate firmele”; cererea devine una obisnuita (cu credite) doar daca clientul o alege, niciodata automat (D-OR-36).

---

## Sprint PR-2 — pregatirea pentru productie: istoricul curat, CI-ul local, imaginea Docker, lista pentru productie

Scrisa in sprintul 18 (2026-12-14), dupa contractul `sprint-delivery`. Fara cod de produs nou: reparatii de CI, documente si verificari.

**1. Obiectivul**
- Istoricul ramurii `ofertare-v3` fara date reale, inainte de trimiterea in depozitul public.
- `main` la zi in ramura (merge, nu rebase), apoi suita completa.
- Pasii din `.github/workflows/ci.yml` rulati local; ce pica se repara.
- Imaginea din `Dockerfile.app` (cu motorul si piscina de calcul PR-1) construita si pornita cu o baza de proba: migratiile se aplica, serverul raspunde, calculul merge.
- Lista pentru productie: `docs/21-ofertare-rapida-v3-productie.md`.
- Push si PR spre `main` doar cu „da”-ul PO (fara unire, fara auto-merge).

**2. Impactul**
- Backend: un test de integrare (PL-3) care pica in CI fara baza de date; `.env.example` (cheia AI documentata, fara valoare).
- Frontend, DB, realtime, securitate, audit: nicio schimbare de cod.
- Istoricul: rescris local (PO, „A”), doar cele 33 de commituri `origin/main..ofertare-v3`.

**3. Fisierele**
- `apps/backend/src/modules/branded-forms/branded-forms.integration.spec.ts`
- `apps/backend/.env.example`
- `docs/21-ofertare-rapida-v3-productie.md` (nou), `docs/20` (aceasta sectiune), `CHANGELOG.md`

**Istoricul (pasul 1).** Scanare automata pe liniile adaugate si sterse din cele 33 de commituri, plus o revizie independenta cu Workflow (4 cititori pe grupe de commituri si un verificator sceptic). Gasite:
1. numele unui distribuitor real, ca exemplu in tabelul `supplier_catalog_items` din `docs/19`, in commitul OR-0 (scos in commitul urmator, dar ramas in istoric);
2. adresa de e-mail personala a autorului in 20 de commituri (aceeasi adresa exista deja in commiturile publice de pe `main`).
Raspunsul PO: „A” = rescrierea istoricului local, cu numele scos si autorul mutat pe adresa noreply GitHub. Facut cu `git filter-branch` doar pe cele 33 de commituri; datele si mesajele raman; arborele final e identic (`git diff` gol intre capatul vechi si cel nou). Revizia a mai notat preturile planurilor din `docs/07` (D-OR-30): sunt preturile platformei, deja in cod (`plan-grid.ts`), lasate asa (PO nu a cerut altceva).

**`main` la zi (pasul 2).** `origin/main` (`a5cccc4`, productia de azi) era deja stramos al ramurii: merge-ul a raspuns „Already up to date”, fara conflicte.

**CI local (pasul 3).** Toti pasii din `ci.yml`, in ordinea lor:
- placeholdere juridice, secrete in arbore, `pnpm install --frozen-lockfile`, `prisma generate`, build shared + pricing, typecheck, lint: trec;
- `test:cov` (backend fara baza) **picase**: `branded-forms.integration.spec.ts` construia clientul Prisma in corpul unui `describe.skip`, care se executa si cand testele se sar, deci fara `TEST_DATABASE_URL` arunca la incarcare. Reparat dupa tiparul celorlalte teste (`url ? createTestPrisma(url).prisma : undefined`); verificat: inainte pica fara baza, dupa e sarit (7 teste), iar cu baza trece;
- frontend, shared, pricing, uneltele de release: trec;
- integrarea pe PostgreSQL (`prisma migrate deploy` de la zero + `jest --runInBand` pe `integration.spec.ts`): trece; `prisma migrate diff --exit-code`: fara diferente;
- `pnpm audit` (productie si complet) la nivel `high`: trec (un HIGH existent e in lista de exceptii din `package.json`, neschimbata);
- testele in browser (Playwright, desktop + mobil): trec. La prima rulare locala serverul `next dev` a cazut la jumatate (memorie), iar proiectul „mobile” a picat cu `ERR_CONNECTION_REFUSED`; rulat din nou singur: trece. Un test desktop instabil local (asteptarea unei imagini), trecut la reincercare, ca in CI (`retries: 1`);
- imaginea Docker, verificarea artefactelor, Trivy, imaginea de backup: vezi pasul 4.
- **CodeQL** (`codeql.yml`): ruleaza doar pe GitHub (pe PR, pe `main` si saptamanal), fara build; nu are pasi locali. De urmarit pe PR: alertele noi din fila Security pentru codul ofertarii.

**Imaginea Docker (pasul 4).** Construita din `Dockerfile.app` dintr-o copie curata a arborelui (`git archive`, cu sfarsituri de linie LF; o copie de lucru Windows are `start-combined.sh` cu CRLF si nu porneste). Verificarea din Dockerfile (motorul `@marketplace/pricing` in runtime) trece. Pornita cu Postgres, Redis, MinIO si Mailpit izolate (secrete efemere): 85 de migratii aplicate (ultima PL-3), `health` si `health/ready` = `ok`, setarile noi oprite (`sizing_source = SCORE`, intervalul si pozele la AI oprite); cu seed-ul si datele demo, o firma Gold intra in cont, creeaza un proiect si `/calculate` raspunde 201 cu totaluri (cu o placa inventata in catalogul firmei; fara ea, raspunsul corect e 400 `NO_SHEET_MATERIAL`). Containerele de proba au fost oprite si sterse. Verificarea artefactelor standalone si imaginea de backup (testul de retentie) trec. **Trivy** a gasit la prima rulare pachete Debian cu fixuri disponibile (perl, util-linux, zlib): stratul `apt-get upgrade` venea din cache-ul local al unui build mai vechi. Construita fara cache (ca in CI), imaginea trece Trivy fara nicio constatare HIGH / CRITICAL si porneste la fel.

**Revizia independenta (Workflow)**: istoricul (4 cititori pe grupe de commituri + un sceptic; vezi pasul 1) si lista pentru productie (2 verificatori pe zone, rulati pe rand din lipsa de memorie, + cate un sceptic). Lista: 3 probleme medii confirmate si reparate in `docs/21` — `QUOTING_TOOL` permite din prima zi datele clientilor din afara platformei (D-OR-13 partea 2 nu are comutator); `AFTER_GRACE` porneste „Vezi datele acum” inainte ca regulile publicate sa descrie penalizarea; aprobarea pozelor din portofoliu contrazice termenii publicati pana la actualizarea lor. Plus 7 mici reparate (memoria workerilor, `ANTHROPIC_BASE_URL` nesetata, `RUN_MIGRATIONS` pornit implicit, rollback-ul migratiilor OR-P, limitele creditelor inainte de `ESTIMATE`, cum ajunge un text juridic pe site, caile din Admin si verificarile de dupa lansare). Reviziile restranse pe pasajele schimbate (un verificator pe rand): runda 1 — 2 medii (importul atelierului aduce si el datele clientilor din afara platformei; valoarea `claim_contact_reveal_policy` de pe productie se verifica, nu se presupune) + 3 mici; runda 2 — 2 medii in formularea noua (variantele pentru `trial_plan` si importul „fara contacte”, pe care codul nu le ofera) + 3 mici; toate reparate in `docs/21`. Runda 3: 1 medie (verificarile de dupa lansare depind de varianta aleasa la `QUOTING_TOOL`), reparata; nimic altceva.

**8. Planul de test manual**: pe productie, dupa lansare, `docs/21` §5.

**9. Checklistul de acceptare**
- [x] istoricul fara date reale (scanare + revizie independenta; rescris cu acordul PO)
- [x] `main` la zi (merge), fara conflicte
- [x] pasii CI trec local (dupa reparatia testului PL-3)
- [x] imaginea Docker porneste: migratii, sanatate, calcul
- [x] lista pentru productie scrisa (`docs/21`) si verificata independent
- [ ] push si PR spre `main` — doar dupa „da”-ul PO

**10. Deciziile PO de dinaintea productiei** (detaliile in `docs/21`):
1. **HOTARAT (D-OR-37, 2026-12-14):** pe platforma nu apar niciodata date despre clientii din afara platformei; cele existente se sterg, iar mutarea atelierului se face cu un „clean import”. Inventarul si planul sprintului de reparatie (inainte de productie): `docs/21` §6. Pana atunci `QUOTING_TOOL` ramane oprit pe productie, iar importul nu se ruleaza. **Implementat in sprintul 18b (sectiunea de mai jos).**
2. **Politica de contact pe productie:** implicitul din cod e acum `AFTER_GRACE` (PL-2); randul `claim_contact_reveal_policy` de pe productie se verifica inainte de lansare si `AFTER_GRACE` se porneste dupa textul nou din regulile firmelor sau constient (`docs/21` §3.1 pasul 5).
3. Textele juridice din `docs/21` §4: le preia PO.

---

## Sprint 18b (DOR-37) — fara date despre clientii din afara platformei; „clean import” (D-OR-37)

Scrisa in sprintul de reparatie 18b (2026-12-14), dupa contractul `sprint-delivery`, inainte de cod. Sursa: `docs/07` D-OR-37 si inventarul din `docs/21` §6. Se face pe `ofertare-v3`, inainte de unire si de productie, si intra in PR-ul #41 (aprobat de PO).

**Inainte de cod: module, tabele, presupuneri**
- Module: `quoting` (proiecte, documente, importul atelierului), `packages/shared` (schemele proiectului), frontend `quoting` (lista, prezentarea, proiectul nou, dialogul schitelor).
- Tabele: `quoting_projects` (se scot `client_name`, `client_email`, `client_phone`, `client_address_text`, `anonymized_at`). Nicio alta tabela.
- Presupuneri (variantele prudente, notate in jurnal; niciuna nu schimba banii sau permisiunile):
  1. **Migratie noua, nu modificarea celei din OR-3.** Migratia OR-3 e deja aplicata pe bazele de dezvoltare si de CI si e pe ramura publica; schimbarea ei ar strica suma de control (`prisma migrate` ar cere resetarea bazelor). Pe productie migratiile v3 nu au rulat: acolo cele doua se aplica una dupa alta, pe un tabel gol. Migratia goleste intai coloanele (`UPDATE … SET NULL`), apoi le scoate.
  2. **PDF-ul ofertei nu contine identitatea clientului, nici la proiectele din cerere.** PDF-ul e un fisier pastrat, pe care il poate descarca oricine din firma vede proiectul; regulile de dezvaluire (D-OR-34: gratia, angajatul neatribuit, pastrarea dupa livrare, cererea stearsa) se schimba in timp, iar un fisier generat odata le-ar ingheta. Datele clientului din cerere se vad doar „live”, pe fisa preluarii (`QuotesService.getClaimContext`), ca pana acum. PDF-ul pastreaza titlul proiectului si caseta de semnatura „Client” goala.
  3. **`anonymized_at` se sterge:** dupa scoaterea coloanelor clientului, proiectul nu mai are date personale prin constructie si niciun cod nu citea coloana.
  4. **Clean import:** nu se citesc `client`, `clientContact`, `proiect` (numele vechi al proiectului, de regula numele clientului) si `note` (text liber); de pe corpuri si camere se scot `observatii`, `materialHint`, `incredere`, notele si cheile de contact (motorul nu le citeste; adaugat dupa revizie); titlul e mereu „Oferta veche <numar>”. Numele camerelor, corpurilor si liniilor extra raman (fara ele paritatea si lista de piese nu se pot verifica); raman in `docs/19` ca limita cunoscuta.
  5. Textul liber si schitele: avertisment in interfata (RO + EN), fara detectare automata. Regula din termenii pentru firme ramane la avocat (`docs/21` §4 randul 2).

**1. Obiectivul**
- Nicio coloana, schema, ruta, ecran, PDF sau import nu mai tine date de contact ale clientilor din afara platformei.
- Dupa sprint, `QUOTING_TOOL` se poate pune pe planuri si importul atelierului se poate rula ca „clean import” (`docs/21` §3.1, §3.4).

**2. Impactul**
- Backend: `QuotingProjectsService` (crearea, editarea, raspunsul fara `client`), `QuotingDocumentsService` + `quoting-documents.html.ts` (oferta fara randul clientului), `ofertare-rapida-import.ts` (clean import, si pentru textul liber de pe corpuri, camere si sabloane; raportul numara ofertele care aveau date de client sau text liber, fara sa le afiseze).
- Shared: `quotingProjectCreateSchema` / `quotingProjectUpdateSchema` fara campurile `client*` (ambele `.strict()`: un camp trimis in plus = 400).
- Frontend: lista proiectelor si prezentarea fara numele clientului; tipul `QuotingProjectDto` fara `client`; avertismentul „nu scrie aici datele clientului” la titlul proiectului nou, in dialogul schitelor (incarcare si nota) si sub campul chatului 3D.
- DB: migratia `20261214220000_dor37_drop_external_client_data` (si titlul neutru + fara `note` pentru proiectele importate inainte de 18b).
- Realtime, audit: nicio schimbare (auditul proiectelor nu copia campurile).
- Securitate: mai putine date personale; PDF-urile deja generate in mediile de dezvoltare raman in storage (migratia nu poate sterge obiecte); pe productie nu exista.

**3. Fisierele**: lista finala in CHANGELOG.

**8. Planul de test manual**
- Firma Gold: proiect nou (avertismentul sub titlu); proiectul nu arata nicaieri campuri de client; PDF-ul ofertei fara randul „Client:”.
- Dialogul schitelor: avertismentul langa incarcare si langa nota; chatul 3D: avertismentul sub camp.
- Importul: `--dry-run` pe exportul anonimizat → raportul numara ofertele cu date de client lasate deoparte; titlurile = „Oferta veche …”.

**9. Checklistul de acceptare**
- [x] coloanele scoase (migratie noua) si `migrate diff` fara diferente
- [x] API: `clientName` / `clientEmail` / `clientPhone` / `clientAddressText` refuzate (400) la creare si editare; raspunsul fara `client`
- [x] PDF-ul ofertei fara datele clientului (si la proiectele din cerere)
- [x] clean import: testul cu valori-santinela in `client`, `clientContact`, `proiect`, `note`, pe corpuri, camere si sabloane nu gaseste nimic in randurile scrise
- [x] avertismentul RO + EN in interfata
- [x] suita completa, CI local, revizia independenta fara nimic mediu sau grav
- [x] `docs/04`, `docs/19`, `docs/21`, CHANGELOG

**10. DECIZIE NECESARA**: niciuna noua. Ramane la PO: regula din termenii pentru firme (avocat, `docs/21` §4 randul 2).

---

## Dupa OR-3: agentul care tine la zi preturile din catalogul comun (proiect separat, D-OR-10)

Stare: **LOC REZERVAT** — proiect separat, nepornit.

**Obiectiv:** un agent citeste site-urile furnizorilor si propune preturi noi pentru `supplier_catalog_items`.

**Ce exista deja din OR-3:**
- pe fiecare articol: sursa pretului (`MANUAL` / `FILE_IMPORT` / `AGENT`), adresa paginii furnizorului (`source_url`), data ultimei verificari (`price_checked_at`);
- loturile de import (`catalog_import_batches`): agentul produce un lot cu sursa `AGENT`, cu aceeasi previzualizare a diferentelor si aceeasi aplicare ca importul de fisier;
- importul manual (CSV / XLSX) ramane rezerva cand agentul nu merge.

**Puncte deschise (DECIZIE NECESARA inainte de pornire):**
- lotul agentului se aplica singur sau asteapta aprobarea PO;
- respectarea termenilor fiecarui site si a `robots.txt`; unele site-uri interzic citirea automata;
- preturile publice nu sunt preturi de distribuitor: cum se marcheaza diferenta (de ex. `ESTIMATED` pana la confirmare).

---

## Dupa OR-4 (sau dupa OR-6): mutarea primei firme
- **PO face exportul** din aplicatia veche (prin API sau copia volumului) si ruleaza scriptul cu `--dry-run`.
- **Pasii:**
  1. citeste raportul de diferente;
  2. ruleaza pe productie;
  3. verifica cateva oferte migrate.
- Aplicatia veche se opreste dupa ce oamenii lucreaza doar in platforma.
- **Nicio data a firmei nu intra in depozit.**
