import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1102: em 25/12 a loja não abre. A /torneios (FAQ e descrição) e o llms.txt (que também é a
// base do llms-full.txt) não dizem "todos os dias" nesse dia, e o FAQ e a descrição levam o aviso
// do Natal. Em 24/12 tudo fica como antes. De 26/12 vale a regra do Ano-Novo (G1095).

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const { playTablesAnswer, torneiosDescription } = await import("../lib/torneios.ts");
const { llmsLines } = await import("../lib/llms.ts");
const { CHRISTMAS_CLOSED_NOTE, CHRISTMAS_CLOSED_NOTE_LATE, NEW_YEAR_CLOSED_NOTE, openEveryDay, christmasDay } = await import(
  "../lib/christmas.ts"
);
const { STORE_HOURS_TEXT } = await import("../lib/store.ts");

const catalog = { sealed: [], accessories: [], singles: [], games: [], freeShippingMinBRL: 0, soldOut: { sealed: [], singles: [], accessories: [] }, redirects: new Map() };
const BASE = "A Collecta recebe torneios de card games toda semana em Goiânia: torneios com premiação, torneios gratuitos e encontros 4fun para jogar por diversão. Galeria Badra, Setor Oeste, com mesas para jogar";
const torneiosLine = (today) => llmsLines(catalog, today).find((l) => l.startsWith("- Torneios:"));

test("G1102.1 em 25/12: FAQ sem \"todos os dias\" e com o aviso do Natal", () => {
  assert.equal(playTablesAnswer("2026-12-25"), `Sim. A loja tem mesas para jogar: ${STORE_HOURS_TEXT}. ${CHRISTMAS_CLOSED_NOTE_LATE}`);
  assert.equal(CHRISTMAS_CLOSED_NOTE_LATE, "Natal: loja fechada em 25/12. Retirada a partir de 26/12.");
});

test("G1102.2 em 25/12: descrição sem \"todos os dias\" e com o aviso do Natal", () => {
  assert.equal(torneiosDescription("2026-12-25"), `${BASE}. ${CHRISTMAS_CLOSED_NOTE_LATE}`);
});

test("G1102.3 em 25/12: llms.txt sem \"todos os dias\", com o aviso do Natal", () => {
  const lines = llmsLines(catalog, "2026-12-25");
  assert.equal(torneiosLine("2026-12-25"), "- Torneios: toda semana na loja, com torneios com premiação, torneios gratuitos e encontros 4fun; mesas para jogar");
  assert.ok(!lines.some((l) => l.includes("todos os dias")), "nenhuma linha com todos os dias");
  assert.ok(lines.includes(`- ${CHRISTMAS_CLOSED_NOTE_LATE}`) || lines.includes(`- ${CHRISTMAS_CLOSED_NOTE}`), "o aviso do Natal segue");
});

// G1102.4 e G1102.5 passam também na main: provam que 24/12 e 26/12 não mudam.
test("G1102.4 em 24/12 fica igual a antes", () => {
  assert.equal(openEveryDay("2026-12-24"), true);
  assert.equal(playTablesAnswer("2026-12-24"), `Sim. A loja tem mesas para jogar e abre todos os dias: ${STORE_HOURS_TEXT}.`);
  assert.equal(torneiosDescription("2026-12-24"), `${BASE} todos os dias.`);
  assert.equal(torneiosLine("2026-12-24"), "- Torneios: toda semana na loja, com torneios com premiação, torneios gratuitos e encontros 4fun; mesas para jogar todos os dias");
  // Dias antes também ficam como antes (o aviso do Natal da loja já vale desde antes, mas não aqui).
  assert.equal(torneiosDescription("2026-12-20"), `${BASE} todos os dias.`);
  assert.equal(playTablesAnswer("2026-12-20"), `Sim. A loja tem mesas para jogar e abre todos os dias: ${STORE_HOURS_TEXT}.`);
});

test("G1102.5 em 26/12 segue a regra do Ano-Novo, sem o aviso do Natal", () => {
  assert.equal(openEveryDay("2026-12-26"), false);
  assert.equal(playTablesAnswer("2026-12-26"), `Sim. A loja tem mesas para jogar: ${STORE_HOURS_TEXT}. ${NEW_YEAR_CLOSED_NOTE}`);
  assert.equal(torneiosDescription("2026-12-26"), `${BASE}.`);
  assert.ok(!llmsLines(catalog, "2026-12-26").some((l) => l.includes("todos os dias")));
});

test("G1102.6 openEveryDay: só o 25/12 sai antes do Ano-Novo; 02/01 volta", () => {
  assert.equal(openEveryDay("2026-12-25"), false);
  assert.equal(christmasDay("2026-12-25"), true);
  assert.equal(openEveryDay("2027-01-02"), true);
  assert.equal(openEveryDay("2027-12-25"), true, "só o Natal deste ano");
});

test("G1102.7 a /torneios usa os textos pela data de hoje; o horário não muda", () => {
  const page = read("app/torneios/page.tsx");
  assert.match(page, /a: playTablesAnswer\(\),/);
  assert.match(page, /description: torneiosDescription\(\),/);
  assert.match(page, /<OpenEveryDay initial=\{openEveryDay\(\)\}> todos os dias<\/OpenEveryDay> \(\{STORE_HOURS_TEXT\}\)\./);
  for (const d of ["2026-12-24", "2026-12-25", "2026-12-26"]) {
    assert.ok(playTablesAnswer(d).includes(`: ${STORE_HOURS_TEXT}.`), d);
  }
});
