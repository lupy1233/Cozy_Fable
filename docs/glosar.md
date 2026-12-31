# Glosar — cuvintele pe care le folosim în aplicație

Un singur nume pentru un singur lucru. Folosește lista asta când scrii orice text nou (ecran, buton,
mesaj de eroare, e-mail, notificare), în română și în engleză. Stabilită la etapa 8 a reparațiilor
(problema 42, `i1`), după răspunsurile proprietarului produsului (i1-1, i1-2, i1-3).

Reguli generale:

- Româna se scrie cu diacritice. Textele sunt simple și directe, fără jargon și fără englezisme.
- Se spune **„firmă”**, niciodată „atelier” (nici „workshop” în engleză). Regulă permanentă.
- Se schimbă doar cuvintele, nu sensul: un text trebuie să spună adevărul despre ce face aplicația azi.
- Codurile rămân cum sunt: cheile JSON, valorile din baza de date (`IN_MARKETPLACE`, `SLA_EXPIRED`),
  adresele (`/marketplace`). Glosarul se aplică doar textului văzut de oameni.
- În afara glosarului: ecranele de administrare (`Admin*`, texte interne) și textele juridice
  (`Legal.*`: Termeni, Confidențialitate, Reguli pentru firme — se schimbă doar cu o versiune nouă a lor).

## Termenii

| Termenul ales (RO / EN) | Ce înseamnă | Nu se mai folosește |
|---|---|---|
| **cerere** / request | Ce publică clientul, până acceptă o ofertă. | „comandă” / „order” înainte de acceptare |
| **comandă** / order | Același lucru, DUPĂ ce clientul a acceptat o ofertă (a comandat). Ex.: „Comandă livrată”, „Comanda a fost anulată”. | „lucrare”, „proiect” (pentru lucrul acceptat), „job” |
| **plată** / payment | Ce plătește firma pentru credite sau abonament, în portofel și facturare. | „comandă” / „order” la plățile firmei |
| **Cerere nouă** / New request | Titlul formularului. Deasupra: „Mobilier la comandă” / „Custom furniture”. | „Configurează-ți proiectul”, „Comandă nouă” |
| **Am deja un proiect** / I already have a project | Modul în care clientul are deja proiectul tehnic. | „Am proiectul propriu”, „Proiect propriu” |
| **Mesaj pentru firme** / Message for companies | Câmpul liber din Date generale, citit de firme. | „Detaliile proiectului”, „Descriere” (pentru același câmp) |
| **Adresa montajului** / Installation address | Unde se montează mobilierul (titlul secțiunii și rândul de pe pagina cererii). Câmpul de completat din formular se numește „Stradă și număr” / „Street and number”. | „Locul montajului”, „Adresă” ca titlu |
| **Date generale** / General details | Ecranul cu buget, termen, adresă, contact, mesaj. | „Detalii generale”, „General info” |
| **Mărime** / Size | Mărimea cererii: mică, medie, mare. | „Dimensiune” (dimensiunile sunt măsurile fizice) |
| **lei** | Moneda, și în textele în engleză. | „RON” în texte |
| **Verifică și publică** / Review and publish | Ultimul pas al formularului. Butonul spre el: „Spre verificare” / „To review”. La editarea unei cereri publicate: „Verifică și salvează” / „Review and save”. | „Sumar” / „Summary” ca nume de pas |
| **Fișa cererii** / Request sheet | Rezumatul cererii de lângă formular și de pe pagina cererii. | „Fișa proiectului” |
| **Proiectare cu plată** / Paid design | Clientul plătește firma ca să proiecteze piesele împreună. Se spune și drumul: „Firmele îți trimit întâi prețul proiectării și ce include; apoi alegi firma cu care proiectezi piesele.” În mijlocul propoziției se scrie cu literă mică. Bifa și confirmările spun „proiectare cu plată”, ca omul să știe că plătește înainte să confirme. | „Proiectare plătită”, „Proiectare cu plată inclusă”, „Ajutor la proiectare”, „cer ajutor”, „bifa de ajutor”, „contra cost”, „Design help”, „ask for help” |
| **cu firma** / with the company | Cine stabilește detaliile la proiectarea cu plată. | „cu proiectantul”, „with the designer” |
| **Cereri disponibile** / Available requests | Ecranul (și meniul) firmei cu cererile pe care le poate prelua. | „Marketplace”, „Piață” |
| **cererea ajunge la firmele din zonă** | Ce i se spune clientului la publicare. Starea: „Disponibilă firmelor” / „Open to companies”. | „trimiți cererea în marketplace”, „În marketplace” |
| **Locuri ocupate {active} din {max}** / {active} of {max} places taken | Câte firme au preluat cererea din câte pot. Plin: „Toate locurile ocupate”. | „Sloturi”, „Slots” |
| **Termen de răspuns** / Response deadline | Timpul firmei pentru a trimite oferta după preluare. | „SLA”, „Termen ofertă (SLA)”, „SLA în pauză” |
| **Anulată: nu a fost atribuită la timp** / Cancelled: not assigned in time | Preluarea anulată pentru că nimeni din echipă nu a primit-o. | „Anulată (neatribuită)” |
| **Ce vrei să mobilezi?** / What do you want to furnish? | Titlul coșului; subtitlul pomenește camerele și piesele. | „Ce camere vrei să mobilezi?” |
| **Istoric credite** / Credit history | Secțiunea din portofel cu fiecare mișcare de credite a firmei (etapa 9). O mișcare fără nume cunoscut: „Altă mișcare” / „Other movement”. | — |
| **mesaje AI**, **pachet de mesaje AI**, **mesaje cumpărate** / AI messages, pack of AI messages, bought messages | Ce cumpără firma ca să folosească AI-ul din Ofertare după ce se termină cele din abonament (`docs/24`). | „credite” / „credits” pentru mesaje |
| **Anulează plata** / Cancel payment | Firma își anulează plata în așteptare, înainte de „Am plătit” (etapa 9). | „Anulează comanda” la plățile firmei |
| **Republică cu modificări** / Repost with changes | Clientul republică o cerere expirată, o singură dată, cu formularul schimbat; butonul de salvare: „Republică cu modificările” / „Repost with these changes” (etapa 9). | — |
| **Reîncadrează** / Reframe | Butonul din scena 3D care aduce piesa întreagă în cadru (etapa 9). | — |
| **(opțional)** / (optional) | Lângă eticheta unui câmp de dimensiune care poate rămâne gol (înălțimea pieselor înalte, etapa 10). Se scrie între paranteze, cu literă mică. | — |
| **de obicei {valoare}** / usually {value} | Indiciul sub un câmp opțional, cu valoarea tipică în unitatea aleasă („de obicei 240 cm”); doar indiciu, nu se salvează (etapa 10). | — |
| **Nu ai dat-o, o stabilești cu firma** / Not given, to be agreed with the company | Ce vede clientul în Fișă și în Sumar la o înălțime opțională lăsată goală. Firma vede „nespecificată de client” / „not given by the client” (etapa 10). | — |
| **corpuri de bază** / base units | Corpurile de bucătărie de sub blat, pe podea. La firmă, zona lor din ofertare: „Corpuri de jos” / „Base units”. | „corpuri jos” ca nume de zonă |
| **corpuri suspendate** / wall cabinets | Corpurile de bucătărie prinse pe perete, deasupra blatului. Întrebarea: „Vrei corpuri suspendate?” (etapa 10). | — |
| **Altă mărime** / Other size | A cincea alegere de saltea la patul din 3D, cu lățimea și lungimea saltelei (etapa 10). | — |
| **Lungime deschisă** / Extended length | Lungimea mesei extensibile când e deschisă; bifa: „Știu lungimea mesei deschise” (etapa 10). | — |
| **Extensibilă (se face pat)** / Sofa bed (pulls out into a bed) | Canapeaua care se desface în pat; pe fișă „Extensibilă” (etapa 10). Masa extensibilă rămâne „Extensibilă” / „Extendable”. | — |
| **Pregătește-ți firma** / Get your company ready | Cardul de pe panoul firmei cu pașii de pornire (portofoliu, locație și rază, e-mail de facturare; echipa și permisiunile ofertei — „opțional”) și progresul „{n} din {total}” / „{n} of {total}”; subtitlul: „Pași făcuți: …” / „Steps done: …” (etapa 11). Pașii se deschid cu „Deschide” / „Vezi”. | — |
| **Modifică** / Edit | Butonul de pe o locație a firmei: schimbi adresa și raza (etapa 11). Coordonatele nu se scriu; le calculăm noi din adresă. | — |
| **Schimbă poza** / Change photo | Butonul de pe un proiect din portofoliu care are poză; fără poză: „Adaugă o poză” / „Add a photo” (etapa 11). Un proiect are o singură poză, încărcată din calculator. | — |
| **ciornă** / draft | Peste tot, și în Studio: „Ciornele mele”, „Ciornă salvată în cont.” (etapa 12). | „draft”, „Drafturile mele” în română |
| **Altă mărime** / Other size | Și la patul din dormitor (etapa 12), ca la patul din 3D. | „Dimensiuni custom”, „Altă dimensiune”, „Custom dimensions” |
| **company** (EN) | În textele în engleză pentru client: „the company”, „Company decides” (etapa 12). Textele pentru firme mai spun „firm” (trecere separată). | „the firm”, „maker” în textele pentru client |
| **socket** (EN) | Priza, în engleza britanică; „where the water connections are” la spălătorie (etapa 12). | „outlet”, „hookup” |
| **Nerecomandat aici** / Not recommended here | Insigna roșie, cu triunghi, pe un material care nu ține în locul ales: PAL și MDF la balcon deschis, PAL la baia fără aerisire. Apare doar unde există insigna „Recomandat”; materialul rămâne de ales (etapa 12, PO c13-1). | — |
| **Detalii: {opțiune}** / Details: {option} | Numele butonului (i) pentru cititoarele de ecran, pe card și lângă titlul întrebării (etapa 12). | „Vezi detalii despre …” |
| **Balcon deschis — exterior** | Nota pentru firmă, prima în descrierea pieselor de pe un balcon deschis (balcon v4, etapa 12). | — |
| **versiune** / version | O ofertă trimisă din nou: „Versiunea 2”, „Versiunile ofertei” (28.12.2026). Textele pentru firme mai spun „variantă” (trecere separată). | „variantă” în textele pentru client |
| **dimensiuni** / sizes, dimensions | Măsurile unui corp din ofertă: lățime, înălțime, adâncime (28.12.2026). | „mărime” pentru măsuri („Mărime” e a cererii) |
| **Planul de debitare** / cutting plan | Cum se taie plăcile, după care lucrează firma: în Producție și în prezentarea ei de pe prima pagină (28.12.2026). „Planul de tăiere din ofertă (estimare)” e alt document, făcut înainte de producție, doar pentru preț. | „plan de tăiere” pentru cel din Producție |
| **Necesarul pe furnizor** / Supplier needs | Documentul din care se cumpără materialele, cu codurile articolelor: același nume în Producție, la Documente și în nota din arhivă (28.12.2026). „Listă pentru furnizor (Excel)” e altceva: un format al listei de debitare. | „Lista pentru furnizori”, „Supplier list” |

Etichetele scurte din Sumar și din Fișă numesc întrebarea, nu un răspuns: „Tip de balcon: Deschis”,
nu „Balcon închis: Deschis”.

## Numele pieselor și ale camerelor (etapa 12, `c11`)

Un singur nume pe piesă: în opțiune, în titluri, în câmpuri, în Sumar și în titlul cererii (generat de server).
Descrierea pieselor pentru firmă din fluxurile versionate rămâne neschimbată.

| RO | EN | Nu se mai folosește |
|---|---|---|
| **Comodă TV** | TV unit | „zonă TV”, „TV area” |
| **Bibliotecă** | Bookcase | — |
| **Rafturi de perete** | Wall shelves | — |
| **Dulap de depozitare** | Storage cabinet | — |
| **Băncuță** | Bench | „Bancuță” |
| **Noptieră** / 2 Noptiere (după număr) | Nightstand | „Noptiere” la una singură |
| **Altă piesă** / 2 Alte piese (în titlu) | Other piece | „Piese individuale” ca nume de piesă (rămâne doar numele tabului din coș), „Altceva”, „Something else” |
| **Birou de lucru** (piesa) | Desk | „Birou” pentru piesă — „Birou” / Office e camera (PO c11-1) |
| **Debara** | Storage room | „Pantry” (în engleză „Tall / pantry” rămâne: e dulapul de bucătărie) |
| **Dressing** | Dressing room (în opțiuni: „Walk-in wardrobe”) | „closet” |
| **Pe un perete** (forma liniară) | Along one wall | „Liniară”, „Drept” ca etichetă, „Straight” |

Sumarul numără ca în coș: „O cameră · 2 piese” / „1 room · 2 pieces”, nu „3 camere”.

## Șablonul de titlu (din 2026-12-28, D-E16-1)

- Titlul e o propoziție scurtă, cu piesa la forma ei firească, fără liniuță.
- Materialul: **„Materialul patului”** (piesa întreagă), **„Materialul fronturilor la dulap”**, **„Materialul cadrului
  la canapea”** (tapițate), **„Materialul ramei la oglindă”**. EN: „Bed material”, „Front material for the wardrobe”.
- Deschiderea: **„Cum se deschide comoda”** / „How the dresser opens”.
- Listele de piese: **„Ce piese îți trebuie?”** în toate camerele. Schița: „Ai o schiță a {camerei}?” la camere,
  „Ai o schiță pentru această piesă?” la piese.
- Piesele 3D: **„Creează {piesa}”** / „Create your {piece}”.
- Un titlu de peste 40 de caractere are lângă el o etichetă scurtă de rezumat (`summaryLabel`).

## Prețurile orientative (etapa 12, `c12`, PO c12-1)

- RO: **„600–1.100 lei / m liniar”** — punct de mii, liniuță (–) fără spații, „+” doar pentru costuri în plus
  („+30–60 lei / front”). Unitățile permise, scrise întreg după „ / ”: m liniar, bucată, front, sertar, corp,
  modul, accesoriu. Se mai acceptă procentele („+10–15% față de …”), comparațiile („față de una fixă”) și
  „inclus” / „incluse de regulă”.
- EN: **„600–1,100 lei per linear metre”** — virgulă de mii, „lei” după număr, „per linear metre | piece | front |
  drawer | unit | module | accessory”, „vs …”, „included” / „usually included”.
- Nu se mai folosesc: „lei/ml”, „lei/buc”, „lei / buc”, „/lm”, „RON”, „lei pe metru liniar”.
- Sub orice preț pe metru liniar, fereastra de detalii explică o dată ce e metrul liniar
  (`Configurator.info.linearMetreNote`).
- Opțiunea „Fără” nu are preț (cheia lipsește, nu e „inclus”).

## Engleza

O singură engleză, britanică: metre, centimetre, millimetre, colour, grey, centre, minimise, organising, socket,
„L-shaped” / „U-shaped”.

## Excepții (rămân așa)

- „Nu știu exact ce vreau, am nevoie de ajutor” — titlul cartonașului de pornire descrie situația
  clientului; insigna de sub el spune „Proiectare cu plată”.

- „mobilier **la comandă**” — înseamnă „făcut pe măsură”, nu comanda după acceptare.
- Referința din transferul bancar, **„Comanda {ref}”**, rămâne neschimbată: firma o scrie în
  ordinul de plată, iar echipa o caută în extrasul băncii.
- „in this order” în engleză (ordinea întrebărilor) — alt sens al cuvântului.
- „lucrare” cu alt sens: lucrările din portofoliul firmei, subtotalul manoperei din ofertă
  („Subtotal lucrare”), expresia „montajul e o lucrare în sine”.
- Textele pentru firmă generate din cod în `packages/shared` (descrierea camerelor) sunt înghețate;
  ele nu conțin termenii interziși.

## Verificare automată

Testul `apps/frontend/src/messages/glossary.test.ts` caută variantele vechi în `ro.json` și `en.json`
și pică dacă apar în afara excepțiilor de mai sus. Un termen nou în glosar = o regulă nouă în test.

De la etapa 12 testul mai oprește:
- în română: „draft”, „custom”, „showroom”, „live”, „King”, „click”, „slim”, „Amortizarea merită”;
- în engleză: formele americane, „outlet” și „hookup” (în afara `Admin*` / `Legal.*`);
- „firm” / „firms” / „firm's” în textele în engleză pentru client (`Configurator`, `Requests`, `Studio`,
  `Inspiration`, `Notifications.stageUpdated`, `Fulfillment.client*`; excepție: fermitatea pernei,
  `config3d.catalog.options.FIRM`);
- abaterile de la glosarul de piese, de la șablonul de titlu, de la „Ce piese îți trebuie?” și de la titlurile 3D.

Din 28.12.2026 mai oprește:
- în română: „Lista pentru furnizori”, „variantă” pentru o ofertă (în textele pentru client) și „mărime” pentru un corp din ofertă;
- în engleză: „supplier list”, „e-mail” (se scrie „email”) și „by when” (sună ca un termen-limită).

Prețurile au testul lor, `apps/frontend/src/messages/price-format.test.ts`: aceeași formă și aceleași cifre în
RO și EN pe orice cheie `Configurator.….price`, și cele viitoare.
