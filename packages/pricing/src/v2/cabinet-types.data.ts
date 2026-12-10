/* GENERAT de scripts/genereaza-tipuri-v2.mjs din src/legacy/tipuri-corpuri.js (dff43fe). Nu se editeaza de mana:
   orele de baza (oreBaza) si dimensiunile implicite sunt datele motorului vechi; testul v2-data verifica egalitatea. */
import type { CabinetTypeDef, RoomTypeDef } from './types';

export const CABINET_TYPE_DEFS: Record<string, CabinetTypeDef> = {
  "buc_baza": {
    "nume": "Corp bază cu uși",
    "camera": "bucatarie",
    "emoji": "🗄️",
    "forma": "standard",
    "descriere": "Corp de bază sub blat, cu uși și opțional sertar sus",
    "dims": {
      "latime": 600,
      "inaltime": 742,
      "adancime": 560
    },
    "campuri": [
      "polite",
      "usi",
      "sertare"
    ],
    "optiuni": [
      "deschidere",
      "tipSertar",
      "soclu",
      "subBlat",
      "contrablat",
      "decupaje"
    ],
    "implicite": {
      "polite": 1,
      "usi": 2,
      "sertare": 0,
      "soclu": "plinta",
      "subBlat": true,
      "contrablat": true
    },
    "oreBaza": 1.2
  },
  "buc_sertare": {
    "nume": "Corp bază cu sertare",
    "camera": "bucatarie",
    "emoji": "🧰",
    "forma": "standard",
    "descriere": "Corp de bază integral cu sertare",
    "dims": {
      "latime": 600,
      "inaltime": 742,
      "adancime": 560
    },
    "campuri": [
      "sertare"
    ],
    "optiuni": [
      "tipSertar",
      "deschidere",
      "soclu",
      "subBlat",
      "contrablat",
      "decupaje"
    ],
    "implicite": {
      "polite": 0,
      "usi": 0,
      "sertare": 3,
      "tipSertar": "tandembox",
      "soclu": "plinta",
      "subBlat": true,
      "contrablat": true
    },
    "oreBaza": 1
  },
  "buc_chiuveta": {
    "nume": "Corp chiuvetă",
    "camera": "bucatarie",
    "emoji": "🚰",
    "forma": "standard",
    "descriere": "Corp sub chiuvetă — fără polițe, fund decupat pentru sifon",
    "dims": {
      "latime": 800,
      "inaltime": 742,
      "adancime": 560
    },
    "campuri": [
      "usi"
    ],
    "optiuni": [
      "deschidere",
      "soclu",
      "subBlat",
      "contrablat",
      "decupaje"
    ],
    "implicite": {
      "polite": 0,
      "usi": 2,
      "sertare": 0,
      "soclu": "plinta",
      "subBlat": true,
      "contrablat": true,
      "decupaje": 1
    },
    "obs": "Fund decupat pentru sifon; fără poliță",
    "oreBaza": 1.3
  },
  "buc_colt": {
    "nume": "Corp colț (L)",
    "camera": "bucatarie",
    "emoji": "📐",
    "forma": "colt",
    "descriere": "Corp de colț în L, fronturi bifold pe balamale de unghi",
    "dims": {
      "latime": 900,
      "latime2": 900,
      "inaltime": 742,
      "adancime": 560
    },
    "campuri": [
      "polite"
    ],
    "optiuni": [
      "deschidere",
      "soclu",
      "subBlat",
      "contrablat",
      "politaRotativa",
      "decupaje"
    ],
    "implicite": {
      "polite": 1,
      "usi": 2,
      "sertare": 0,
      "soclu": "plinta",
      "subBlat": true,
      "contrablat": true,
      "decupaje": 0
    },
    "oreBaza": 2.2
  },
  "buc_jolly": {
    "nume": "Corp jolly",
    "camera": "bucatarie",
    "emoji": "🍾",
    "forma": "jolly",
    "descriere": "Corp îngust (150–350 mm) — condimente/sticle, opțional coș extractibil",
    "dims": {
      "latime": 200,
      "inaltime": 742,
      "adancime": 560
    },
    "campuri": [
      "polite"
    ],
    "optiuni": [
      "deschidere",
      "soclu",
      "subBlat",
      "contrablat",
      "flacon"
    ],
    "implicite": {
      "polite": 2,
      "usi": 1,
      "sertare": 0,
      "soclu": "plinta",
      "subBlat": true,
      "contrablat": true
    },
    "oreBaza": 1.3
  },
  "buc_suspendat": {
    "nume": "Corp suspendat cu uși",
    "camera": "bucatarie",
    "emoji": "🚪",
    "forma": "standard",
    "descriere": "Corp suspendat clasic, uși verticale",
    "dims": {
      "latime": 600,
      "inaltime": 720,
      "adancime": 320
    },
    "campuri": [
      "polite",
      "usi"
    ],
    "optiuni": [
      "deschidere",
      "led",
      "sticla"
    ],
    "implicite": {
      "polite": 2,
      "usi": 2,
      "sertare": 0,
      "soclu": "fara"
    },
    "suspendat": true,
    "superior": true,
    "oreBaza": 1
  },
  "buc_suspendat_clapeta": {
    "nume": "Suspendat cu clapetă",
    "camera": "bucatarie",
    "emoji": "🔼",
    "forma": "clapeta",
    "descriere": "Corp suspendat cu front orizontal pe pistoane de gaz",
    "dims": {
      "latime": 800,
      "inaltime": 360,
      "adancime": 320
    },
    "campuri": [
      "polite"
    ],
    "optiuni": [
      "deschidere",
      "led",
      "sticla"
    ],
    "implicite": {
      "polite": 0,
      "usi": 1,
      "sertare": 0,
      "soclu": "fara"
    },
    "suspendat": true,
    "superior": true,
    "oreBaza": 1.2
  },
  "buc_coloana": {
    "nume": "Coloană cuptor (2 uși)",
    "camera": "bucatarie",
    "emoji": "🏛️",
    "forma": "standard",
    "descriere": "Corp înalt cu nișă deschisă pentru cuptor (600 mm) și uși suprapuse sus / jos",
    "dims": {
      "latime": 600,
      "inaltime": 2140,
      "adancime": 560
    },
    "campuri": [
      "polite",
      "usi",
      "sertare"
    ],
    "optiuni": [
      "deschidere",
      "tipSertar",
      "soclu",
      "usiStivuite",
      "nisa"
    ],
    "implicite": {
      "polite": 2,
      "usi": 2,
      "sertare": 0,
      "soclu": "plinta",
      "usiStivuite": true,
      "nisa": 600
    },
    "obs": "Nișa e deschisă (fără front); prevedeți ventilație pentru electrocasnicul încorporabil",
    "oreBaza": 2
  },
  "buc_coloana_sertar": {
    "nume": "Coloană cuptor cu sertar",
    "camera": "bucatarie",
    "emoji": "🏛️",
    "forma": "standard",
    "descriere": "Corp înalt cu nișă deschisă pentru cuptor (600 mm), sertar sub nișă și ușă deasupra",
    "dims": {
      "latime": 600,
      "inaltime": 2140,
      "adancime": 560
    },
    "campuri": [
      "polite",
      "usi",
      "sertare"
    ],
    "optiuni": [
      "deschidere",
      "tipSertar",
      "soclu",
      "usiStivuite",
      "nisa"
    ],
    "implicite": {
      "polite": 1,
      "usi": 1,
      "sertare": 1,
      "tipSertar": "tandembox",
      "soclu": "plinta",
      "usiStivuite": true,
      "nisa": 600
    },
    "zonaSertare": 200,
    "obs": "Nișa e deschisă (fără front); sub cuptor e un sertar de 200 mm, ușa acoperă zona de deasupra.",
    "oreBaza": 2
  },
  "buc_coloana_frigider": {
    "nume": "Coloană frigider încorporabil",
    "camera": "bucatarie",
    "emoji": "🧊",
    "forma": "standard",
    "descriere": "Corp înalt cu nișă de 1780 mm pentru frigider/congelator încorporabil și un dulăpior cu ușă deasupra; fronturile aparatului se adaugă separat (Fronturi frigider încorporabil)",
    "dims": {
      "latime": 600,
      "inaltime": 2140,
      "adancime": 560
    },
    "campuri": [
      "polite",
      "usi"
    ],
    "optiuni": [
      "deschidere",
      "soclu",
      "usiStivuite",
      "nisa"
    ],
    "implicite": {
      "polite": 0,
      "usi": 1,
      "sertare": 0,
      "soclu": "plinta",
      "usiStivuite": true,
      "nisa": 1780
    },
    "nisaJos": true,
    "obs": "Nișa pornește de la fund și e închisă sus cu un panou fix; fronturile de pe ușile aparatului NU sunt incluse aici (adăugați tipul Fronturi frigider încorporabil)",
    "oreBaza": 2.2
  },
  "buc_corp_cuptor": {
    "nume": "Corp cuptor sub blat",
    "camera": "bucatarie",
    "emoji": "🔥",
    "forma": "standard",
    "descriere": "Corp de bază cu nișă deschisă de 600 mm pentru cuptor și un sertar dedesubt",
    "dims": {
      "latime": 600,
      "inaltime": 742,
      "adancime": 560
    },
    "campuri": [
      "sertare"
    ],
    "optiuni": [
      "tipSertar",
      "deschidere",
      "soclu",
      "subBlat",
      "contrablat",
      "decupaje",
      "nisa"
    ],
    "implicite": {
      "polite": 0,
      "usi": 0,
      "sertare": 1,
      "tipSertar": "tandembox",
      "soclu": "plinta",
      "subBlat": true,
      "contrablat": true,
      "decupaje": 1,
      "nisa": 600
    },
    "obs": "Decupaj în blat pentru plită; nișa rămâne fără front",
    "oreBaza": 1.2
  },
  "buc_hota": {
    "nume": "Corp hotă",
    "camera": "bucatarie",
    "emoji": "🌬️",
    "forma": "clapeta",
    "descriere": "Corp suspendat scund deasupra hotei încorporabile, cu front clapetă",
    "dims": {
      "latime": 600,
      "inaltime": 360,
      "adancime": 320
    },
    "campuri": [],
    "optiuni": [
      "deschidere",
      "led"
    ],
    "implicite": {
      "polite": 0,
      "usi": 1,
      "sertare": 0,
      "soclu": "fara"
    },
    "suspendat": true,
    "superior": true,
    "obs": "Prevedeți decupaj pentru tubulatura hotei",
    "oreBaza": 1.1
  },
  "buc_front_masina_vase": {
    "nume": "Front mașină de spălat vase",
    "camera": "bucatarie",
    "emoji": "🍽️",
    "forma": "front",
    "descriere": "Doar frontul (596×738, pe linia ușilor corpurilor de 742) fixat pe ușa mașinii de spălat vase încorporabile — verificați înălțimea maximă a frontului în fișa mașinii",
    "dims": {
      "latime": 596,
      "inaltime": 738,
      "adancime": 18
    },
    "campuri": [],
    "optiuni": [
      "deschidere"
    ],
    "implicite": {
      "polite": 0,
      "usi": 1,
      "sertare": 0
    },
    "oreBaza": 0.4
  },
  "buc_front_frigider": {
    "nume": "Fronturi frigider încorporabil",
    "camera": "bucatarie",
    "emoji": "🧊",
    "forma": "front",
    "descriere": "Fronturile (suprapuse) fixate pe ușile unui frigider/congelator încorporabil, fără corp propriu",
    "dims": {
      "latime": 596,
      "inaltime": 1780,
      "adancime": 18
    },
    "campuri": [
      "usi"
    ],
    "optiuni": [
      "deschidere"
    ],
    "implicite": {
      "polite": 0,
      "usi": 2,
      "sertare": 0
    },
    "oreBaza": 0.6
  },
  "dor_dulap": {
    "nume": "Dulap uși batante",
    "camera": "dormitor",
    "emoji": "🚪",
    "forma": "standard",
    "descriere": "Dulap clasic cu balamale, bară de haine și polițe",
    "dims": {
      "latime": 1000,
      "inaltime": 2200,
      "adancime": 560
    },
    "campuri": [
      "polite",
      "usi",
      "sertare",
      "bara"
    ],
    "optiuni": [
      "deschidere",
      "tipSertar",
      "soclu",
      "led"
    ],
    "implicite": {
      "polite": 1,
      "usi": 2,
      "sertare": 0,
      "bara": true,
      "soclu": "picioare"
    },
    "oreBaza": 2
  },
  "dor_dulap_glisant": {
    "nume": "Dulap uși glisante",
    "camera": "dormitor",
    "emoji": "↔️",
    "forma": "standard",
    "descriere": "Dulap cu sistem de uși glisante — fără balamale",
    "dims": {
      "latime": 1800,
      "inaltime": 2200,
      "adancime": 600
    },
    "campuri": [
      "polite",
      "usi",
      "bara"
    ],
    "optiuni": [
      "soclu",
      "led"
    ],
    "implicite": {
      "polite": 2,
      "usi": 2,
      "sertare": 0,
      "bara": true,
      "deschidere": "glisante",
      "soclu": "picioare"
    },
    "deschidereFixa": "glisante",
    "oreBaza": 2.4
  },
  "dor_supra": {
    "nume": "Supraînălțare dulap",
    "camera": "dormitor",
    "emoji": "📦",
    "forma": "standard",
    "descriere": "Corp scund așezat peste dulap, cu uși (fără picioare)",
    "dims": {
      "latime": 1000,
      "inaltime": 500,
      "adancime": 560
    },
    "campuri": [
      "polite",
      "usi"
    ],
    "optiuni": [
      "deschidere"
    ],
    "implicite": {
      "polite": 0,
      "usi": 2,
      "sertare": 0,
      "soclu": "fara"
    },
    "oreBaza": 1
  },
  "dor_comoda": {
    "nume": "Comodă cu sertare",
    "camera": "dormitor",
    "emoji": "🧰",
    "forma": "standard",
    "dims": {
      "latime": 800,
      "inaltime": 820,
      "adancime": 450
    },
    "campuri": [
      "sertare"
    ],
    "optiuni": [
      "tipSertar",
      "deschidere",
      "soclu"
    ],
    "implicite": {
      "polite": 0,
      "usi": 0,
      "sertare": 4,
      "soclu": "picioare"
    },
    "oreBaza": 1
  },
  "dor_noptiera": {
    "nume": "Noptieră",
    "camera": "dormitor",
    "emoji": "🛏️",
    "forma": "standard",
    "dims": {
      "latime": 450,
      "inaltime": 500,
      "adancime": 420
    },
    "campuri": [
      "polite",
      "usi",
      "sertare"
    ],
    "optiuni": [
      "deschidere",
      "tipSertar",
      "soclu"
    ],
    "implicite": {
      "polite": 0,
      "usi": 1,
      "sertare": 1,
      "soclu": "picioare"
    },
    "oreBaza": 0.9
  },
  "dre_modul_polite": {
    "nume": "Modul deschis cu polițe",
    "camera": "dressing",
    "emoji": "🗂️",
    "forma": "standard",
    "descriere": "Modul fără front, doar polițe",
    "dims": {
      "latime": 600,
      "inaltime": 2400,
      "adancime": 500
    },
    "campuri": [
      "polite"
    ],
    "optiuni": [
      "spateVazut",
      "led",
      "soclu"
    ],
    "implicite": {
      "polite": 5,
      "usi": 0,
      "sertare": 0,
      "deschidere": "fara",
      "soclu": "picioare"
    },
    "deschidereFixa": "fara",
    "oreBaza": 1.3
  },
  "dre_modul_bara": {
    "nume": "Modul cu bară haine",
    "camera": "dressing",
    "emoji": "👔",
    "forma": "standard",
    "dims": {
      "latime": 1000,
      "inaltime": 2400,
      "adancime": 500
    },
    "campuri": [
      "polite",
      "bara"
    ],
    "optiuni": [
      "spateVazut",
      "led",
      "soclu"
    ],
    "implicite": {
      "polite": 1,
      "usi": 0,
      "sertare": 0,
      "bara": true,
      "deschidere": "fara",
      "soclu": "picioare"
    },
    "deschidereFixa": "fara",
    "oreBaza": 1.4
  },
  "dre_modul_sertare": {
    "nume": "Modul cu sertare interioare",
    "camera": "dressing",
    "emoji": "🧰",
    "forma": "standard",
    "dims": {
      "latime": 600,
      "inaltime": 2400,
      "adancime": 500
    },
    "campuri": [
      "polite",
      "sertare"
    ],
    "optiuni": [
      "tipSertar",
      "spateVazut",
      "led",
      "soclu"
    ],
    "implicite": {
      "polite": 3,
      "usi": 0,
      "sertare": 3,
      "deschidere": "fara",
      "soclu": "picioare"
    },
    "deschidereFixa": "fara",
    "oreBaza": 1.6
  },
  "liv_comoda_tv": {
    "nume": "Comodă TV",
    "camera": "living",
    "emoji": "📺",
    "forma": "standard",
    "dims": {
      "latime": 1600,
      "inaltime": 450,
      "adancime": 400
    },
    "campuri": [
      "polite",
      "usi",
      "sertare"
    ],
    "optiuni": [
      "deschidere",
      "tipSertar",
      "soclu",
      "led"
    ],
    "implicite": {
      "polite": 1,
      "usi": 2,
      "sertare": 2,
      "deschidere": "push",
      "soclu": "picioare"
    },
    "oreBaza": 1.4
  },
  "liv_biblioteca": {
    "nume": "Bibliotecă",
    "camera": "living",
    "emoji": "📚",
    "forma": "standard",
    "dims": {
      "latime": 900,
      "inaltime": 2000,
      "adancime": 350
    },
    "campuri": [
      "polite",
      "usi",
      "inaltimeUsi"
    ],
    "optiuni": [
      "deschidere",
      "spateVazut",
      "led",
      "soclu"
    ],
    "implicite": {
      "polite": 4,
      "usi": 2,
      "sertare": 0,
      "soclu": "picioare",
      "inaltimeUsi": 800
    },
    "obs": "Uși doar pe partea de jos (înălțimea zonei de uși e configurabilă); partea de sus rămâne deschisă",
    "oreBaza": 1.6
  },
  "liv_vitrina": {
    "nume": "Vitrină cu sticlă",
    "camera": "living",
    "emoji": "🥃",
    "forma": "standard",
    "dims": {
      "latime": 600,
      "inaltime": 1800,
      "adancime": 380
    },
    "campuri": [
      "polite",
      "usi"
    ],
    "optiuni": [
      "deschidere",
      "led"
    ],
    "implicite": {
      "polite": 3,
      "usi": 2,
      "sertare": 0,
      "sticla": true,
      "led": true,
      "soclu": "picioare"
    },
    "oreBaza": 1.8
  },
  "hol_cuier": {
    "nume": "Cuier panou",
    "camera": "hol",
    "emoji": "🧥",
    "forma": "panou",
    "descriere": "Panou de perete cu agățătoare metalice",
    "dims": {
      "latime": 900,
      "inaltime": 1800,
      "adancime": 18
    },
    "campuri": [
      "agatatori"
    ],
    "optiuni": [],
    "implicite": {
      "polite": 5,
      "usi": 0,
      "sertare": 0
    },
    "suspendat": true,
    "oreBaza": 0.8
  },
  "hol_pantofar": {
    "nume": "Pantofar",
    "camera": "hol",
    "emoji": "👞",
    "forma": "standard",
    "dims": {
      "latime": 800,
      "inaltime": 1000,
      "adancime": 350
    },
    "campuri": [
      "polite",
      "usi"
    ],
    "optiuni": [
      "deschidere",
      "soclu"
    ],
    "implicite": {
      "polite": 2,
      "usi": 2,
      "sertare": 0,
      "soclu": "picioare"
    },
    "oreBaza": 1.2
  },
  "hol_dulap": {
    "nume": "Dulap hol",
    "camera": "hol",
    "emoji": "🚪",
    "forma": "standard",
    "dims": {
      "latime": 600,
      "inaltime": 2200,
      "adancime": 560
    },
    "campuri": [
      "polite",
      "usi",
      "bara"
    ],
    "optiuni": [
      "deschidere",
      "soclu"
    ],
    "implicite": {
      "polite": 2,
      "usi": 1,
      "sertare": 0,
      "bara": true,
      "soclu": "picioare"
    },
    "oreBaza": 1.8
  },
  "bai_masca": {
    "nume": "Mască lavoar",
    "camera": "baie",
    "emoji": "🚰",
    "forma": "standard",
    "descriere": "Corp sub lavoar — decupaj sifon, materiale rezistente la umezeală",
    "dims": {
      "latime": 600,
      "inaltime": 600,
      "adancime": 460
    },
    "campuri": [
      "usi",
      "sertare"
    ],
    "optiuni": [
      "deschidere",
      "tipSertar",
      "soclu",
      "subBlat",
      "decupaje"
    ],
    "implicite": {
      "polite": 0,
      "usi": 2,
      "sertare": 0,
      "soclu": "picioare",
      "decupaje": 1
    },
    "obs": "Recomandat MDF vopsit sau PAL hidrofugat; decupaj pentru sifon",
    "oreBaza": 1.2
  },
  "bai_coloana": {
    "nume": "Coloană baie",
    "camera": "baie",
    "emoji": "🏛️",
    "forma": "standard",
    "dims": {
      "latime": 350,
      "inaltime": 1600,
      "adancime": 320
    },
    "campuri": [
      "polite",
      "usi"
    ],
    "optiuni": [
      "deschidere",
      "soclu"
    ],
    "implicite": {
      "polite": 3,
      "usi": 1,
      "sertare": 0,
      "soclu": "picioare"
    },
    "oreBaza": 1.2
  },
  "bai_masca_suspendata": {
    "nume": "Mască lavoar suspendată",
    "camera": "baie",
    "emoji": "🫧",
    "forma": "standard",
    "descriere": "Corp sub lavoar prins pe perete (fără picioare), cu sertare sau uși; decupaj sifon",
    "dims": {
      "latime": 800,
      "inaltime": 500,
      "adancime": 460
    },
    "campuri": [
      "usi",
      "sertare"
    ],
    "optiuni": [
      "deschidere",
      "tipSertar",
      "subBlat",
      "decupaje"
    ],
    "implicite": {
      "polite": 0,
      "usi": 0,
      "sertare": 2,
      "tipSertar": "tandembox",
      "soclu": "fara",
      "decupaje": 1
    },
    "suspendat": true,
    "obs": "Recomandat MDF vopsit sau PAL hidrofugat; prindere în minim 4 puncte",
    "oreBaza": 1.3
  },
  "bai_oglinda": {
    "nume": "Dulap cu oglindă",
    "camera": "baie",
    "emoji": "🪞",
    "forma": "standard",
    "descriere": "Corp suspendat deasupra lavoarului, fronturi oglindă",
    "dims": {
      "latime": 600,
      "inaltime": 700,
      "adancime": 150
    },
    "campuri": [
      "polite",
      "usi"
    ],
    "optiuni": [
      "led"
    ],
    "implicite": {
      "polite": 2,
      "usi": 2,
      "sertare": 0,
      "sticla": true,
      "soclu": "fara"
    },
    "suspendat": true,
    "obs": "Fronturile sunt oglindă pe suport",
    "oreBaza": 1
  },
  "bir_birou": {
    "nume": "Birou (masă de lucru)",
    "camera": "birou",
    "emoji": "💻",
    "forma": "masa",
    "descriere": "Blat de lucru pe laterale PAL cu traversă",
    "dims": {
      "latime": 1400,
      "inaltime": 750,
      "adancime": 600
    },
    "campuri": [],
    "optiuni": [],
    "implicite": {
      "polite": 0,
      "usi": 0,
      "sertare": 0
    },
    "oreBaza": 1.5
  },
  "bir_corp_sertare": {
    "nume": "Corp sertare birou",
    "camera": "birou",
    "emoji": "🧰",
    "forma": "standard",
    "dims": {
      "latime": 400,
      "inaltime": 600,
      "adancime": 500
    },
    "campuri": [
      "sertare"
    ],
    "optiuni": [
      "tipSertar",
      "deschidere",
      "soclu"
    ],
    "implicite": {
      "polite": 0,
      "usi": 0,
      "sertare": 3,
      "soclu": "picioare"
    },
    "oreBaza": 1
  },
  "bir_etajera": {
    "nume": "Etajeră",
    "camera": "birou",
    "emoji": "📚",
    "forma": "standard",
    "dims": {
      "latime": 800,
      "inaltime": 1000,
      "adancime": 250
    },
    "campuri": [
      "polite"
    ],
    "optiuni": [
      "spateVazut",
      "soclu"
    ],
    "implicite": {
      "polite": 3,
      "usi": 0,
      "sertare": 0,
      "deschidere": "fara",
      "soclu": "picioare"
    },
    "deschidereFixa": "fara",
    "oreBaza": 0.9
  },
  "panou_capat": {
    "nume": "Panou de capăt / decorativ",
    "camera": "*",
    "emoji": "🪵",
    "forma": "front",
    "descriere": "Panou din materialul fronturilor pe o latură văzută, spate de insulă sau perete (fără corp)",
    "dims": {
      "latime": 580,
      "inaltime": 2200,
      "adancime": 18
    },
    "campuri": [],
    "optiuni": [],
    "implicite": {
      "polite": 0,
      "usi": 1,
      "sertare": 0,
      "deschidere": "fara"
    },
    "deschidereFixa": "fara",
    "muchiiPanou": {
      "l1": "2",
      "l2": "",
      "w1": "2",
      "w2": "2"
    },
    "oreBaza": 0.4
  },
  "panou_umplere": {
    "nume": "Panou de umplere (pasarelă)",
    "camera": "*",
    "emoji": "▮",
    "forma": "front",
    "descriere": "Fâșie din materialul fronturilor care închide spațiul până la perete",
    "dims": {
      "latime": 60,
      "inaltime": 2200,
      "adancime": 18
    },
    "campuri": [],
    "optiuni": [],
    "implicite": {
      "polite": 0,
      "usi": 1,
      "sertare": 0,
      "deschidere": "fara"
    },
    "deschidereFixa": "fara",
    "muchiiPanou": {
      "l1": "2",
      "l2": "",
      "w1": "",
      "w2": ""
    },
    "oreBaza": 0.3
  },
  "custom": {
    "nume": "Corp personalizat",
    "camera": null,
    "emoji": "🛠️",
    "forma": "standard",
    "descriere": "Configurați totul de la zero",
    "dims": {
      "latime": 600,
      "inaltime": 820,
      "adancime": 560
    },
    "campuri": [
      "polite",
      "usi",
      "sertare",
      "bara",
      "inaltimeUsi"
    ],
    "optiuni": [
      "deschidere",
      "tipSertar",
      "soclu",
      "subBlat",
      "contrablat",
      "decupaje",
      "led",
      "sticla",
      "spateVazut",
      "usiStivuite",
      "nisa"
    ],
    "implicite": {
      "polite": 1,
      "usi": 2,
      "sertare": 0,
      "soclu": "picioare"
    },
    "oreBaza": 1.2
  },
  "corp_baza": {
    "nume": "Corp bază",
    "camera": null,
    "emoji": "🗄️",
    "forma": "standard",
    "ascuns": true,
    "dims": {
      "latime": 600,
      "inaltime": 820,
      "adancime": 560
    },
    "campuri": [
      "polite",
      "usi",
      "sertare",
      "bara"
    ],
    "optiuni": [
      "deschidere",
      "tipSertar",
      "soclu",
      "subBlat",
      "contrablat",
      "decupaje"
    ],
    "implicite": {
      "polite": 1,
      "usi": 2,
      "sertare": 0,
      "soclu": "picioare"
    },
    "oreBaza": 1.2
  },
  "corp_suspendat": {
    "nume": "Corp suspendat",
    "camera": null,
    "emoji": "🚪",
    "forma": "standard",
    "ascuns": true,
    "suspendat": true,
    "superior": true,
    "dims": {
      "latime": 600,
      "inaltime": 720,
      "adancime": 320
    },
    "campuri": [
      "polite",
      "usi"
    ],
    "optiuni": [
      "deschidere",
      "led",
      "sticla"
    ],
    "implicite": {
      "polite": 2,
      "usi": 2,
      "sertare": 0,
      "soclu": "fara"
    },
    "oreBaza": 1
  },
  "dulap": {
    "nume": "Dulap",
    "camera": null,
    "emoji": "🚪",
    "forma": "standard",
    "ascuns": true,
    "dims": {
      "latime": 1000,
      "inaltime": 2200,
      "adancime": 560
    },
    "campuri": [
      "polite",
      "usi",
      "sertare",
      "bara"
    ],
    "optiuni": [
      "deschidere",
      "tipSertar",
      "soclu",
      "led"
    ],
    "implicite": {
      "polite": 1,
      "usi": 2,
      "sertare": 0,
      "soclu": "picioare"
    },
    "oreBaza": 2
  },
  "raft": {
    "nume": "Raft / Bibliotecă",
    "camera": null,
    "emoji": "📚",
    "forma": "standard",
    "ascuns": true,
    "dims": {
      "latime": 800,
      "inaltime": 1800,
      "adancime": 300
    },
    "campuri": [
      "polite"
    ],
    "optiuni": [
      "spateVazut",
      "soclu"
    ],
    "implicite": {
      "polite": 5,
      "usi": 0,
      "sertare": 0,
      "deschidere": "fara",
      "soclu": "picioare"
    },
    "deschidereFixa": "fara",
    "oreBaza": 1
  },
  "corp_sertare": {
    "nume": "Corp cu sertare",
    "camera": null,
    "emoji": "🧰",
    "forma": "standard",
    "ascuns": true,
    "dims": {
      "latime": 800,
      "inaltime": 820,
      "adancime": 500
    },
    "campuri": [
      "sertare"
    ],
    "optiuni": [
      "tipSertar",
      "deschidere",
      "soclu"
    ],
    "implicite": {
      "polite": 0,
      "usi": 0,
      "sertare": 4,
      "soclu": "picioare"
    },
    "oreBaza": 1
  }
};

export const ROOM_TYPE_DEFS: RoomTypeDef[] = [
  {
    "tip": "bucatarie",
    "nume": "Bucătărie",
    "emoji": "🍳"
  },
  {
    "tip": "dormitor",
    "nume": "Dormitor",
    "emoji": "🛏️"
  },
  {
    "tip": "dressing",
    "nume": "Dressing",
    "emoji": "👔"
  },
  {
    "tip": "living",
    "nume": "Living",
    "emoji": "🛋️"
  },
  {
    "tip": "hol",
    "nume": "Hol",
    "emoji": "🚪"
  },
  {
    "tip": "baie",
    "nume": "Baie",
    "emoji": "🛁"
  },
  {
    "tip": "birou",
    "nume": "Birou",
    "emoji": "💻"
  }
];

export const DEFAULT_OPTIONS: Record<string, string | number | boolean> = {
  "deschidere": "balamale",
  "tipSertar": "bile",
  "soclu": "picioare",
  "subBlat": false,
  "contrablat": false,
  "decupaje": 0,
  "led": false,
  "sticla": false,
  "spateVazut": false,
  "flacon": false,
  "politaRotativa": false,
  "lateralaVazutaSt": false,
  "lateralaVazutaDr": false,
  "umplereSt": 0,
  "umplereDr": 0,
  "usiStivuite": false,
  "nisa": 0,
  "imbinare": ""
};

export const POSITION_OPTIONS: string[] = [
  "lateralaVazutaSt",
  "lateralaVazutaDr",
  "umplereSt",
  "umplereDr",
  "spateVazut",
  "imbinare"
];

export const OPENING_OPTIONS: Record<string, unknown> = {
  "balamale": "Balamale cu amortizare",
  "push": "Push-to-open (fără mânere)",
  "glisante": "Uși glisante",
  "fara": "Fără front (deschis)"
};

export const DRAWER_OPTIONS: Record<string, unknown> = {
  "bile": "Glisiere cu bile",
  "tandembox": "Tandembox cu amortizare (laterale metalice)"
};

export const SOCLE_OPTIONS: Record<string, unknown> = {
  "picioare": "Picioare reglabile",
  "plinta": "Picioare + plintă (PVC la bucătărie, din front în rest)",
  "fara": "Fără (suspendat / pe blat)"
};

export const JOINERY_OPTIONS: Record<string, unknown> = {
  "demontabil": "Demontabil (excentric + bolț)",
  "confirmat": "Confirmat (euroșurub)"
};
