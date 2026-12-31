# 21. Ofertare Rapida v3 — lista pentru productie (PR-2)

Data: 2026-12-14 (sprintul PR-2). Se aplica la unirea ramurii `ofertare-v3` in `main` si la prima lansare cu ea.
Surse: `docs/07` (D-OR-1…D-OR-37), `docs/19` (integrarea si „Probleme cunoscute dupa …”), `docs/20` (sectiunile sprinturilor).

Documentul nu contine valori: nicio cheie, parola, adresa de baza sau pret real. Pasii pe productie ii face PO; sprintul nu a rulat nimic pe productie.

**Principiul de pornire.** Codul se poate lansa asa cum e: dupa lansare nimic nou nu ajunge la firme sau la clienti fara un pas al PO in Admin (planurile de pe productie nu au inca cheile noi, iar comutatoarele pornesc oprite). Pasii se fac in ordinea de mai jos, fiecare dupa ce conditia lui e indeplinita; unul dintre ei are consecinte juridice chiar daca pare o simpla setare (§3.1 pasul 5); pasul 1 (`QUOTING_TOOL`) nu mai e blocat dupa sprintul 18b (D-OR-37, §6). Productia de azi ruleaza `main` (`a5cccc4`), care e deja inclus in ramura.

---

## 1. Variabilele de mediu noi (serviciul `app`)

Toate sunt optionale: lipsa lor nu opreste pornirea. O valoare in afara limitelor opreste pornirea (validare la boot, `config.schema.ts`).

| Variabila | Rol | Implicit cand lipseste | Limite / observatii |
|---|---|---|---|
| `ANTHROPIC_API_KEY` | cheia platformei pentru Claude (citirea schitelor OR-5, chatul 3D OR-7c) | nesetata = functiile AI arata „nu e disponibil” si nu consuma din limite; nici pachetele de mesaje AI nu se pot cumpara (§3.5) | **Se pune abia dupa politica de confidentialitate actualizata (D-OR-13, §4).** O linie goala = nesetata. Secret: doar in variabilele serviciului, niciodata in depozit. |
| `QUOTING_ENGINE_WORKERS` | cati workeri are piscina de calcul (PR-1) | `min(2, nuclee - 1)` | 1–4 |
| `QUOTING_ENGINE_TIMEOUT_MS` | timpul maxim al unui calcul (coada + calcul); peste el: 503 `QUOTING_ENGINE_TIMEOUT` | 30000 | 1000–120000 |
| `QUOTING_ENGINE_QUEUE_MAX` | lucrari in asteptare pe tot serverul; peste: 503 `QUOTING_ENGINE_BUSY` | 16 | 0–64 |
| `QUOTING_ENGINE_COMPANY_MAX` | lucrari ale unei firme (in coada + in lucru) | 8 | 1–16 |
| `QUOTING_ENGINE_MAX_HEAP_MB` | plafonul heap-ului vechi (old generation) al unui worker | 512 | 128–4096 |

**Memoria containerului.** `QUOTING_ENGINE_MAX_HEAP_MB` plafoneaza doar heap-ul vechi al fiecarui worker; un worker foloseste ceva mai mult (heap-ul tanar, codul, motorul incarcat). Cu valorile implicite (2 workeri × 512 MB) planifica cel putin ~1,2 GB in plus fata de azi pentru serviciul `app`. Numarul implicit de workeri vine din nucleele vazute de container (pot fi ale gazdei); pentru un rezultat previzibil seteaza explicit `QUOTING_ENGINE_WORKERS`. Verifica limita de memorie a serviciului inainte de lansare.

**`ANTHROPIC_BASE_URL` trebuie sa ramana nesetata pe productie.** SDK-ul Anthropic o citeste singur: setata, schitele (si pozele, daca sunt pornite) ar pleca la alta adresa decat Anthropic. Doar testele o folosesc (un Claude fals local).

Nicio alta variabila noua (nici in frontend). Nicio variabila existenta nu si-a schimbat sensul.

## 2. Migratiile, in ordine

Se aplica singure la pornire (`start-combined.sh` → `prisma migrate deploy`): `RUN_MIGRATIONS` e pornit implicit si le sare doar daca e `false` (cum cere un slot standby). Verifica doar ca serviciul `app` nu are `RUN_MIGRATIONS=false`. Primele 11 sunt **aditive**: tabele, coloane nullable sau cu valoare implicita, enum-uri si randuri de setari noi. A 12-a (sprintul 18b, D-OR-37) rescrie titlul si notele proiectelor importate inainte de 18b si scoate 5 coloane din `quoting_projects`, tabel creat de #1 in aceeasi lansare: pe productie ruleaza pe un tabel gol, deci nu pierde nimic. Nicio coloana care exista azi pe productie nu se sterge si nu se rescrie. Rollback-ul e scris in comentariul fiecarei migratii, cu trei exceptii: #12 (18b) nu are rollback, intentionat (datele sterse nu se aduc inapoi, D-OR-37); si doua din OR-P: #3 adauga o valoare de enum, pe care PostgreSQL nu o poate sterge; #4 se anuleaza stergand cele 10 roluri noi din `catalog_roles` (de la `FURNITURE_LEG` la `PRODUCT_WASHBASIN`, cu `company_id` NULL), dar doar cat timp niciun articol (din catalogul comun sau al unei firme) si nicio alegere implicita a unei firme nu folosesc aceste coduri (nu exista cheie straina; ar ramane articole orfane).

| # | Migratia | Ce aduce | Sprint |
|---|---|---|---|
| 1 | `20261210120000_ofertare_or3_data` | 15 tabele noi (catalogul comun, al firmei, roluri, retete, proiecte, versiuni, loturi de import) si 7 enum-uri; rolurile de catalog | OR-3 |
| 2 | `20261212120000_ofertare_or4_2b_documents` | `companies.quoting_managed_see_costs` (pornita implicit, D-OR-26); tabelul `quoting_documents` | OR-4 2b |
| 3 | `20261213120000_ofertare_orp_product_group` | valoarea `PRODUCT` in enum-ul grupelor de catalog (migrare separata: enum-ul nu se poate folosi in aceeasi tranzactie) | OR-P |
| 4 | `20261213120100_ofertare_orp_roles` | rolurile pieselor fara corp si ale produselor (fara articole, fara preturi) | OR-P |
| 5 | `20261213140000_ofertare_or5a_import_sources` | `quoting_import_sources`; un proiect viu pe preluare (index unic) | OR-5a |
| 6 | `20261213160000_ofertare_or5_ai_settings` | setarile `quoting_ai_model` si `quoting_ai_client_photos_enabled` = `false` | OR-5 |
| 7 | `20261213180000_pl2_client_data_reveal` | `claim_slots.client_data_revealed_at` / `_by_user_id` („Vezi datele acum”) | PL-2 |
| 8 | `20261214120000_or8a_request_size_estimates` | `request_size_estimates` (volumul estimat al cererii) | OR-8a |
| 9 | `20261214180000_or8b_estimate_sizing` | `requests.sizing_source` (implicit `SCORE`), `requests.sla_working_days`; setarile marimii si ale intervalului, toate oprite | OR-8b |
| 10 | `20261214200000_pl3_portfolio_inspiration` | coloanele portofoliului in `inspiration_photos` (sursa, verificarea); pozele existente raman `ADMIN` | PL-3 |
| 11 | `20261214210000_pl3_branded_request_form` | `company_branded_forms`; `requests.direct_company_id` / `branded_form_company_id` | PL-3 |
| 12 | `20261214220000_dor37_drop_external_client_data` | da proiectelor importate inainte de 18b (`legacy_number` completat) titlul „Oferta veche <numar>” si le scoate `note` din ciorna; apoi scoate `quoting_projects.client_name` / `client_email` / `client_phone` / `client_address_text` si `anonymized_at` (golite intai); fara rollback, intentionat (D-OR-37) | 18b |

Ultima migratie de pe `main` e `20261130100000_legal_privacy_email`, deci ordinea e liniara. Daca intre timp intra in `main` alte migratii (de ex. ramura cursului BNR), ordinea se verifica din nou la unire.

**Inainte de lansare:** backup-ul bazei (ca la orice lansare cu migratii). Nimic din migratii nu are nevoie de oprirea serviciului.

## 3. Setarile din Admin, in ordinea pornirii

### 3.1 Imediat dupa lansare
1. **Planurile** (D-OR-30; `docs/20` §PL-1, „Pasii pe productie”). Productia are azi planurile vechi, doar cu marketplace. **D-OR-37 (implementata in sprintul 18b):** proiectele de ofertare nu mai primesc si nu mai tin date despre clientii din afara platformei (nume, telefon, e-mail, adresa), iar importul atelierului e „clean import”; deci `QUOTING_TOOL` **se poate pune pe planuri**. Ramane de urmarit regula din termenii pentru firme (§4 randul 2): firma poate scrie totusi astfel de date in titlu, in numele corpurilor sau pe schite, iar interfata o avertizeaza. Admin → Setari → Planuri, pe fiecare plan:
   - numele RO / EN (Silver, Gold, Platinum, provizorii) si pretul fara TVA (hotarat de PO);
   - cheile: Silver = `MARKETPLACE_ACCESS`; Gold = + `QUOTING_TOOL`, `AI_SKETCH_READS`, `AI_3D_CHAT`; Platinum = + `PORTFOLIO_INSPIRATION`, `BRANDED_REQUEST_FORM`;
   - creditele incluse raman 15 / 50 / 120;
   - varianta cu script, doar pentru chei si nume (preturile tot din Admin): `prisma/pl1-plan-grid.ts`, intai fara `--apply` (doar lista schimbarilor), apoi cu `--apply`. Idempotent.
2. **Limitele AI** pe plan (modificabile oricand): `AI_SKETCH_READS` Gold 10 / Platinum 50 pe luna (D-OR-8); `AI_3D_CHAT` Gold 30 / Platinum 150 pe luna (propunerea PL-1, **de confirmat de PO**). Peste limita, firma foloseste mesajele AI cumparate, daca are (D-OR-41, §3.5); cu limita 0 si functia pornita, doar pe ele.
3. **Planul de proba** `trial_plan` (azi `GOLD`, deci proba da Ofertarea si citirile AI): de hotarat de PO odata cu planurile.
4. **Modelul AI** `quoting_ai_model` (implicit `claude-opus-5-5`; Admin accepta doar modele Claude; din 2026-12-23 si `claude-opus-5-6` / `claude-sonnet-5-6`. Opus 5.6 cere pastrarea datelor 30 de zile la Anthropic: de trecut in politica de confidentialitate inainte de a-l alege): Admin → Setari → Oferte si proiecte.
5. **Cand vede firma datele clientului** `claim_contact_reveal_policy` = `AFTER_GRACE` (D-OR-34, PL-2). **Verificat pe 2026-12-17: productia are deja `AFTER_GRACE`** (ruta publica `GET /api/v1/legal/firm-rules`, campul `claims.contactRevealPolicy`), iar PO a hotarat sa ramana asa, cu butonul „Vezi datele acum”. Nu e nimic de schimbat in Admin. Regulile si Termenii pentru firme descriu butonul din versiunea `2026-12-17`, inclusa in aceeasi lansare (§4 randul 5). De facut de PO: anuntul pe e-mail catre firmele deja inscrise (D-E14-2).
6. **Verificare:** pagina Portofel a unei firme arata cele trei planuri; `/quoting` pe o firma Silver arata „Disponibil cu Gold” (dupa ce Gold are `QUOTING_TOOL`; daca niciun plan nu o are inca, o firma Silver vede „Vezi planurile”, ceea ce e corect).

### 3.2 Comutatoarele (toate oprite la lansare)
| Setarea | Ce porneste | Conditia de pornire |
|---|---|---|
| `ANTHROPIC_API_KEY` (variabila, §1) | citirea schitelor si chatul 3D | politica de confidentialitate actualizata cu Anthropic ca destinatar (D-OR-13 partea 1) |
| pachetele de mesaje AI, „Pus in vanzare” la fiecare (Admin → Setari → Abonamente si credite) | firmele vad si pot cumpara mesaje AI (D-OR-41) | cheia de mai sus pusa; textul din Termeni si anuntul de 15 zile (§4 randul 8); pasii: §3.5 |
| `quoting_ai_client_photos_enabled` (Admin → Setari → Oferte si proiecte) | pozele clientului pleaca la Claude, pe langa schitele firmei | aceeasi politica actualizata; pana atunci AI-ul citeste doar schitele firmei si raspunsurile din formular |
| `sizing_source` = `ESTIMATE` (Admin → Setari → Preluari si credite) | creditele din valoarea estimata, marimea S/M/L si termenul din orele de atelier (D-OR-20, OR-8b) | (1) termenii pentru firme actualizati (§4); (2) catalogul comun are preturi de lista; (3) pragurile verificate pe raportul din Admin → Marime proiect; (4) `credit_value_ron`, `claim_cost_min` si `claim_cost_max` verificate pe acelasi raport (`claim_cost_max` = 0 inseamna fara plafon; cu estimarea, valorile pot fi mult mai mari decat cu punctajul). Admin refuza `ESTIMATE` pana sunt completate toate pragurile. |
| `estimate_size_medium_min_hours` / `estimate_size_large_min_hours` | pragurile M / L (implicit 10 / 20 de ore) | ajustate de PO din raportul din Admin, inainte de comutator |
| `estimate_sla_days_small` / `_medium` / `_large` | zilele de raspuns (implicit 3 / 3 / 5) | idem |
| `client_price_range_enabled` (Admin → Setari → Oferte si proiecte) | intervalul orientativ in lei pentru client (D-OR-21) | catalogul comun cu preturi de lista pentru PAL, PFL, cant si feronerie; fraza „orientativ” confirmata de avocat (§4) |

Cererile publicate inainte de comutator raman pe punctaj; cele publicate cu `ESTIMATE` isi pastreaza creditele si marimea (inghetate) si dupa oprirea comutatorului.

### 3.3 Avantajele Platinum (D-OR-36)
- Portofoliul in Caietul de idei: fiecare poza trimisa de firma asteapta aprobarea din Admin → Caietul de idei → „De verificat”. **Primele poze se aproba doar dupa actualizarea termenilor pentru firme** (§4 randul 6): termenii publicati spun azi ca pozele din galerie sunt adaugate si alese de administrator si ca nu exista plasare platita.
- Formularul cu brandul firmei: Admin → firma → „Formularul cu brandul firmei”: comutatorul si slug-ul (`cozyhome.ro/f/<slug>`); merge doar cat planul firmei are `BRANDED_REQUEST_FORM`.

### 3.4 Catalogul comun si prima firma
- Catalogul comun porneste gol. Preturile le pune PO in Admin → Catalog comun (import de fisier sau manual, D-OR-10). Fara el, intervalul clientului si creditele din estimare nu au valori (se intorc singure la punctaj).
- Mutarea atelierului PO din aplicatia veche: scriptul `apps/backend/prisma/import-ofertare-rapida.ts`, intai cu `--dry-run` (`docs/19` §8, sprintul urmator). Nicio data a firmei nu intra in depozit. **„Clean import” (D-OR-37, sprintul 18b):** clientul, contactul, numele vechi al proiectului si notele ofertelor nu se aduc; titlurile sunt „Oferta veche <numar>”; raportul spune doar cate oferte aveau astfel de date. De pe corpuri si camere se scot si observatiile si celelalte texte libere pe care motorul nu le citeste. Se poate rula. **Inainte de scriere**, PO cauta nume de persoane **in fisierul de export** (numele camerelor, corpurilor si liniilor extra raman; raportul nu le listeaza) si le corecteaza acolo (`docs/19` „Probleme cunoscute dupa 18b” pct. 2).

### 3.5 Pachetele de mesaje AI (D-OR-41, 2026-12-30)
- Trei pachete, scoase din vanzare; pana le porneste PO, firmele nu vad nimic despre ele. Pasii din Admin: `docs/24` §7.
- **Nu se pot vinde inaintea politicii de confidentialitate.** Cheia `ANTHROPIC_API_KEY` sta nesetata pe productie pana cand politica numeste furnizorul AI (§4 randul 1), iar fara cheie orice cumparare primeste 409 `AI_MESSAGES_NOT_AVAILABLE` (`AI_NOT_CONFIGURED`).
- Prima comanda, chiar neplatita, inchide drumul inapoi la imaginea dinainte (`docs/24` §9).

## 4. Textele juridice de verificat cu avocatul

In afara randului 5 (text pus pe 2026-12-17), nimic din textele publicate nu s-a schimbat in aceste sprinturi. Propunerile de text stau in `docs/20`, in sectiunile citate.

**Cum ajunge un text aprobat pe site:** textele sunt in depozit (`apps/frontend/src/messages/ro.json` / `en.json`, cheile `Legal.*`), iar versiunea e o constanta in cod (`LEGAL_TERMS_VERSION`, `packages/shared/src/legal.ts`). Textul aprobat de avocat se pune printr-un sprint mic: textele RO + EN, versiunea noua, hotararea despre reacceptarea de catre utilizatorii existenti (`legal_reaccept_existing_users`), apoi lansarea. Abia dupa lansarea lui se pornesc comutatoarele din §3.2 care depind de el.

| # | Textul | Ce trebuie acoperit | Blocheaza | Unde e propunerea |
|---|---|---|---|---|
| 1 | **Politica de confidentialitate** (D-OR-13 partea 1) | Anthropic ca destinatar al schitelor firmei si, separat, al pozelor clientului: tara, temeiul, pastrarea | cheia `ANTHROPIC_API_KEY` si `quoting_ai_client_photos_enabled` | `docs/07` D-OR-13; `docs/20` §OR-5 |
| 2 | **Clientii din afara platformei** (D-OR-13 partea 2; HOTARAT prin D-OR-37: nu se pastreaza deloc; codul implementat in 18b) | regula din Termenii pentru firme ca firma nu introduce date ale clientilor sai din afara platformei (titlu, ciorna, schite) | nimic tehnic (dupa 18b platforma nu mai cere si nu mai tine astfel de date); textul intareste avertismentul din interfata | `docs/07` D-OR-13, D-OR-37 |
| 3 | **Termenii pentru firme: creditele si marimea din estimare** (D-OR-20, OR-8b) | costul preluarii din valoarea estimata (de regula 1 credit / 1.000 lei), marimea si termenul din orele de referinta, caracterul orientativ | `sizing_source = ESTIMATE` | `docs/20` §OR-8, „Propunere de text pentru termenii firmelor” |
| 4 | **Intervalul pentru client** (D-OR-21) | fraza „orientativ, ofertele firmelor pot diferi” nu creeaza o obligatie de pret | `client_price_range_enabled` | `docs/20` §OR-8 |
| 5 | **Perioada de gratie si „Vezi datele acum”** (D-OR-34, PL-2) | datele clientului ascunse 30 de minute; „Vezi datele acum” inchide renuntarea gratuita; contactele firmei ajung la client in acelasi moment | **text pus in pagini pe 2026-12-17, la cererea PO** (`LEGAL_TERMS_VERSION` = `2026-12-17`), neverificat de avocat; ramane anuntul cu 15 zile inainte catre firmele deja inscrise (D-E14-2) | `Legal.firmRules`, `Legal.firmTerms`; `docs/20` §PL-2 |
| 6 | **Termenii pentru firme: avantajele Platinum** (D-OR-36) | cererea directa gratuita (0 credite) cu regulile obisnuite de termen si penalizare; pozele din portofoliu publice cu numele firmei (termenii de azi, `firmTerms` ranking.b si content.b, spun ca galeria e aleasa de administrator si ca nu exista plasare platita); trimiterea in marketplace doar la alegerea clientului | aprobarea pozelor din portofoliu (§3.3) si promovarea Platinum | `docs/07` D-OR-36; `docs/20` §PL-3 |
| 7 | **Termenii pentru firme: pozele de pe site-ul firmei** (D-E15-3) | acordul firmei pentru copierea pozelor, retragerea, garantia drepturilor | `company_site_photos_enabled` | `docs/22-poze-site-firma.md` §3 |
| 8 | **Termenii pentru firme: pachetele de mesaje AI** (D-OR-41) | ce se cumpara, cand se pot folosi, ca nu expira si nu se ramburseaza; ce se intampla cu ele la inchiderea contului; Termenii publicati numesc doar abonamentele si pachetele de credite | punerea pachetelor in vanzare (§3.5) | `docs/24-pachete-mesaje-ai.md` §11 |

## 5. Dupa lansare: verificari rapide
- `GET /api/v1/health/ready` raspunde `ok`; jurnalul de pornire arata migratiile aplicate si „SMTP verify ok”.
- Ofertarea, dupa pornirea `QUOTING_TOOL` (§3.1 pasul 1): o firma Gold: `/quoting` → proiect nou cu cel putin un corp → calcul; sub titlul proiectului nou apare avertismentul „Nu scrie aici datele clientului”; PDF-ul ofertei nu are randul „Client:”. Firma are nevoie de cel putin o placa in catalog; fara ea raspunsul corect e 400 `VALIDATION_ERROR` cu `details.pricing = NO_SHEET_MATERIAL` (motorul a rulat). Un 503 (`QUOTING_ENGINE_TIMEOUT` / `QUOTING_ENGINE_BUSY`) la un singur utilizator inseamna o problema a piscinei.
- Admin → Marime proiect: raportul se calculeaza la deschidere, pe ultimele 200 de cereri publicate. Volumele care lipsesc apar „necalculate” si se completeaza in fundal (coada `request-size-estimate`), apoi la reincarcare.
- Probleme mici cunoscute, ramase dupa fiecare sprint: `docs/19`, sectiunile „Probleme cunoscute dupa …”.

## 6. D-OR-37: datele clientilor din afara platformei (sprint de reparatie INAINTE de productie)

Decizia PO (`docs/07` D-OR-37): pe platforma nu apar niciodata date despre clientii din afara platformei. Ce exista se sterge, iar mutarea atelierului se face cu un „clean import”.

**Stare: IMPLEMENTAT in sprintul de reparatie 18b (2026-12-14, `docs/20` §18b), in PR-ul #41.** Dupa el, `QUOTING_TOOL` se poate pune pe planuri (§3.1 pasul 1) si importul se poate rula (§3.4). Inventarul si planul de mai jos raman ca istoric; abaterile de la plan sunt in §6.3.

### 6.1 Unde intra sau stau azi aceste date (inventar)
| Loc | Ce contine | Pe unde intra / iese |
|---|---|---|
| `quoting_projects.client_name`, `client_email`, `client_phone`, `client_address_text` (schema Prisma, migratia OR-3) | numele, e-mailul, telefonul, adresa clientului | intra: crearea si editarea proiectului (`QuotingProjectsService`, liniile cu `clientName` / `clientEmail` / `clientPhone` / `clientAddressText`); iese: raspunsul proiectului (`client: {…}`) |
| `packages/shared/src/quoting.schemas.ts` (crearea si editarea proiectului) | cele 4 campuri `client*`, optionale | validarea cererilor API |
| `apps/frontend/.../quoting/_components/workspace.tsx`, `presentation.tsx`, `hooks/use-quoting.ts` | campurile clientului in spatiul de lucru si numele clientului in prezentare | formularul firmei |
| Documentele generate (`quoting-documents.service.ts` → `quoting-documents.html.ts`, randul „Client: … Adresa: …”) | numele, telefonul, e-mailul, adresa in PDF-ul ofertei | fisierele PDF deja generate stau ca atasamente `QUOTING_PROJECT` in storage |
| Importul atelierului: `apps/backend/prisma/import-ofertare-rapida.ts` + `src/modules/quoting/ofertare-rapida-import.ts` | copiaza `client`, `contact.telefon` / `email` / `adresa`; titlul proiectului cade pe numele clientului cand oferta veche nu are nume de proiect | rularea scriptului (`docs/19` §8) |
| Titlul proiectului (`quoting_projects.title`) si textul liber din ciorna (`draft`, versiunile inghetate `quoting_project_versions.data`, trigger fara UPDATE) | firma poate scrie acolo numele sau datele clientului | camp liber; nu se poate bloca sigur, doar prin text de ajutor si termeni |
| Atasamentele proiectului (schitele firmei, citite de AI: `quoting-ai.service.ts`) | schitele pot avea pe ele numele / adresa clientului | incarcarea de catre firma |
| `quoting_projects.anonymized_at` | coloana exista, dar niciun cod nu o foloseste | — |

### 6.2 Planul sprintului de reparatie (propunere; de confirmat de PO la pornire)
1. **Coloanele:** o migratie care goleste si apoi scoate `client_name`, `client_email`, `client_phone`, `client_address_text` din `quoting_projects` (si `anonymized_at`, daca nu mai are rost). Schema shared, DTO-urile, raspunsul API si ecranele nu mai au campurile clientului. Un camp trimis in plus e refuzat de validarea globala (`forbidNonWhitelisted`).
2. **Proiectele din cereri:** PDF-ul si prezentarea iau datele clientului din cerere, prin regulile de dezvaluire existente (D-OR-34). Pentru proiectele fara cerere nu apare nimic, doar titlul proiectului.
3. **PDF-urile deja generate** cu date de client: se regenereaza sau se sterg (pe productie nu exista inca, deoarece `QUOTING_TOOL` e oprit).
4. **Clean import:** scriptul de import nu mai citeste `client` / `contact`, iar titlul cade pe numarul proiectului (nu pe numele clientului). Un test confirma ca niciun camp de contact nu ajunge in baza. `--dry-run` raporteaza ofertele care aveau date de client si ca au fost lasate deoparte.
5. **Textul liber si schitele:** text de ajutor langa titlu, ciorna si incarcare („fara datele clientului”) si o regula in termenii pentru firme. Nu exista o blocare automata sigura; e de hotarat de PO daca e suficient.
6. **Docs:** `docs/04`, `docs/19` §8, `docs/21` §3.1 / §3.4, CHANGELOG.
7. **Verificare:** suita completa + integrarea; dupa migratie, `migrate diff` fara diferente.

### 6.3 Ce s-a facut (18b) si abaterile de la plan
- Pasii 1, 4, 6, 7 ca in plan. Migratia e noua (#12 in §2), nu o modificare a celei din OR-3 (aplicata deja pe bazele de dezvoltare si de CI; suma ei de control ramane aceeasi). Coloanele se golesc intai, apoi se scot; `anonymized_at` scos si el (niciun cod nu-l citea, iar proiectul nu mai are date personale).
- **Pasul 2 (abatere, varianta prudenta):** PDF-ul ofertei **nu** contine identitatea clientului nici la proiectele din cerere. PDF-ul e un fisier pastrat, descarcat de oricine din firma vede proiectul; regulile de dezvaluire (D-OR-34) se schimba in timp, iar un fisier generat le-ar ingheta. Clientul unei cereri se vede doar pe fisa preluarii, ca pana acum. Prezentarea si lista proiectelor nu mai arata numele clientului.
- **Pasul 3:** pe productie nu exista PDF-uri; in mediile de dezvoltare, cele vechi se inlocuiesc la regenerare.
- **Pasul 4 (extins):** importul nu aduce nici numele vechi al proiectului (`proiect`, de regula numele clientului), nici notele ofertei (`note`), nici textul liber de pe corpuri si camere (`observatii`, `materialHint`, notele, cheile de contact); titlul = „Oferta veche <numar>”. Migratia da acelasi titlu si scoate notele din ciorna proiectelor importate inainte de 18b (doar in mediile de dezvoltare).
- **Pasul 5:** avertisment RO + EN sub titlul proiectului nou, langa incarcarea schitei, la nota pentru AI si sub campul chatului 3D. Fara detectare automata; ce ramane posibil: `docs/19` „Probleme cunoscute dupa 18b”. Regula din termeni ramane la avocat (§4 randul 2).
