# 20. Ofertare Rapida v3 — sprinturile OR-1…OR-7

Data: 2026-12-10. Stare: **PROPUNERE** (Sprint OR-0).
- Documentul de integrare: `docs/19-ofertare-rapida-v3-integrare.md`.
- Deciziile: `docs/07`, D-OR-1…D-OR-14.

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
| OR-4 | Spatiul de lucru al firmei | OR-2, OR-3 | — |
| OR-5 | AI (schita) + import din cerere | OR-3, OR-4 | D-OR-8 (plan, citiri, furnizor), D-OR-13 (confidentialitate) |
| OR-6 | Oferta trimisa clientului | OR-5 (importul) | D-OR-9 (3D sau imagini) doar pentru atasamentele 3D |
| OR-7a | 3D: vizualizare | OR-2 (`layoutCorp`), OR-4 | — |
| OR-7b | 3D: planificator | OR-7a | — |
| OR-7c | 3D: chat AI | OR-7b, OR-5 | D-OR-8 |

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
- Calculul pe loc ruleaza in browser cu `@marketplace/pricing`, doar pentru cine are `QUOTING_COSTS_VIEW`. Ceilalti folosesc `POST /calculate`.
- Pretul pe loc prin `POST /calculate` (cine nu vede costurile) aduna modificarile: ciorna intreaga la fiecare apel, cel mult un apel in curs, cel putin 3 s intre apeluri, iar la 429 asteapta `Retry-After`. Altfel limitele din OR-3 (20 de calcule pe minut pe membru) se recalibreaza cand se construieste OR-4 (OR-3 runda 4).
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
   - necesarul pe furnizor, cu coduri.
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
  - preturile de cost ascunse in interfata si in retea, dupa permisiune;
  - fara date de contact ale clientilor din platforma.

**Plan de test manual**
- La 1366 × 768: un corp de baza cu usi se editeaza complet fara scroll in panou.
- Modificarea in bloc: fronturile corpurilor de sus trec pe MDF → doar acele piese isi schimba materialul si pretul.
- Asistentul: o firma noua ajunge la o bucatarie exemplu cu pret, fara ajutor (tinta de timp de confirmat de PO).

**Checklist de acceptare**
- [ ] niciun scroll in panou la 1366 × 768, pentru corpul de baza cu usi
- [ ] lista arata materialul, eticheta de categorie, feroneria, orele si avertizarea ca text
- [ ] modificarea in bloc atinge doar selectia
- [ ] desenul frontal si pretul vin din aceleasi cifre (`layoutCabinet`)
- [ ] documentele sunt date prin adrese presemnate; niciun fisier servit de Nest
- [ ] RO + EN complete; scurtaturile functioneaza
- [ ] un angajat fara `QUOTING_COSTS_VIEW` nu vede costuri nici in interfata, nici in retea

**DECIZIE NECESARA:** niciuna noua.

---

## Sprint OR-5 — AI (schita) si importul din cererea clientului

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
- [ ] cheia AI exista doar pe server; nu ajunge in browser sau in jurnale
- [ ] limita lunara se respecta, inclusiv la apeluri simultane; esecul furnizorului restituie citirea
- [ ] raspunsul AI trece prin zod; un raspuns invalid nu atinge proiectul
- [ ] a doua apasare pe „Adauga” nu dubleaza corpurile
- [ ] importul cere un loc de preluare activ (403 `QUOTING_REQUEST_NOT_CLAIMED` altfel)
- [ ] niciun camp de contact al clientului in proiectul importat
- [ ] Politica de confidentialitate actualizata inainte de pornirea pe productie

**DECIZIE NECESARA:** D-OR-8, D-OR-13.

---

## Sprint OR-6 — oferta ajunge la client

**Obiectiv:** o versiune inghetata pleaca drept `Quote` / `QuoteVersion` pe cererea clientului, prin regulile existente, cu descrierea pe camere si PDF-ul de detaliu.

**Module:**
- `quoting`: `QuotingSendService`;
- `quotes`: fara tabele noi; PDF-ul poate primi sectiunea „Detaliu pe camere”;
- frontend: ecranul de trimitere.

**Tabele:** `quoting_project_sends` (creat in OR-3).

**Presupuneri**
- Unealta nu ocoleste nicio regula a ofertelor: loc activ, cerere deschisa, `EMPLOYEE_MANAGED` nu poate, permisiuni pe campuri, cel mult 3 versiuni, `revise` / `reoffer` / `extra` doar in conditiile lor.
- Detaliul pleaca fara datele de contact ale firmei (`docs/03` e1-1).

**Livrabile**
1. **`GET /send-options`:** calea posibila (create / revise / reoffer / extra / niciuna), cu motivul pe ecran.
2. **Completarea campurilor** (`docs/19` §7.2):
   - pretul dupa regimul de TVA (TVA 0 la firma neplatitoare);
   - moneda cu cursul inghetat;
   - `roomPrices` doar daca toate camerele sunt legate;
   - termenul din manopera A;
   - transport si montaj;
   - valabilitatea;
   - descrierea generata si editabila (≤ 5000, fara suruburi).
3. **PDF-ul „Detaliu oferta”** din versiune, ca atasament `QUOTE_VERSION` (≤ 5). Imaginile 3D doar dupa D-OR-9.
4. **Dupa trimitere:**
   - `quoting_project_sends`, proiectul in `SENT`;
   - notificarile existente ale ofertelor, neschimbate.

**Impact**
- **Backend:** apeluri catre `QuotesService`; idempotenta pe trimitere.
- **Securitate:** fara date de contact ale firmei in fisiere sau in descriere.
- **Audit:** trimiterea.

**Plan de test manual**
- Firma preia o cerere, importa, calculeaza, ingheata si trimite → clientul vede oferta cu pretul, descrierea si PDF-ul.
- Clientul cere o modificare → firma poate trimite o versiune noua (`revise`). Fara cerere de modificare → butonul explica de ce nu se poate.
- Firma neplatitoare de TVA → `NOT_VAT_PAYER`, pret fara TVA.

**Checklist de acceptare**
- [ ] nicio cale de trimitere in afara regulilor `QuotesService` (teste pe fiecare cale)
- [ ] pretul trimis e egal cu totalul versiunii inghetate, in regimul de TVA ales
- [ ] suma `roomPrices` = pretul, la ban; lipseste cand legatura camerelor nu e completa
- [ ] descrierea si PDF-ul nu contin date de contact ale firmei
- [ ] a doua trimitere cu aceeasi cheie nu creeaza o a doua versiune

**DECIZIE NECESARA:** D-OR-9 (doar pentru 3D in oferta). Observatia D-OR-14 ramane in afara sprintului.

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
  - [ ] fiecare panou platit apare o data
  - [ ] culorile vin din catalog
  - [ ] ≥ 30 fps pe GTX 1070 la bucataria in L, la nivelul „calitate” (prag propus, de confirmat)
  - [ ] fara randare cand scena nu se schimba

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
  - [ ] o modificare invalida e refuzata fara efect
  - [ ] fiecare modificare poate fi anulata
  - [ ] consumul e numarat

**Impact**
- **Frontend:** majoritatea.
- **Pachetul:** pozitiile.
- **Performanta:** verificata pe placa video.

**DECIZIE NECESARA:** D-OR-9 (daca 3D-ul ajunge si la client), D-OR-8 (consumul chatului).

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
