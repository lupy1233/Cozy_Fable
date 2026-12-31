# 23. Productia: corpul in 3D, debitarea si gaurirea

Data: 2026-12-25. Cererea PO: „cea mai buna aplicatie de ofertare care sa imi creeze si corpurile in 3D si sa le pot oferi
firmelor si programul de debitare si cel de gaurire”, legata cu Studioul 3D al site-ului si cu functia „3D Builds” din Claude.

Stare: prima forma e pe cozyhome.ro din 2026-12-26 (cererea de unire 48). Lucrul pe pasi, camera intreaga, „Vezi in camera ta” si
Studioul refacut (§2.3–2.5, §3.2, §6.5, §8.3) sunt din 2026-12-28 (D-OR-39). Hotararile luate fara PO sunt in §10, fiecare cu varianta
aleasa. **Nicio masina reala nu a rulat inca un fisier de aici** (§6.3).

---

## 1. Pe scurt

1. **Un singur corp.** Modelul de productie se face din rezultatul motorului care a dat pretul: exact placile platite, cu locul
   lor in spatiu. Din el pleaca toate: vizualizatorul 3D, desenele, lista, planul de debitare, gaurile si fisierele.
2. **Pretul vine din acelasi corp.** Planul nou de debitare nu intra in calculul ofertei. Regulile de constructie ale firmei (§11), da:
   dupa ele se face corpul platit.
3. **Ce primeste firma** in proiect, la „Productie”: ordinea lucrului, de la hotarari la livrare; camera si corpul in 3D cu piesele
   departate, gaurile vizibile si montajul pas cu pas; planul de debitare pe placi, taietura cu taietura; desenul de gaurire al
   fiecarei piese, grupa cu grupa; fisele si etichetele in PDF; fisierele pentru masini, listele pentru programele de debitare si
   corpul in STEP.
4. **Reguli proprii.** Fiecare firma isi alege imbinarea, balamalele, politele, manerele si glisierele (pagina „Reguli”).
5. **Fara cote ghicite.** Ce nu are o fisa sigura e oprit la inceput si apare ca „dupa sablon” (§4).

## 2. Cum circula datele

```
ciorna / versiunea inghetata ──► motorul v2 (pretul) ──► panouri[]  (placile platite)
                                                             │
                        production/arrangement.ts            │  unde stau usile, sertarele, politele
                        production/assembly.ts  ◄────────────┘  locul exact al fiecarei placi
                        production/joinery.ts + hardware.ts     gaurile, dupa regulile firmei
                        production/validate.ts                  verificarile (§5)
                        production/model.ts                     repere, cantitati, amprenta
                          │            │              │
                 optimizer.ts     programs.ts     export/*
                 placi, taieturi  masa masinii    MPR, CIX, XXL, TCN, KDT, DXF, STEP, liste, ZIP, desene, PDF
```

- Codul sta in `packages/pricing/src/production` (fara dependinte, determinist, merge si in browser). Acelasi pachet
  calculeaza pe server, in workerul motorului, si in teste.
- Desenul din oferta (`v2/layout.ts`) ia inaltimile din acelasi `arrangement.ts`: ce aproba clientul e corpul care se gaureste.
- **Amprenta** (8 semne, ex. `F12E1857`) e aceeasi in pagina, pe fise, pe etichete, in numele dosarului cu programe si in
  `CITESTE.txt` (in fisierul unei masini nu are un loc sigur). O schimba tot ce schimba o placa: o gaura mutata cu 0,01 mm,
  fibra, formatul placii, panza, marginea, latura de intoarcere, cota programelor. Doua amprente diferite = hartii si fisiere din
  calcule diferite; nu se amesteca.

### 2.1 Rute

| Ruta | Ce face | Cine |
|---|---|---|
| `POST /quoting/projects/:id/production` `{ draft? }` | modelul, planul si regulile, din ciorna de lucru | orice membru cu `QUOTING_USE` |
| `GET /quoting/projects/:id/versions/:versionNo/production` | la fel, dintr-o versiune inghetata | la fel |
| `PUT /quoting/rules` `{ production: { … } }`, `PATCH /quoting/rules/answers` (§11.4) | regulile de productie ale firmei; raspunsurile ei, unul cate unul | cine poate schimba regulile |
| documentele `production_sheets_pdf`, `production_labels_pdf` | fisele si etichetele unei versiuni; la cerere `options.labels` (ordinea pe corpuri, a taierii sau a furnizorului, cota de taiat, cod de bare pe toate piesele) sau `options.sheets` (doar totaluri si reguli, debitare, corpuri si montaj, gaurire); fara `options`, hartia obisnuita | prin documentele existente |

Raspunsul nu are preturi si nici datele clientului, deci il primesc si angajatii care nu vad costurile. Fisierele pentru masini
se fac in browser, din acelasi raspuns.

**Preturile nu asteapta dupa productie.** Calculele de productie lasa un worker liber (cand sunt cel putin doi), preturile trec
inaintea lor la rand, iar limitele se numara separat; o productie care a asteptat o treime din timpul ei trece in fata, dar un
pret asteapta cel mult dupa una. Fisele si etichetele se fac pe rand, unul odata, in Chrome-ul lor; o firma are cel mult doua in
lucru si la rand, randul are cel mult opt, iar cine asteapta peste doua minute primeste „serverul e ocupat”, cu reincercare. Un
Chrome incremenit e oprit dupa cel mult o jumatate de minut la deschiderea paginii si nu mai tine randul celorlalti.

### 2.2 Baza de date

- Coloana noua `company_pricing_rules.production JSONB NOT NULL DEFAULT '{}'`: raspunsurile firmei. O cheie scrisa e un raspuns,
  chiar daca e egala cu pornirea (§11.1).
- La inghetarea unei versiuni, regulile de productie intra in fotografia ei, langa materiale: toate, si cele implicite, ca
  gaurile unei versiuni sa nu se schimbe nici cand schimbam noi o valoare implicita. Versiunile vechi, fara ele, folosesc
  regulile de acum ale firmei, iar pagina o spune.
- Tot in fotografie sta `arrangement`: numarul regulilor dupa care stau usile, sertarele si balamalele (`ARRANGEMENT_VERSION`,
  azi 2). O versiune fara el e trimisa inainte de aceste reguli: `versionDraft` ii pune corpurilor, doar la citire, semnul
  `asezareVeche`, deci clientul vede exact imaginea primita atunci, iar gaurirea o urmeaza cat se poate (sertarul jos,
  balamalele pe sarite). Cine schimba aceste reguli creste numarul si pastreaza regulile vechi.
- O greseala doar de desen (o placa pusa in alt loc decat cel in care se monteaza sau care lipsea din imagine) se repara fara
  numar nou: pretul, placile, gaurile si hartiile raman. Asa s-au mutat pe 2026-12-28 foaia 2 si latura de la capatul bratului al
  doilea al coltului, panourile de capat si umplerile, iar blatul coltului, desenat pana atunci doar peste primul brat, le acopera
  acum pe amandoua. Versiunile trimise dupa 26 decembrie se vad asa. Cele de dinainte raman cum au fost trimise; doar ferestrele
  3D pun la locul lor usile si latura coltului si fronturile fara corp (`settleRoom`).
- `quoting_documents`: doua feluri noi de document.

### 2.3 Pagina „Productie”: fluxul de lucru

Pagina se deschide pe fila **„Flux”**: sapte statii, in ordinea in care se lucreaza. Fiecare statie spune ce are de facut, din datele
proiectului, si are o singura actiune; pe toata pagina e un singur buton principal, care urmeaza lucrul: intai ce e de hotarat, apoi
inghetarea versiunii, apoi statiile.

| Statie | Ce face |
|---|---|
| Hotaraste | verificarile ca hotarari: cate un card, cu locurile din proiect si butonul spre regula sau piesa lui |
| Cumpara materiale | placile pe material (cele din planul de debitare, cu o rezerva aleasa de om), metrii de cant fara pierderi, piesele gata facute, feroneria numarata din model; documentul „Necesarul pe furnizor” |
| Taie | placile, taietura cu taietura (§2.4) |
| Cantuieste | intai cantul de 2 mm; placile la fel, impreuna; laturile in cuvinte, cu lungimea lor si desenul placii ca pe eticheta |
| Gaureste | piesele, grupa cu grupa (§2.4). Statia trece inaintea cantului cand regula firmei e „intai gaurirea” |
| Monteaza | corpul in 3D, pas cu pas (§3.1) |
| Livreaza | corpurile pe camere, cu ce se agata, ce se prinde de perete si ce se prinde la montaj fara sa aiba corp (fronturi, panouri, fasiile de cornisa); „Aduna corpul” = placile, feroneria si observatiile unui corp |

- **E sfat, nu lacat**: orice statie se deschide oricand. O piesa cu eroare nu e oferita la taiat sau la gaurit, oriunde ar aparea.
- **Programul nu tine evidenta atelierului** (ce s-a taiat, cine, cand). Pagina tine minte doar unde a ramas omul in vizita aceea, si doar
  cat calculul are aceeasi amprenta.
- Celelalte file: Verificari, Debitare, Gaurire, Corpuri, Fisiere. Pe telefon stau jos, la degetul mare.
- **„Cauta piesa dupa cod”** merge din orice fila (tasta „/”): `C15-08`, `c15 8`, `C15-03_2` (a doua fata), `C15`, `P036` sau cuvinte. Un
  cititor de coduri care scrie ca o tastatura merge fara sa fie cautat campul. „O piesa” raspunde la „ce e placa asta?”: codul mare, cota
  finita si cota de taiere, cantul in cuvinte, gaurile, perechea in oglinda, de ce se prinde si pe ce placa e. La o piesa cu eroare spune
  intai sa nu fie taiata si nu ii arata cota de taiere. Un cod din alt calcul se spune, nu se potriveste „pe aproape”.

### 2.4 „Pe rand”: la fierastrau si la masina de gaurit

- **Debitarea** (`production/saw-steps.ts`): fiecare taietura a planului, in ordinea unui fierastrau de panouri: ce placa e in mana,
  cat se pune la opritor, ce iese (codul, cota, cantul, unde merge) si ce ramane de taiat. Functia arunca o eroare cand o taietura ar
  trece printr-o piesa sau ar lasa o piesa netaiata: mai bine nimic decat o ordine gresita. O taietura fara numar poate avea opritor;
  doar indreptarea marginii nu are.
- **Gaurirea** (`apps/frontend/src/lib/quoting/drill-steps.ts`): intai cum se pune placa pe masa (ce fata e in sus, ce muchie e spre om), apoi
  cate o grupa de gauri cu acelasi burghiu si aceeasi adancime, apoi intoarcerea placii. Fiecare cota spune muchia de la care se
  masoara, cu numele din desen („Y, de la muchia din FAȚĂ”), iar un semn mic arata in ce parte sta muchia aceea acum: la o placa
  intoarsa, muchia DREAPTA e la stanga omului. Cand aceeasi piesa sta altfel in doua corpuri si niciun nume nu e bun la amandoua, se
  spune directia („dinspre tine”). Sub cote stau observatiile grupei, aceleasi ca pe fisa (§2.6): opritor, proba pe un rest, tesirea,
  restul de dedesubt.
- **Modul la masina**: tot ecranul, negru pe alb, cifre care se citesc de la un metru, butoane mari; ecranul nu se stinge; un cod citit
  sare la piesa lui. Pe laptop si pe tableta culcata un pas se vede intreg, cu observatiile lui, fara derulare.
- „Tot planul” si „Tot desenul” raman vederile obisnuite. Deasupra tabelului de gauri scrie de la ce muchii se masoara X, Y si Z, cu
  aceleasi cuvinte ca la „Pe rand”.
- **Cine nu vede ecranul** aude la fiecare grupa burghiul, adancimea, muchiile, cotele si observatiile; peste 8 gauri la rand, prima,
  ultima si pasul dintre ele.

### 2.5 Hartiile, etichetele si pachetul

- **Din server, in PDF** (o versiune inghetata): etichetele, in ordinea corpurilor, a taierii („Placa 3 din 10 / piesa 7 din 21”) sau a
  listei furnizorului, cu cota de taiat unde difera si cod de bare pe toate piesele; fisele, toate sau doar ale unei statii. Alegerea e in
  numele fisierului. Fara alegeri, hartiile ies octet cu octet ca inainte. Orice alegere la etichete aduce si semnele „NU TAIATI INCA”
  (piesa cu eroare) si „NU SE TAIE CA IN PLAN” (alta cota buna decat cea din plan).
- **Din browser, pe A4**: cantuirea, „Aduna corpul”, lista de livrare, fisa de primire. Au numarul proiectului, versiunea, amprenta si data;
  o ciorna scrie pe fiecare pagina ca nu e pentru productie. Titlul proiectului nu apare, pentru ca poate avea numele clientului (D-OR-37).
- **Pachetul de productie**: un ZIP cu `1-debitare`, `2-gaurire`, `3-modele-3D` si `CITESTE.txt` (amprenta, ordinea lucrului, piesele cu
  erori). Fisierele sunt aceleasi cu cele descarcate separat. PDF-urile nu intra: le face serverul, dintr-o versiune inghetata.
- **Debitare in alta parte**: lista de trimis, un mesaj gata scris si fisa de primire, pentru firmele care taie la altcineva.

### 2.6 Fisele spun in cuvinte cum se face piesa (2026-12-28)

Desenul si programul raman cele de dinainte. Langa ele, fisa spune ce are omul de facut (`production/work.ts` = doar coduri si numere,
`production/export/work-texts.ts` = propozitiile, RO si EN):

- **Sub fiecare desen de gaurire**: cota de taiat si cantul („Tăiați la 732 × 292 mm; cant de 2 mm de jur împrejur; iese 736 × 296.”), apoi
  cate un rand pe grupa de gauri, cu litera din desen: cate, ce burghiu, cat de adanc, pentru ce si **de la ce muchie se masoara**, pe
  numele muchiei din corp (FAȚĂ, SPATE, SUS, JOS). Coordonatele masinii stau in urma, mic.
- **Ce se greseste usor** e scris ingrosat la piesa lui: „doar laterala asta” (perechea in oglinda nu are gaurile), opritor cand raman cel
  mult 6 mm de placa, incercare pe un rest la burghiele mari. Ce e la fel la toate piesele (rest dedesubt, burghiul drept in muchie) se
  spune o singura data, la inceput.
- **„Burghiele de pregătit”**: toate burghiele comenzii, cu numarul de gauri si adancimea cea mai mare; cand firma are regula tesirii, si
  tesitorul, cu numarul gaurilor lui (lucru de mana, nu intra in totalul gaurilor).
- **Feroneria** are marimea si gaurile ei (boltul de excentric cat gaura lui din reguli; diblul de 30 mm doar unde cele doua gauri sunt
  facute pentru el), iar cantul e spus si in cuvinte.
- **Montajul** spune cate suruburi, dibluri sau excentrice leaga doua piese si ce se verifica (diagonalele, talpile la aceeasi inaltime,
  suporturile politei la acelasi nivel, balamaua de sus prima, corpul ingust prins inainte de usi). Langa pasul suruburilor de la spate
  scrie si cam cate intra de jur imprejur.

**Un numar din cuvinte e mereu numarul din desen**: vine din acelasi program, din acelasi rand si de la aceeasi origine. Un test citeste
fiecare propozitie inapoi in coordonate si o compara cu programul, la toate tipurile de corp, in ambele limbi. Lucrul de mana (tesirea,
suruburile spatelui, prinderea de perete, blatul) e doar in cuvinte: nu devine gaura, program sau fisier de masina.

## 3. Corpul si coordonatele

- **Corpul** (mm): X = 0 la mijlocul latimii, Y = 0 la podea, Z = 0 la mijlocul adancimii, fata spre +Z.
- **Placa**: `u` = lungimea (directia fibrei), `v` = latimea, `w` = grosimea. Fata A = interiorul corpului (la fronturi,
  spatele frontului). L1 = muchia din fata (la usa: cea cu balamale; la clapeta: cea din dreapta), L2 = muchia opusa, W1 / W2 = capetele.
- Cotele gaurilor sunt pe dimensiunea **finita**, cu cant.
- **Trecerea la masa masinii** se face intr-un singur loc (`programs.ts`) si e mereu o rotatie, niciodata o oglindire; un test
  verifica determinantul la fiecare piesa. O placa gaurita in oglinda e cea mai scumpa greseala.

Reguli de asezare la corpul fara zone: la corpurile joase (pana la 1200 mm) sertarul sta deasupra usilor; la dulapuri, jos.
Balamalele se pun pe partea unde exista o placa verticala. Firma poate schimba amandoua pe corp
(`cabinet.production.drawersAt`, `cabinet.production.hinges`).

Inaltimea la care sta corpul hotaraste capatul cu manerul si fata ascunsa a excentricului: cea din desen sau din schita, cand
exista; altfel 1400 mm la corpurile de perete, 2200 la corpul de peste dulap, 350 la masca de lavoar suspendata, 0 pe podea.

| Sustinere | Ce inseamna |
|---|---|
| complet | toate imbinarile au gauri |
| partial | o parte se face pe loc sau dupa fisa unui sistem, iar avertizarile spun care (coltul in L, usile glisante dintre fund si capac, sertarele cu laterale metalice) |
| doar debitare | doar placile (fronturi singure, piese fara corp) |

### 3.1 Montajul pas cu pas

`production/steps.ts` scoate din acelasi model ordinea de lucru a unui corp: placile pregatite pe masa, carcasa pe laterala din
stanga, a doua laterala, spatele, picioarele si plinta, politele si bara, cutiile sertarelor, fronturile, usile, restul. Fiecare
pas are piesele (cu numarul de pe eticheta), feroneria si ce trebuie stiut („masoara diagonalele”, „corp inalt: prinde-l de
perete”). Aceiasi pasi apar in doua locuri:

- butonul **„Montaj”** din corpul 3D: placile vin la locul lor, iar cele de acum sunt conturate;
- fisele de productie: o pagina de corp, cu cate un desen pe pas. Pe telefon, bara montajului arata cel mult trei observatii pe pas,
  intai cele de siguranta; fisele si ecranele late le arata pe toate. Peste 60 de corpuri (`STEP_PAGES_MAX`) paginile acestea nu se mai
  tiparesc, ca documentul sa ramana sub limita de timp; montajul se vede atunci doar pe ecran.

Biroul are alta ordine: intai traversa intre picioare, apoi blatul. Altfel piciorul al doilea ar trebui sa intre deodata pe
bolturile blatului si pe ale traversei. La corpurile cu despartitor, pasul carcasei spune sa se prinda intai despartitorul; cand intre
doi despartitori e o polita fixa, intai polita.

La corpul facut dupa regulile firmei (§11): coltarele de suspendare vin inaintea spatelui, care se decupeaza in dreptul lor; panourile de capat
se prind inaintea sertarelor (pasul `PANELS`), fiindca suruburile lor pleaca din interior; coloana frigiderului cere aer jos si sus, iar
corpurile de bucatarie se leaga de vecini la ultimul pas.

Ce nu e in program (sine, sabloane, imbinari facute pe loc) e spus la pasul lui, nu desenat. Mobilierul fara imbinari in program
(15 din cele 53 de tipuri: fronturi singure, paturi, mese) are un singur pas, care spune asta.

### 3.2 Toata camera, in 3D

Fila „Corpuri” are doua vederi: **„Toata camera”** si **„Corp”**. Pe ecran lat se deschide camera; cine a cerut un corp (dintr-o
verificare, din cautare, din flux) il vede pe el. Pe telefon, prima e lista, cu imaginea camerei deasupra.

- Fiecare corp din modelul de productie sta la locul lui din oferta (ciorna sau versiunea inghetata), cu numarul lui. O atingere il
  alege, a doua il deschide, „Izoleaza” il arata singur, in detaliu. Tot ce face degetul se poate face si din lista, cu tastatura.
- **„Desfa camera”** departeaza intai corpurile, apoi placile fiecaruia: cu degetul, din taste sau singura.
- „Stare” coloreaza corpurile dupa verificari (gata, cu avertizari, cu erori, doar debitare), cu legenda in cuvinte.
- **Locurile** vin din aceleasi date ca imaginea ofertei (`lib/quoting/production-room.ts`), si pentru angajatii care nu vad costurile. La o
  versiune inghetata, ei vad camera fara blat: desenul lui e in partea cu preturi a raspunsului.
- **Coltul din stanga**: motorul il face si il monteaza ca pe unul de dreapta, iar imaginea il arata cum sta in camera. Pagina o spune
  la corp si in „Verificari” (§10.18).
- Lumina, lemnul si metalele sunt aceleasi in toate vederile 3D ale site-ului (`components/configurator/piece3d/showroom-*`): Productie,
  planificator, oferta clientului, cerere si Studio. Lemnul e desenat de program, fara poze descarcate; fiecare placa are desenul ei, iar
  fronturile aceluiasi corp il continua.
- **Oglinda se vede ca oglinda** (deschisa si lucioasa), nu ca sticla prin care se vede corpul: usile dulapului cu oglinda si piesa
  „Oglinda” poarta semnul `mirrorGlass` (`markMirrors`, `v2/scene3d.ts`). E doar aspect: in pret si in liste raman sticla.
- **Corpul de colt are patru cote**: lungimea fiecarui brat pe muchia lui de sus din spate, adancimea pe podea si inaltimea la capatul
  bratului al doilea.
- **Cand browserul ia placa grafica** (telefon trecut in alta aplicatie, placa resetata), imaginea revine singura; daca nu i se da inapoi,
  pagina o spune si are „Încearcă din nou” (`quoting3d/lost-picture.tsx`): in Productie, in planificator si in oferta clientului.
- **O singura vedere 3D vie pe pagina.** Listele si paginile de telefon folosesc imagini facute din ea. In repaus nu se deseneaza nimic.
  Masurat pe GTX 1070, cu procesorul incetinit de patru ori: un cadru al bucatariei de proba (14 corpuri) 1–3 ms, al unei camere cu 300 de
  corpuri sub 2 ms.

## 4. Regulile de gaurire si sursele lor

Semne: **V** = cota citita in fisa producatorului; **D** = calculata din cote V; **M** = practica obisnuita, fara fisa.
Fisele: catalogul tehnic Häfele UK (`files.hafele.co.uk/CatalogFiles/www/<cod>.pdf`), catalogul Blum 2024–2025
(`publications.blum.com`), manualul de prelucrare Hettich.

| Regula (implicit, PAL 18 mm) | Cota | Semn | Sursa |
|---|---|---|---|
| Excentric: locasul | Ø15 × 13,5 la 18 mm; 12,5 la 16 mm; 14 la 19 mm; de la 22 mm in sus, jumatatea placii + 5 | V / D | Häfele 23T7-11, -13, -14; de la 22 mm = D |
| Excentric: distanta de la capat | 34 (sau 24, dupa bolt) | V | Häfele 23T7-17, -19 |
| Boltul in placa pereche | Ø5 × 13 | V / D | Ø V; adancimea din filetul de 11 mm |
| Boltul in muchie | Ø8, pana la axul excentricului | V / D | Ø V; adancimea D |
| Confirmat 7 × 50 | trecere Ø7, in muchie Ø5 × 38, primul la 50 mm; regula nu coboara sub lungime − placa strabatuta + 1 | V / D | Häfele 23T13-36; 38 si minimul = D |
| Diblu 8 × 30 | Ø8 × 12 in placa, × 20 in muchie | V / D | WoodWeb; suma D |
| Prima gaura de la fata | 37, apoi pe grila de 32 | V | Häfele 23C3-42, -44; Hettich |
| Suport de polita | Ø5 × 12, la 37 de fata; inca 2 pozitii in sus si in jos; la usile glisante, in spatele sinelor | V / D | Häfele 23T7-174 |
| Cupa balamalei | Ø35 × 13 (12,5 la 16 mm), centrul la 22,5 | V | Häfele 23T9-16; Blum |
| Balamalele de la capetele usii | 100; se muta cu 16–96 mm cand in dreptul placutei sta o polita | V | furnizor de usi UK; Blum cere doar „cat mai departate” |
| Placuta balamalei | 2 × Ø5 la 32 mm, la 37 de fata | V | Häfele 23T9-16, Blum p. 153, Hettich |
| Numarul de balamale | regula din oferta (`hingesByHeight`) | – | ca gaurile sa fie cate s-au platit |
| Glisiere (cand firma le porneste) | tabelul pe lungimi din `hardware.ts`; Matrix Box P: 53 mm peste fund, 59 la deschiderea prin apasare | V | Häfele 23T10-22, -88, -226; Blum p. 248, 334, 560H |
| Sertar cu laterale metalice, sistemul ales in reguli (L = golul corpului, N = lungimea glisierei) | fund (L − 75) × (N − 24), spate L − 87 la Matrix Box S si TANDEMBOX; (L − 62) × (N − 3), L − 62 la Matrix Box P; (L − 35) × (N − 10), L − 38 la LEGRABOX. Se spun in avertizare; lista ofertei ramane | V | Häfele 23T10-22, -88; Blum p. 219, 248, 315, 334 |
| Usi glisante intre fund si capac | sinele ocupa 82,5 mm din adancime; cat iau din inaltime nu scrie in brosura, deci cota lipseste pana o scrie firma (§10.12) | V | Häfele ADOOR EASY |
| Glisiera simpla cu bile 45 mm | gaura din spate pe grila de 32 | **D** | de masurat pe o glisiera reala, pe fiecare lungime |
| Maner | Ø5 de trecere; pozitia la 40 de marginea libera | V / M | Ø Hettich; pozitia M |
| AXILO 78 | 4 × Ø10 × 12 la 20,5 si 84,5 de capat | V / D | Häfele 23T11-45, cotele masurate pe desen |

**Oprite la inceput**, pentru ca o gaura gresita strica placa, iar una lipsa se face cu sablonul: suruburile cupei, glisierele,
manerele, bara de haine, picioarele, coltarele de suspendare, ridicatorul clapetei, cutia sertarului. Fiecare apare ca nota „dupa
sablon”, o singura data pe fel, si, unde exista o fisa, se porneste din „Reguli”.

Panoul de capat al unui corp cu lateralul la vedere se pune la urma, peste capetele confirmatelor: corpul ramane pe confirmat. Unde
capul confirmatului s-ar vedea (blatul de birou, capacul unui corp jos fara blat, fundul unui corp agatat), imbinarea aceea are
excentric.

**Picioarele** sunt cate s-au platit. In corpurile inguste sau putin adanci se decaleaza, ca talpile sa nu se atinga (cel putin 79 mm
intre mijloace); ce nu mai are loc se spune, cu numarul lor. **Bara de haine** are ambele capete la aceeasi inaltime si adancime; pe un
despartitor cu bara de ambele parti, a doua sta cu 32 mm mai in spate.

**Reguli fara valoare implicita** (`OPTIONAL_PRODUCTION_RULES`). Cat timp firma nu le scrie, lipsesc si din raspuns, deci nimic nu se schimba:

| Regula | Ce face |
|---|---|
| `shelves.rearMm` | randul din spate al suporturilor de polita, masurat de la spatele lateralei (altfel pe grila de 32 din fata), macar 10 mm in spatele mijlocului politei, ca ea sa nu se rastoarne |
| `legs.frontMm`, `legs.rearMm`, `legs.sideMm` | axul picioarelor de la capete, fata de fata, spatele si exteriorul corpului; randurile raman la macar 25 mm de mijlocul adancimii, ca nici corpul sa nu se rastoarne |
| `hand.countersinkMm`, `hand.backScrewStepMm`, `hand.wallFixFromMm`, `hand.worktopFromBelow` | lucrul de mana al firmei: tesirea pentru capul confirmatului, distanta dintre suruburile spatelui, de la ce inaltime se prinde corpul de perete, blatul prins de dedesubt. Doar cuvinte, pe fise si la montaj |

Se scriu in „Reguli” → Productie: randul din spate la polite, axele la picioare, restul in grupa „Lucrul de mână”. Un camp golit sterge
regula (nu ramane zero sau „nu”), iar desenul de langa el arata locul ales de motor pe corpul de exemplu, unul cu plinta. Inaltimea de la
care un corp se prinde de perete e aceeasi la montaj, in flux si la livrare: a firmei, altfel 1500 mm; biroul nu se prinde, iar corpul prins
de perete nu mai primeste si sfatul „sau de corpul vecin” dinaintea usilor.

**Cota ceruta nu e o promisiune.** Unde locul ei nu exista pe placa (plinta, marginea fundului, peste mijloc) si la corpul de colt raman
locurile obisnuite; unde sunt gaurile imbinarilor, piciorul se muta in cel mai apropiat loc liber. De fiecare data corpul primeste o
observatie, o singura data, cu cotele adevarate, masurate de la aceleasi margini ca in „Reguli”: `LEG_MOVED` la picioare,
`SHELF_ROW_MOVED` la randul din spate al politelor. Tabelul regulilor de pe fise trimite la desen, nu repeta cota ceruta ca pe una folosita.

**De confirmat pe o piesa reala** inainte de prima comanda: adancimea boltului in muchie (34) si a confirmatului (38), gaura din
spate a glisierelor cu bile, pozitia picioarelor AXILO.

## 5. Verificarile

Fiecare corp trece prin `validate.ts`. O **eroare** opreste fisierele, desenul si codul de bare: ale piesei, ale tuturor pieselor
corpului sau ale proiectului intreg, dupa cum e scrisa. Hotararea se ia intr-un singur loc (`blockedParts`), pentru pagina, fise,
etichete si fisiere; pe planul de debitare tiparit, langa placa, scrie „Nu tăiați încă” cu codul piesei. O avertizare doar se
afiseaza.

- Gaurile unei imbinari se intalnesc in spatiu: boltul din latura cu canalul si cu excentricul din fund (0,05 mm).
- Nicio gaura nu iese din placa, nu strapunge fara voie si nu taie alta gaura, in afara celor care fac aceeasi imbinare.
- Doua gauri fata in fata lasa material intre ele; la despartitoare, imbinarile celor doua parti se decaleaza.
- Conectorii gauriti = conectorii din pret. O diferenta e o avertizare, nu schimba pretul.
- Cu regulile firmei (§11): eurosurubul care nu are in ce se strange (gaura din cant cat cea de trecere) opreste piesele lui
  (`CONFIRMAT_LOOSE`); glisiera aleasa pentru alta cutie (`RUNNER_OTHER_BOX`) si cutia mai lunga decat corpul (`DRAWER_BLOCKED`) se spun o data
  pe corp; o gaura facuta mai putin adanca decat scrie in reguli, fiindca placa e subtire, e doar o informatie (`HOLE_DEPTH_CUT`).
  Corpul de pe podea a carui diagonala nu incape sub tavan (2600, sau peretele cel mai scund al camerei desenate) se monteaza in picioare
  ori se imparte in doua (`TALL_TO_RAISE`); cel care nu incape nici in picioare se spune separat (`TALLER_THAN_ROOM`).
- Doua placi care intra una in alta in spatiu se spun (`BOARDS_OVERLAP`), la fel politele fara loc (sub 60 mm intre ele), polita
  ajunsa pe placuta unei balamale si usa fara placa verticala la balamale. Cutiile metalice de sertar au loc aproximativ si nu
  intra in verificare.
- O piesa iesita de zero milimetri sau mai putin e o eroare cu numele ei; nu dispare din lista.
- Cel mult 5.000 de piese intr-un calcul (aceeasi limita si acelasi text ca la pret) si 5.000 de etichete intr-un document.

Testul mare trece prin toate tipurile de corp, cu patru seturi de reguli (excentric, confirmat, rand complet de polite, toate
feroneriile pornite): 1.032 de corpuri pe set. Singura eroare e a usilor glisante fara cota din fisa sistemului; cu cota scrisa, zero.

## 6. Fisierele

### 6.1 Pentru masinile de gaurit

| Format | Masini | Siguranta regulilor |
|---|---|---|
| MPR (woodWOP) | HOMAG, Weeke; il importa si multe masini chinezesti | mare |
| CIX (bSolid) | Biesse | medie |
| XXL (Xilog Plus) | SCM, Morbidelli | medie |
| TCN (TpaCAD) | Felder, Format-4, Vitap, Busellato | medie |
| KDT (XML) | KDT, gaurire pe sase fete | medie |
| DXF pe straturi | orice CAM: freze, VCarve, Aspire, Alphacam | medie |

La masina care intoarce placa (raspunsul „Nu” la „Ambele fete dintr-o trecere”, formatul MPR obisnuit sau un calcul fara regulile
firmei; §11.5), o piesa cu gauri infundate pe ambele fete are doua programe: `C1-05` si `C1-05_2`. Placa se intoarce peste latura
aleasa in reguli. Etichetele au codul de bare al programului (Code 128); la cerere, si
piesele fara gauri au unul, cu codul piesei.

- **SCM / Morbidelli**: originea mesei si semnul adancimii se aleg in pagina, din manualul masinii; pana atunci fisierul nu se
  descarca. Cu originea gresita, placa iese in oglinda (manualul Xilog: in fata la Record si Ergon, in spate la Author, Pratix, Tech).
- **Gaurile de trecere** trec de placa cu cat spune regula firmei (2 mm la pornire); la formatul MPR obisnuit si la DXF, fisierul
  scrie exact grosimea placii. Campul din pagina (0–5 mm) apare doar la calculele fara regulile firmei.
- **CIX si KDT** nu au loc pentru text in fisier: asezarea placii pe masa se citeste din fisa piesei si din `lista-programe.csv`.

### 6.2 Pentru debitare

- **Planul propriu**: taieturi complete, in cel mult trei faze, cu panza, marginea si resturile de pastrat. Pe 60 de lucrari de
  proba (11.464 de piese) da 682 de placi, fata de 713 cu metoda veche, si niciodata mai multe; pe 40 de proiecte facute cu
  motorul, 1.731 fata de 1.838, la fel. Pe liste inventate, doar cu panouri mari si toate diferite, metoda veche iese uneori mai
  bine cu 1–2 placi (5 liste din 120). La cel mult 200 de piese dintr-un material cautarea porneste din trei locuri, iar munca se
  imparte intre materiale: un proiect cu sute de materiale nu tine serverul ocupat.
- **Placa intreaga pentru router** (`sheet-dxf.ts`): cate un DXF pe placa, cu fiecare piesa la locul ei, gaurile si canalele ei,
  pentru firmele care taie si gauresc la freza (nesting). Planul se reface cu diametrul frezei intre piese. Gaurile din muchii si
  cele de pe fata a doua nu se pot face la router: fisierul le numara si o spune. O piesa cu eroare nu ajunge pe nicio placa, iar una din material fara format de placa (sticla, MDF vopsit) nu are desen:
  `CITESTE.txt` le numeste pe toate, cu motivul.
- **Liste** pentru furnizor (Excel), CutList Optimizer, OptiCut, Optimik, Cut Rite (PNX) si planul pentru fierastraul cu comanda
  numerica (PTX). Fiecare spune daca are cota finita sau cota de taiere. OptiCut si Cut Rite (PNX) se scriu doar cu cota de taiere: in
  fisierele lor nu e loc pentru cant, deci dintr-o cota finita nu s-ar sti de pe ce laturi se scade. In prima forma a paginii se putea
  alege si cota finita; cine o avea aleasa primeste acum cota de taiere.

### 6.3 Ce inseamna „experimental”

Formatele sunt scrise dupa documentatie si fisiere publice, dar **niciunul nu a rulat pe o masina**. Pagina si fisele cer proba
pe un panou de test. Nu se genereaza G-code: ar depinde de sculele si de originea fiecarei masini.

### 6.4 Desenele

Desenele pieselor, ale placilor si ale corpului (`drawing.ts`, `cut-drawing.ts`, `isometric.ts`) au textele intr-un singur loc
(`drawing-texts.ts`), in romana si engleza: aceeasi geometrie, alte cuvinte. Documentele PDF raman in romana.
Pe planul de debitare tiparit, numarul unei taieturi sta la inceputul ei; cand acolo e deja altul, aluneca de-a lungul taieturii pana unde se
vede. Pe desenul ingust, numele lung al piesei trece pe al doilea rand.

### 6.5 „Vezi in camera ta” (prin camera telefonului)

Corpul sau toata camera, la marimea reala, in locul unde va sta. In „Productie” il are firma (fila „Corpuri”), in Studio il are oricine
(§8.3), in cerere il are clientul la piesa facuta de el in 3D, iar in oferta sub imaginea 3D (de confirmat de PO, §10.17).

- **iPhone si iPad**: programul face in browser un fisier USDZ si il deschide in Quick Look, vederea telefonului insusi. Proba pe un
  iPhone adevarat (2026-12-28): mobila apare si sta pe podea. Marimea cu ruleta, culorile si butonul din pagina sunt inca de
  confirmat.
- **Android** (`lib/ar/live`, `components/ar`): camera se deschide chiar in pagina, prin WebXR din browser, fara pachet nou. Telefonul gaseste
  podeaua, omul alege locul si atinge ecranul; un deget muta mobila, doua o intorc, iar marimea ramane mereu cea reala. Partea aceasta
  se incarca doar pe un telefon care stie. Imaginea camerei nu ajunge la pagina: telefonul o pune singur in spatele mobilei.
  Incercat doar pe un telefon simulat; pe unul adevarat se poate numai pe site-ul publicat (https). Pentru depanare: `?ar=1` arata un rand
  cu cifre, bun de fotografiat, iar `?ar=2` incearca a doua cale de desenare.
- **Antetul `Permissions-Policy`**: `camera=()` ramane si nu incurca. Ce conteaza e `xr-spatial-tracking`, permis implicit paginilor noastre;
  scris `xr-spatial-tracking=()`, ar ascunde butonul pe Android.
- **Fisierul** (`apps/frontend/src/lib/ar`) nu are nume de proiect, de client sau de firma, nici preturi, si nu pleaca nicaieri: se face din
  datele aflate deja in pagina si se arunca la inchiderea ei. Mobila e inchisa si intreaga; peretii camerei nu intra, ca ii are clientul pe ai
  lui. Culorile sunt orientative, iar butonul o spune.
- **Mobila din Studio** iese din aceleasi placi, forme si culori ca pe ecran, la 1 mm. O camera cu multe piese se simplifica in trepte: la vreo
  60 de piese raman corpuri simple, iar la 120 (cat incap in Studio) nu mai are buton. In camera intreaga, corpurile suspendate stau la
  inaltimea lor.
- Butonul apare doar unde merge. In browserele din Facebook sau Instagram, pe calculator si la mobila care nu sta pe podea (un corp de perete
  sau un front, singure) nu apare nimic, deci nu promitem nimic acolo.

## 7. Legatura cu „3D Builds” din Claude

„3D Builds” e un tip de pagina din claude.ai. Nu are o cale oficiala prin care alta aplicatie sa-l includa sau sa-l porneasca.
De aceea corpurile se fac in aplicatia noastra, iar legatura e fisierul **STEP**, pe care „3D Builds” (si orice program CAD) il
deschide: corpul intreg, o piesa sau tot proiectul, cu gaurile taiate in placi.

## 8. Studioul 3D

### 8.1 Camera din Studio in proiectul de ofertare

Camera desenata in Studio ajunge in proiect cu peretii, usile, ferestrele, culorile si locul fiecarei piese, in milimetri
(`packages/shared/src/studio-to-quoting.ts`, functii pure, folosite de server si de browser). Doua drumuri:

- **din cererea clientului**, la importul in doi pasi: o camera noua primeste camera clientului; una asezata deja de firma nu
  se rescrie. „Actualizeaza din cerere” pastreaza locul sertarelor ales de firma, iar partea balamalelor doar daca usile au
  ramas aceleasi. Piesa mutata de firma in alta camera ramane acolo;
- **din Studioul firmei**, prin butonul „Trimite in Ofertare” (`POST /quoting/projects/from-studio`): camera deschisa sau
  toate camerele cu mobila devin un proiect nou. Butonul il vad doar firmele care pot scrie in Ofertare. Numele camerelor
  devin titlul proiectului, deci datele de contact scrise in ele sunt ascunse (D-OR-37).

**Clientul schimba camera dupa import** (are voie o editare dupa preluare, pana primeste oferta). Importul tine minte ce camera si ce
locuri a dat fiecarei piese (`quoting_import_sources.previous_state`, cheia `given`; fara migrare):

- **firma nu a atins camera** (aceiasi pereti, aceleasi goluri si culori): piesele ei apar „S-a schimbat in cerere”, chiar daca
  s-a schimbat doar camera, iar actualizarea aduce peretii, golurile si culorile noi. Piesele ramase unde le-a pus importul merg
  la locul nou desenat de client; cele mutate de firma raman unde le-a pus ea. La fel daca clientul a mutat doar mobila;
- **piesa a ramas la fel in cerere**, s-a schimbat doar camera (peretii, culorile, locul): corpurile firmei raman exact cum le-a facut
  ea (cote, optiuni, bucati, compartimente, ce a verificat); vine doar locul;
- **firma a schimbat si ea camera**: camera si locurile raman ale firmei. Lista de la import, raspunsul importului si starea
  surselor ii dau numele (`roomChanged`), iar dialogul spune: „Clientul a schimbat camera „X”. Camera ta ramane cum ai aranjat-o.”;
- importurile vechi, fara aceasta insemnare, se poarta ca inainte: camera nu se schimba si nu se spune nimic, pentru ca nu se
  poate sti cine a schimbat-o.

**Anularea** unui import scoate corpurile lui si camera, daca a facut-o acel import, a ramas goala si are inca numele, optiunile
si peretii scrisi de el; altfel camera ramane, goala. Dupa o actualizare care a adus camera noua a clientului, anularea o readuce
pe cea veche, afara de cazul in care un corp pus de firma nu ar mai incapea intre peretii vechi. O camera in care firma mai are un corp
ramane cu peretii ei. Actualizarile se anuleaza de la ultima spre prima, cum le
arata pagina; prin API, in alta ordine, pot ramane peretii noi cu locurile vechi.

O piesa lasata in Studio cu totul in afara camerei intra in proiect fara loc, iar programul ii gaseste unul.

Firma si clientul vad aceeasi camera in 3D, iar pozele facute de server o arata si ele. La firma, fisa camerei are cotele:
dimensiunile, golurile cu distantele pana la colturi si locul fiecarei piese fata de pereti; imaginea se poate salva.

Ce nu face: finisajele din Studio nu devin materialele firmei (firma le alege); daca firma nu bifeaza la actualizare toate
piesele unei camere schimbate, cele nebifate raman la locul vechi in camera noua; vederile din fata din PDF raman pe un singur
rand, nu perete cu perete.

### 8.2 Studioul insusi

Ce s-a schimbat pentru client, in `components/studio` si `stores/studio-*`:

- **Tragerea pieselor**: piesa ramane sub deget, porneste dupa 6 px, iar Esc sau o atingere intrerupta o pune la loc. O tragere
  inseamna un singur pas de „inapoi” si o singura salvare (inainte, 81 de salvari la o tragere lunga). Pe telefon, piesa trasa
  din panou cade unde o lasa degetul, iar doua degete fac doar zoom, chiar daca ating o piesa.
- **Magnet** la pereti si la piesele vecine, cu linii de ghidaj; se opreste din buton sau tinand Alt. O piesa noua se aseaza
  singura la un perete liber.
- **Vederile**: peretii din fata sunt taiati implicit, exista vederi gata facute si „Incadreaza”.
- **Usile si sertarele se deschid** in camera (dublu clic, dubla atingere, tasta O, buton). Lemnul, materialul si podeaua au model.
- **Verificari ca sfat**, fara sa opreasca nimic: sub 70 cm in fata usilor camerei, sub 60 cm de trecere (masurata si in fata
  fiecarui corp cu usi sau sertare; locul de picioare dintre canapea si masuta nu e trecere), usi si sertare care se lovesc,
  ferestre si prize acoperite. Aceleasi doua piese (sau aceeasi piesa si acelasi perete) se spun o singura data. Sub 20 cm nu se
  mai trece: se spune la ce piesa sau la ce usa nu se mai poate ajunge. Un colt pe unde nu are nimeni de ce sa treaca nu conteaza.
- **Desenul nu se pierde**: o ciorna care nu mai incape in limite se deschide reparata, iar originalul ramane in browser
  (`mm_studio_v3_copie`, trecut in politica de cookie-uri); anuntul sta pana il inchide omul. Nimic nu se scrie pe disc inainte
  sa se termine citirea, deci o pagina care doar incarca Studioul (camera 3D a cererii, deconectarea) nu poate sterge desenul.
  Cu Studioul deschis in doua file, fila neatinsa preia desenul salvat in cealalta, dar ramane in camera in care lucreaza omul, cu
  pasii ei de „inapoi” cat timp desenul e acelasi, si nu scrie nimic inapoi. Intr-un browser cu datele de site blocate Studioul
  merge si spune ca nu poate salva, iar „Adauga in cerere” deschide formularul (tokenul ciornei ramane in memoria paginii).
- **Mai usor pentru placa video**: dormitorul de proba are 16 desenari pe cadru in loc de 86, livingul 20 in loc de 74.

Forma datelor salvate e aceeasi (versiunea 3). Podeaua poate avea si un model („culoare:model”); o pagina ramasa deschisa
pe versiunea veche a site-ului il arata ca stejar simplu, fara sa-l strice.

### 8.3 Prima vizita, lumina, poza si camera telefonului (2026-12-28)

- **Prima vizita**: cine nu are nimic desenat gaseste un living mobilat (camera model, `sample-room.ts`), nu o camera goala, si un
  cartonas cu cele doua gesturi: muta o piesa, roteste camera. Cartonasul se inchide singur la prima schimbare. „Incepe cu o camera
  goala” sterge camera model intr-un singur pas de „inapoi”. Cine are deja un desen, o ciorna in cont sau un desen reparat gaseste
  exact ce a lasat. Pana se stie care din doua, imaginea 3D nu se deseneaza, ca sa nu clipeasca o camera goala.
- **Mobila model nu pleaca pe tacute in cerere**: daca omul a schimbat doar peretii, podeaua sau marimea, „Adauga in cerere”
  intreaba o singura data „Trimiti camera de exemplu?”; „Incep cu camera mea” scoate doar mobila model si pastreaza restul.
- **Lumina**: dimineata, ziua si seara (butonul din bara de jos sau tasta L). E doar o vedere: nu se salveaza si nu ajunge la firma.
- **„Salveaza poza”**: o imagine JPEG cu camera asa cum se vede, cu numele si marimea ei dedesubt. Pe telefon se deschide foaia de
  trimitere a telefonului; pe calculator se descarca. Poza se face in browser si nu se trimite nicaieri.
- **„Vezi in camera ta”**: mobila desenata, toata sau numai piesa aleasa, la marimea reala, prin camera telefonului (§6.5). Pe un
  telefon care stie, butonul sta deasupra barei de vederi si in panoul piesei; o piesa suspendata, aleasa singura, nu are buton, ca
  nu are podea pe care sa stea. Fisierul contine doar mobila: fara pereti, fara nume, fara preturi. Pe calculator, acelasi nume
  deschide o fereastra care spune cum ajunge desenul pe telefon: prin „Ciornele mele”, deci cu un cont. Unde nu merge, butonul nu
  apare.
- **Pe telefon**: bara de jos are vederile, lumina si „Mai multe”; restul (magnetul, usile, verificarile, poza) sta in „Mai multe”,
  fiecare cu numele lui. „Ecran complet” ascunde antetul site-ului.

Forma datelor salvate ramane versiunea 3; ora aleasa si alegerea „trimite camera de exemplu” traiesc doar cat pagina e deschisa.

## 9. Limite cunoscute

- Coltul in L, fronturile pliante si piesele fara corp (pat, masa, banca) au doar o parte din gauri sau niciuna.
- Corpul de colt are picioare numai sub primul brat: al doilea fund, asezat dincolo de ele, nu are niciunul (§10.22).
- Foile pliante de la colt se taie mai inguste decat in pret (distanta pana la corp + grosimea foii, 20 mm la PAL de 18): la
  latimile din oferta s-ar suprapune la colt. Pretul ramane la fel, iar corpul are o avertizare cu cele patru latimi.
- Plinta coltului in L: in oferta fiecare bucata merge pana la coltul carcasei, dar montate stau cu 50 mm in spate si ar ramane un gol.
  „Productie” le taie cat sa se intalneasca (la corpul implicit 381 si 399 mm, nu 340 si 340) si avertizeaza cu cotele; pretul ramane.
- Fundul cutiei de sertar are in oferta alta cota decat cutia (§10.4). „Productie” il taie cat cutia la exterior (538 × 536, nu
  544 × 500) si o spune pe corp; pretul ramane. Fundul care intra in canal se ajusteaza dupa cutia montata.
- Daca glisiera aleasa cere alta cutie decat cea din oferta, gaurile de imbinare ale cutiei nu intra in program: ar cadea alaturi.
  Placile ei raman in lista si in plan la cota din oferta, cu cota buna la „Observatii”; daca aceea e mai mare, scrie si ca piesa nu
  are loc in desenul placii. La
  sertarele cu laterale metalice, fundul si spatele din oferta nu se potrivesc cu niciunul din cele patru sisteme: cu sistemul ales
  in reguli, avertizarea da cotele din fisa lui.
- Usile glisante dintre fund si capac nu au desen, program si cod de bare pana cand firma scrie cat iau sinele din inaltime (§10.12).
  Oferta face fronturile sertarelor din spatele lor cat corpul: fronturile acelea au eroare.
- Corpul nu are canal pentru spate: spatele e aplicat, cum e si in pret.
- Planul de debitare nu stie ce resturi are firma pe stoc, iar programul nu tine minte ce s-a taiat sau s-a gaurit (§10.13).
- Numarul de placi din „Cumpara materiale” e cel din planul de debitare; „Necesarul pe furnizor” le numara ca in oferta (suprafata plus
  pierderi) si poate cere mai multe. Pagina o spune in cuvinte, fara cifra ofertei (§10.14).
- Hartiile facute in browser au fost tiparite doar din Chrome; din Safari, pe iPhone, nu au fost incercate.
- In imaginea plata a camerei din oferta (cea din PDF si din e-mail), peste 1.500 de placi ordinea de desen e aproximativa: o placa
  poate acoperi alta, dar serverul nu sta pe loc. Camera 3D nu are limita aceasta.

## 10. DECIZIE NECESARA (PO)

| # | Intrebarea | Ce am ales pana la raspuns |
|---|---|---|
| 1 | In ce abonament intra Productia | la fel ca Ofertarea: orice firma cu acces la unealta |
| 2 | Ce masini si programe au firmele | toate cele din §6.1, marcate experimentale |
| 3 | Regulile implicite de gaurire (§4) | cele din fisele producatorilor; ce nu e sigur e oprit |
| 4 | Cutia sertarului: fundul din pret (ex. 544 × 500) nu se potriveste cu cutia (538 × 536), iar glisiera din catalogul de proba e una de sub sertar, care cere alta latime, alta adancime si laterale de cel mult 16 mm | pretul ramane; fundul se taie cat cutia, iar pentru glisiera fisele avertizeaza, cu cotele cerute |
| 5 | Planul nou de debitare sa dea si pretul la „placi intregi” | nu: pretul ramane pe metoda veche |
| 6 | Jocul politelor in latime | 0, ca in pret |
| 7 | Sertarele la corpurile joase | deasupra usilor; se poate schimba pe corp |
| 8 | Regulile unei versiuni vechi, fara reguli inghetate | cele de acum ale firmei, cu mesaj |
| 9 | **Greseala in motorul de pret (azi pe live):** foile pliante de la coltul in L sunt socotite cu 20 mm prea late (436 in loc de 416 la bratul de 1000), iar plinta lui cu 41 si 59 mm prea scurta; lista de debitare a ofertei le tipareste asa. Repararea sta in `v2/engine.js` si schimba putin pretul corpului de colt. Suportii politei lui sunt in pret, dar nu si pe lista de feronerie (polita e din doua bucati, potrivita la montaj) | motorul ramane neatins pana la „da”; „Productie” taie cotele corecte si avertizeaza |
| 10 | Citirea schitelor si chatul 3D cu AI pe productie | raman oprite pana la politica de confidentialitate (D-OR-13) |
| 11 | **Propunere: drumul inapoi, din „3D Builds” in oferta.** O piesa desenata cu Claude (fisier STEP) ar da placile, gaurile, lista de debitare si pretul. Fisierul are doar corpuri solide: rolul placilor, materialul si cantul trebuie alese de firma, iar pretul cere o regula noua | nefacut: azi legatura merge doar din aplicatie spre „3D Builds” |
| 12 | **Usile glisante: cat iau sinele din inaltime.** Oferta socoteste usa cat tot golul, iar brosura sistemului nu da cota de taiere. In plus, despartitorul din oferta e retras cu 50 mm, iar sinele ocupa 82,5: cu regula „Reducerea la mediana usilor glisante” la cel putin 85 incape, dar pretul se schimba putin | camp gol in Reguli („Usi glisante”); pana il scrie firma, usile acestea nu primesc desen si program, iar planul pentru fierastrau (PTX) nu se da deloc; pretul ramane. La corpurile facute dupa regulile firmei (§11) despartitorul si politele se taie din prima cu locul sinelor scazut |
| 13 | **Evidenta atelierului**: ce s-a taiat, s-a cantuit si s-a gaurit, cine si cand, eventual si resturile de pe stoc. Cere tabele noi | nefacut: „Productie” arata ordinea, dar nu tine minte starea dupa ce pagina se inchide |
| 14 | Cele doua numere de placi (din plan si din oferta) unul langa altul. Cel din oferta e doar in documentul facut de server; ar trebui trimis separat | se vede cel din plan; diferenta e spusa in cuvinte |
| 15 | Documentul din care se cumpara avea doua nume: unul in Productie, altul la Documente. Un singur nume? | da: „Necesarul pe furnizor” peste tot. „Lista pentru furnizor (Excel)” e altceva: un format al listei de debitare, fara feronerie si blaturi |
| 16 | Avertizarea „pentru taiat foloseste lista din Productie” sub toate hartiile din oferta (lista de debitare, planul, etichetele) | doar sub lista de debitare |
| 17 | „Vezi in camera ta” si in oferta trimisa clientului. PO l-a cerut pentru Studio | facut si in oferta, sub imaginea 3D, fara preturi si fara nume; se scoate dintr-un singur loc (`offer-picture.tsx`) |
| 18 | **Corpul de colt din stanga** sa fie facut chiar ca unul de stanga. Schimba numele pieselor, pasii de montaj si fisierul STEP al acelor proiecte | se face ca unul de dreapta, ca pana acum; pagina o spune |
| 19 | Blatul peste frontul masinii de vase: oferta nu il are, deci in 3D se vede un gol. Adaugat, schimba pretul | camera arata exact ce e in oferta |
| 20 | Alte feluri de a construi corpul, alese in Reguli | **inchis 2026-12-30** (PO: „make the exports based on my rules, and we will let each firm answer and modify”): §11 |
| 21 | „Rostul fronturilor” din Reguli nu schimba marimea usilor (asa e pe live) | **inchis 2026-12-30**: la corpurile facute dupa regulile firmei (§11) usa asculta de rost; un numar pus de firma inainte se pastreaza |
| 22 | **Picioarele corpului de colt**: toate cele 6 stau sub primul brat (motorul le pune numai pe primul fund; asa e si pe live). La un colt de 1000 × 900, fundul bratului al doilea trece cu 429 mm dincolo de ultimul picior. Doua din cele 6 mutate sub el nu schimba pretul; picioare in plus il schimba | ramas cum era; imaginea arata exact ce pune programul |
| 23 | Cotele care difera intre documentul de reguli si mobila deja aprobata de PO | ca in mobila: carcasa Ø25 (12,6 adanc, surubul 33), Rafix 15 adanc, Minifixul cutiei la 34, butonii la 3 sub polita, o polita fixa la dulapul inalt; ca in document: butonii 13 adanc, placuta piciorului 12, glisiera Ø5 × 13, balamalele din mijloc la distante egale |
| 24 | Masca laterala: la nivel cu usa (551 la un corp de 530) sau iesita cu 3 peste ea | la nivel: intre corp si usa raman mereu 3 mm. La raft si la usile glisante, care nu au fronturi in fata corpului, panoul iese tot 21 mm: ramane asa? |
| 25 | Laterala de sertar cand inaltimii urmatoare ii lipsesc cel mult 30 mm | se taie la locul ramas (182 in loc de 200, la trei fronturi egale) |
| 26 | Usa langa perete sau langa o masca, pe partea balamalei: documentul cere rost de 4 | 1,5, ca peste tot: usa nu stie inca ce are langa ea |
| 27 | Semnele de 1 mm din mobila aprobata (picioare, sertare, cupla dintre corpuri, bucsele fronturilor) | nu se dau; din document lipsesc |
| 28 | Un fisier .xls adevarat, pentru lista cu 14 coloane | facuta dupa documentul de reguli si exemplele publice. Programele .mpr au venit pe 2026-12-30 si au dat forma celor din aplicatie (§11.5) |
| 29 | Eurosurubul de jos al corpului suspendat, care se vede de dedesubt | ramane, ca in mobila aprobata |
| 30 | Doua polite fixe fata in fata, pe acelasi despartitor | a doua se muta cu 32 mm, iar pagina o spune |
| 31 | Avertizarea la polita mai lata de 700 in bucatarie, care apare si la corpul obisnuit de 800 | ramane; pragul e o intrebare din „Cum lucreaza firma” |
| 32 | Cu ce se prinde spatele din PAL care ramane la vedere | cu excentric, ca inainte |
| 33 | Cutia de sertar cea mai mica: fata si spatele ei stau pe fund, deci la laterala de 60 ar iesi de 30 mm | laterala are cel putin 90; altfel pagina spune ca sertarul nu incape |
| 34 | Rezerva de placi se rotunjeste la placa intreaga (la un corp mic, 1 placa devine 2) | ramane; necesarul e scris separat de rezerva |
| 35 | Camera copilului se recunoaste dupa numele camerei | ramane; un camp propriu ar cere o coloana noua |
| 36 | Codul decorului pentru programul de debitat (coloana TEXTURA) nu are camp la material | se citeste din numele materialului; ce scrie firma in pagina „Fisiere” se tine minte doar in browserul ei. Un camp la material ar cere o coloana noua |
| 37 | Numele programelor (`PL_ST0101`) se repeta de la un proiect la altul | fiecare proiect are dosarul lui in arhiva; daca masina citeste un singur dosar, firma il goleste intre proiecte. De intrebat PO din ce dosar citeste masina |
| 38 | Corpul de chiuveta sau de plita mai lat de 1400: motorul nu ii pune perete despartitor, deci ramane cu doua usi mai late de 700 | ramane; oferta avertizeaza ca usile sunt late |
| 39 | Bara de haine: 50 liberi sub polita si 400 peste polita de sus, ca in documentul de reguli. Holul aprobat are 311 | ca in document |
| 40 | Glisiera pentru sarcina mare (corpurile late) si cea de sub cuptor au alt cod, pe care lista de cumparat nu il stie | pagina spune ca lipseste codul; se comanda dupa fisa |
| 41 | Carcasa Ø25, Rafix si cantul de 1 mm nu au articol si pret in catalogul comun | gaurile se fac, prinderile se numara, dar pretul lor nu intra in oferta pana cand firma le alege articolul |
| 42 | **Locul masinii de spalat vase**: tipul are doar frontul. Traversa de 600 × 80 de sub blat, plinta de 600 din fata masinii si blatul de deasupra ei (0,6 m) nu sunt nici in lista, nici in pret, iar in 3D blatul se intrerupe acolo. Adaugate, schimba pretul | se taie doar frontul; pagina si fisa spun ce lipseste |
| 43 | Sipca pe care se prinde umplerea de la perete: latimea si prinderea ei sunt de confirmat; nu e in lista si nici in pret | pasul de montaj o cere in cuvinte |
| 44 | Masca laterala lunga pana la perete (591 la un corp de 530), la un capat vazut dintr-o parte | masca se opreste la spatele corpului; una mai lunga se adauga ca piesa separata („Panou de capăt / decorativ”) |
| 45 | Raftul fara usi (biblioteca, raft, etajera) isi arata spatele | un raft nou porneste cu spatele din placa corpului, deci costa mai mult; la cele puse deja oferta avertizeaza, iar pretul lor nu se schimba singur. Biblioteca cu usi joase (cum o porneste aplicatia) sau cu zone deschise ramane cu spatele subtire deasupra lor: sa fie si ea din placa? |
| 46 | Decupajele pentru instalatie: spatele (si fundul) la chiuveta si la lavoar, sertarul din dreptul sifonului | nu sunt in program: locul lor depinde de instalatie si de sifonul cumparat. Fisa le cere la pasul lor |
| 47 | Glisiera ascunsa care se deschide prin apasare are alt sir de coduri | codul se scrie pe lungimea ei; ordinea sirului e presupusa la fel ca la cea obisnuita, iar gaurile ei nu sunt verificate dupa fisa. Dispozitivul de deschidere din pret ramane si el in oferta: e de hotarat daca mai trebuie |
| 48 | Dulapul inalt din doua corpuri suprapuse, sertarele din spatele usilor, polita de sticla, resturile pastrate de la 300 × 1500 | aplicatia nu le face singura. La corpul care nu se mai poate ridica dupa ce a fost montat culcat, pagina o spune (`TALL_TO_RAISE`) |
| 49 | Oglinda se termina la 2000 de podea | asa porneste; se schimba din planificator |
| 50 | Cum se pune placa pe masina care gaureste ambele fete: programele adevarate o descriu cu fata dinauntru in sus, documentul de reguli cere sa fie asezata invers | programul o descrie si o asaza ca ele (fata si spatele cutiei de sertar, din exterior: in ele, locasurile de Ø15 sunt date de sus; usa mai joasa decat lata si clapeta nu au model), iar pagina si CITESTE spun: „puneti placa la fel ca la programele pe care le folositi deja” si comparati muchiile cu eticheta |
| 51 | Ce burghie are capul de jos al masinii | aplicatia nu verifica. Cu valorile de pornire cere pe fata de jos Ø5 (politele de pe a doua fata a unui despartitor) si Ø15 (prinderea politei fixe), iar cu locasurile picioarelor si Ø10. De incercat la prima proba si gaura de Ø4,5 din muchie, si gaurile din muchia dinspre spatele mesei (`KO="03"`), de exemplu la o polita fixa ingusta |

## 11. Regulile firmei: cum se construieste corpul, intrebarile, lista si masina (2026-12-30)

Cererea PO: exporturile se fac dupa regulile de lucru date de PO, iar fiecare firma le vede ca intrebari si le schimba dupa regulile ei.
Hotararea: `docs/07` D-OR-40.

### 11.1 Unde stau

- Sectiunea `production` din `company_pricing_rules` (fara migrare), grupele noi `construction`, `lists`, `machine` si `later`, langa cele din §4.
- **Cheia scrisa = raspuns dat**, chiar daca e egala cu valoarea de pornire. O cheie lipsa ia valoarea de pornire a platformei. `later` tine
  intrebarile la care firma a zis „nu stiu acum”.
- `packages/pricing/src/v2/construction.ts`: `ConstructionRules` (K), `START_CONSTRUCTION`, `CONSTRUCTION_LIMITS`, `constructionOfSections`
  (singurul loc care compune K din sectiuni). `production/rules.ts`: `START_PRODUCTION_RULES`. `production/export-rules.ts`: codurile
  pieselor, coloanele listei, masina.
- K intra in motor doar la reteta `v2`. **Fara K totul iese octet cu octet ca inainte**: versiunile inghetate mai vechi, motorul vechi,
  catalogul de referinta, importul din aplicatia veche. Doua exceptii, amandoua doar pe hartie: unde aceleasi doua placi se prind si cu
  confirmat, si cu excentric, pasul de montaj le numeste acum pe amandoua (inainte doar pe unul); pe planul de taiere tiparit, numarul unei
  taieturi si numele lung al unei piese se muta cat sa nu mai cada peste alt text. Piesele, gaurile, cotele si fisierele pentru masini sunt
  aceleasi.
- O versiune noua ingheata si K. O regula aparuta dupa inghetare nu se adauga la ea: codul care citeste o regula noua trebuie sa spuna
  ce inseamna lipsa ei („ca inainte”), altfel s-ar schimba piesele unei oferte deja trimise. Trei locuri iau totusi valoarea de pornire:
  rostul imbinarii (`jointMm`), grupa `joints` si grupele `lists` si `machine`; azi fiecare versiune inghetata le are scrise. O limita
  de masina care lipseste e socotita nespusa de firma, deci doar avertizeaza. Pazeste `own-frozen.test.ts`, cu fotografia
  regulilor din 30 decembrie 2026 (20 de corpuri: cote, cant, gauri, feronerie). Pentru reguli noi se adauga alta fotografie, cea veche
  nu se rescrie.

### 11.2 Corpul, cu valorile de pornire

| Ce | Pornire |
|---|---|
| Lateralele | stau pe fund; laterala ramasa la vedere acopera capatul fundului (la corpul suspendat) |
| Placa de sus | intre laterale; peste ele la corpul de podea cu blatul lui si la cel cu usa rabatabila; doua legaturi de 80 sub blat |
| Politele | retrase 2 in fata. Corpul mai inalt de 1500 are o polita fixa (cea de deasupra barei, altfel cea mai apropiata de mijloc); coloana cu cuptor sau frigider are 3, cu tot cu cele de la aparat |
| Spatele subtire | cu 3 mai mic decat corpul; lipseste la chiuveta, la corpul de cuptor si in dreptul aparatului din coloana |
| Fronturile | rost de 3 intre ele (1,5 pe fiecare latura), cota rotunjita in jos; o usa pana la 700 latime |
| Balamalele | 2 pana la 900, 3 pana la 1600, 4 pana la 2000, 5 pana la 2400, apoi 6; la 100 de capete, restul la distante egale |
| Imbinarile | la 50 de fata si de spate, apoi cel mult 450 intre ele; pe legaturi la 20 de margini |
| Sertarele | cutie din PAL pe glisiere ascunse; laterala de 90, 200 sau 400, cea mai mare care are loc sub frontul de deasupra. Cand niciuna nu umple macar 60 % din loc, laterala se taie la locul ramas; sub 90 mm nu mai incap prinderile |
| Fronturile frigiderului incorporat | egale, cu rostul firmei intre ele, in inaltimea scrisa; se taie dupa fisa frigiderului, iar pagina o cere (`FRIDGE_FRONTS`) |
| Corpul suspendat | la inaltimea picioarelor, a corpului de jos, a blatului de 38 si a 650 deasupra lui; cel prea inalt coboara cat sa incapa sub peretele pe care sta, iar fara un perete ales sub cel mai scund al camerei desenate; cand camera nu e desenata, sub un tavan de 2600 (`hangingMm`). La fel in 3D, in desenele si oferta clientului si in productie. Masca de lavoar suspendata incepe la 250 de podea, iar oglinda se termina la 2000 (`typeMountMm`); masca sta pe perete intre corpurile de jos, oglinda deasupra lor (`hungLevel`). Inaltimea scrisa de om ramane |
| Desenul 2D al ofertei | este 3D-ul versiunii privit din camera (`placeAs3d`, din `sceneOf`): fiecare bucata la locul si la inaltimea ei, perete dupa perete, de la stanga la dreapta. Ce sta peste sau in alta piesa (suspendatele, cuierul si oglinda peste bancheta, lavoarul pe masca, casetiera in birou) ramane acolo; ce sta in fata altei piese (insula, masa) vine separat, dupa ea. Umplerile si laturile vazute tin loc ca in 3D, iar coltul din stanga e intors. Golurile dintre corpuri se inchid; raman doar cand toate au cota din planul clientului si stau pe un singur perete. O camera ceruta pe pereti are cate un desen pe perete cat timp fiecare corp mai sta pe al lui; daca firma a mutat unul pe altul, are un singur desen. Peste 40 de bucati intr-o vedere, fiecare corp se deseneaza o data. Versiunile fara regulile firmei se deseneaza ca inainte. In 3D, fronturile frigiderului, masca de capat si umplerea mai inalte de 1300 tin si locul de sus |
| Coloana cu aparat | usa de jos se termina la nivelul corpurilor de langa ea; restul de sus se imparte la celelalte usi. Nisa e exact cat s-a scris; la cuptorul de sub blat, frontul de sub el se socoteste dupa fata aparatului |
| Polita fixa | doar unde sertarele si usile ii lasa loc; altfel ramane mobila, iar pagina o spune |
| Picioarele si plinta | 120 in bucatarie, 80 in rest; plinta cu 2 mai joasa, retrasa 70 / 5, intoarsa pana la perete la capatul liber |
| Cantul | 1 si 2 mm; masina freseaza 1 mm inainte sa lipeasca, deci **cota de taiat = cota finita − cant + frezare** pe fiecare muchie |
| Usile glisante | corpul porneste de la 650 adancime; despartitorul si politele sunt mai putin adanci cu locul sinelor (din regula „Uși glisante”, plus 2, rotunjit in sus: 85 la pornire). La client usile se vad acolo unde se fac, intre laterale, si la dulapul cerut pe zone |
| Corpul nou | porneste cu cotele firmei si cu numarul ei de usi; corpurile puse deja in proiect raman cum sunt |

Latura la vedere se face cu masca separata sau chiar din laterala; se alege pe firma si, daca e nevoie, pe un singur corp (fila „Poziție”).

### 11.3 Gaurile legate de o marca

Cupa demontabila Ø25, polita fixa pe Ø20, diblurile cupei, cutia de sertar si picioarele presate sunt **propuneri**: se vad la intrebari, dar
gaura se da abia dupa ce firma raspunde. Pana atunci fisa spune „dupa sablon”, ca la §4. Restul (eurosurub, butoni, cupa Ø35, placuta) se
gaureste de la inceput.

O glisiera facuta pentru alta cutie decat cea taiata (de exemplu una care cere laterale de cel mult 16) nu se mai propune. Daca firma o avea
salvata, pagina o spune o singura data, iar cutia nu primeste nici gauri, nici program: o cutie taiata pe jumatate dupa o fisa si pe jumatate
dupa alta nu se poate monta.

Firma care pune suportii politelor cu sablonul ei („Fără găuri”) ii are mai departe pe lista de feronerie, ca pe manere si picioare.

### 11.4 „Cum lucreaza firma” (`/quoting/rules/how-we-work`)

- `production/questions.ts` e lista unica: intrebarea, regulile pe care le scrie, felul raspunsului, siguranta (`sure` / `brand` /
  `confirm`), corpul de proba si in ce intra raspunsul. Ecranul, progresul si salvarea citesc aceeasi lista; un test cere ca fiecare regula
  noua sa aiba intrebarea ei.
- Cele mai importante intrebari vin la prima trecere; restul stau la „Mai multe cote”. Fiecare are un desen si un corp de proba facut cu
  motorul adevarat, care arata ce se schimba.
- `PATCH /quoting/rules/answers`: doar raspunsurile schimbate, sterse sau amanate, imbinate pe server sub blocarea randului firmei, cu
  `If-Match` = `updatedAt` din `GET /quoting/rules` (409 `CONCURRENT_MODIFICATION`). Drepturile sunt cele ale regulilor. La `PUT` cu
  `production` peste reguli deja salvate, antetul e obligatoriu.
- Raspunsurile nesalvate raman pe ecran si la schimbarea limbii (`lib/quoting/saver-registry.ts`; se sterg la deconectare). Daca un coleg a
  raspuns intre timp altfel la aceeasi intrebare, pagina o spune inainte sa se scrie peste raspunsul lui; la fel pagina cu toate cotele.
  „Toate sunt ca la noi” nu confirma pornirea peste un raspuns scris si nesalvat: intrebarea lui ramane pe dinafara, iar fereastra o spune.
- O cota de gaurire salvata inainte ca limitele ei sa se stranga se citeste la marginea cea mai apropiata (`withinLimits` in
  `rule-answers.ts`), iar urmatoarea salvare o scrie asa. Versiunile inghetate raman cu cota lor.
- `GET /quoting/projects/:id` intoarce si `construction`, ca spatiul de lucru sa porneasca un corp nou dupa regulile firmei.
- In „Producție”, un mesaj care pleaca dupa un raspuns (gaurile balamalelor, ale glisierelor, ale picioarelor, prinderea de la vedere,
  imbinarea cutiei de sertar) are butonul „Răspunde la întrebare”, care deschide chiar intrebarea lui (`ISSUE_QUESTION` in
  `lib/quoting/production-flow.ts`).

### 11.5 Lista si programele

- **Lista cu 14 coloane** (`export/list14.ts`, `export/xls.ts`): un fisier .xls pe proiect, randurile grupate pe material: corp, cod,
  textura, grosime, cota de taiat, bucati, structura, cantul pe patru muchii, cod de bare = numele programului. Cantul din fata al fundului,
  legaturilor si politelor se scrie pe a doua muchie lunga (pe fise si in programele de gaurire, fata e mereu L1; pagina si CITESTE o spun).
  Foaia nu are loc de observatii, deci o piesa cu o eroare sau una care nu se taie la cota calculata **nu are rand**: pagina le numeste, cu
  legatura la fiecare, iar CITESTE din pachet le are in paragraful lor. La celelalte liste raman in fisier, ca inainte.
- **Coduri de piese** dupa felul lor, schimbate de firma; programul = codul + numarul corpului + numarul piesei.
- **MPR** are doua dialecte: cel obisnuit, neschimbat, si forma programelor de pe Weeke si Excitech, cea de pornire (D-OR-42). A doua e scrisa
  dupa programe adevarate, care nu sunt in depozit; din ele s-a luat doar forma, iar gaurile raman ale regulilor si ale fiselor de produs:
  - programul vede placa dinspre interior (fata A sus) si o asaza ca in programele primite (`programs.ts`, `lieOf`): muchia din fata a corpului
    spre operator, capatul de jos in stanga la laterala din dreapta si in dreapta la cea din stanga; usa cel putin la fel de inalta cat lata,
    cu balamalele spre operator. Altfel stau: laterala mai joasa decat adanca, cu muchia din fata in dreapta; fundul, placa de sus si polita
    fixa mai inguste decat adanci, cu ea in stanga; peretii cutiei de sertar si frontul ei, cand sunt mai lungi decat inalti, cu muchia de
    jos spre operator; usa mai joasa decat lata, cu balamalele in stanga; clapeta, cu balamalele spre spatele mesei cand e mai lata decat
    inalta, altfel in stanga (usa joasa si clapeta nu au model in programele primite). Fata si spatele cutiei sunt vazute din exterior (fata
    B sus), cu locasurile excentricelor in sus. Montantul mai lat decat inalt nu se roteste cat timp masina ia latura lui scurta pe X. La
    masina care intoarce placa, asezarea e cea dinainte;
  - ordinea: gaurile de sus (102), canalele (109), muchiile (103), gaurile de pe fata de jos (131);
  - muchiile: stanga si cea dinspre operator in `KO="00"`, dreapta in `KO="01"`, spatele mesei in `KO="03"`; sensul e mereu `XP` sau `YP`;
  - gaura strapunsa e `BM="LSL"` si trece de placa cu cat spune regula (2 la pornire); cotele au cel mult doua zecimale. De `l`, `w` si
    `t` tine doar marimea placii: gaurile au cote fixe, deci CITESTE cere sa nu fie schimbate in program.
- La raspunsul „Nu” la „Ambele fete dintr-o trecere”, piesa gaurita pe ambele fete are doua programe, ca inainte. Formatele care nu pot scrie
  fata de jos (CIX, XXL, TCN, KDT, DXF) refuza piesa si spun ce raspuns o rezolva (`BELOW_FORMAT`). Eticheta si lista de debitare nu stiu
  formatul ales, deci ii dau totusi un cod de bare: pagina si CITESTE cer sa nu fie scanat.
- Niciun fisier facut de aplicatie nu a rulat pe o masina; pagina si CITESTE cer intai un rest de placa.
- Limitele masinilor (cea mai mica si cea mai mare piesa, adancimea in cant, burghiele) nu dau niciodata erori. **Cat timp firma nu le-a spus**
  (`rules.machine.assumed`), limita e pusa de noi si da doar de stire: „Verifică mașina ta”, cu drumul la intrebare; piesa primeste fisier, iar
  CITESTE o trece la „DE VERIFICAT PE MAȘINA DUMNEAVOASTRĂ”. **Dupa raspunsul ei**, piesa peste limita primeste avertizare si ramane fara fisier de
  gaurire. Pagina si fisierele hotarasc la fel, din aceeasi functie (`machineSays`); versiunea inghetata tine minte ce nu spusese firma.
- **„Necesarul pe furnizor”** spune despre glisiere la fel ca lista de la „Cumpără materiale”: sertarul de la 800 latime in sus si cel de sub
  cuptor cer alta glisiera, al carei cod nu se stie, deci au randul lor, fara cod (`runnersApart`). La fel sertarul care se deschide prin
  apasare: randul lui, cu codul variantei lui cand se stie. Pretul ramane cel din oferta.
- **Piesa care nu se taie ca in plan** (cutia ceruta altfel de glisiera, sistemul de sertar nehotarat) nu are rand in foaie si, la firma cu
  regulile ei, nici fisier de gaurire, nici loc in placile pentru freza CNC, nici desen de gaurit (pe hartie si pe ecran): gaurile
  s-ar masura de la alta margine. Eticheta, fisa, pagina si CITESTE spun de ce (`SIZE_UNSETTLED`).

### 11.6 Cum se verifica

- `test/own-rules-cabinets.test.ts`: patru corpuri socotite separat de cod, cu 47 de placi si 416 gauri; aceleasi cote, cant si burghie.
- `test/own-joints*.test.ts`: peste o mie de corpuri, cu zece feluri de raspunsuri: nicio eroare, imbinarile gaurite = cele din pret.
- `test/construction-*.test.ts`, `test/own-cabinet.test.ts`, `test/questions.test.ts`: motorul, corpul nou si registrul intrebarilor.
- `test/own-hung.test.ts`: la toate felurile de corp, ciorna si versiunea trimisa din ea au aceleasi piese, gauri si feronerie; masca de
  lavoar si oglinda stau la cotele lor in 3D si in planificator.
- `test/own-sliding.test.ts`: dulapul cu usi glisante (placile din spatele sinelor) si locul balamalelor pe usa scunda.
