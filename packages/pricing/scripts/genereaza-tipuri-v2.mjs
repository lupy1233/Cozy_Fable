/* Genereaza src/v2/cabinet-types.data.ts din copia veche (src/legacy/tipuri-corpuri.js).
   Datele sunt aceleasi; testul v2-data.test.ts verifica egalitatea. Ruleaza: node scripts/genereaza-tipuri-v2.mjs */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as T from "../src/legacy/tipuri-corpuri.js";

const tinta = fileURLToPath(new URL("../src/v2/cabinet-types.data.ts", import.meta.url));
const bloc = (nume, v, tip) => `export const ${nume}: ${tip} = ${JSON.stringify(v, null, 2)};\n`;
const continut = [
  "/* GENERAT de scripts/genereaza-tipuri-v2.mjs din src/legacy/tipuri-corpuri.js (dff43fe). Nu se editeaza de mana:",
  "   orele de baza (oreBaza) si dimensiunile implicite sunt datele motorului vechi; testul v2-data verifica egalitatea. */",
  "import type { CabinetTypeDef, RoomTypeDef } from './types';",
  "",
  bloc("CABINET_TYPE_DEFS", T.TIPURI_CORPURI, "Record<string, CabinetTypeDef>"),
  bloc("ROOM_TYPE_DEFS", T.CAMERE_TIPURI, "RoomTypeDef[]"),
  bloc("DEFAULT_OPTIONS", T.OPTIUNI_IMPLICITE, "Record<string, string | number | boolean>"),
  bloc("POSITION_OPTIONS", T.OPTIUNI_POZITIE, "string[]"),
  bloc("OPENING_OPTIONS", T.OPTIUNI_DESCHIDERE, "Record<string, unknown>"),
  bloc("DRAWER_OPTIONS", T.OPTIUNI_SERTAR, "Record<string, unknown>"),
  bloc("SOCLE_OPTIONS", T.OPTIUNI_SOCLU, "Record<string, unknown>"),
  bloc("JOINERY_OPTIONS", T.OPTIUNI_IMBINARE, "Record<string, unknown>")
].join("\n");
writeFileSync(tinta, continut.replace(/\n/g, "\r\n"));
console.log("scris", tinta);
