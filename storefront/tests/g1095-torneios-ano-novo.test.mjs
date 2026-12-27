import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1095: /torneios (FAQ, texto e descrição) e o llms.txt não dizem "todos os dias" de 26/12 até
// 01/01, quando a loja fecha em 31/12 e 01/01. O FAQ leva o aviso do Ano-Novo da #540 (G1064).
// O llms.txt segue sem o aviso de 01/01, como manda o G1064; só a frase sai.

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const { playTablesAnswer, torneiosDescription } = await import("../lib/torneios.ts");
const { llmsLines } = await import("../lib/llms.ts");
const { NEW_YEAR_CLOSED_NOTE, NEW_YEAR_CLOSED_NOTE_LAST } = await import("../lib/christmas.ts");
const { STORE_HOURS_TEXT } = await import("../lib/store.ts");

const catalog = { sealed: [], accessories: [], singles: [], games: [], freeShippingMinBRL: 0, soldOut: { sealed: [], singles: [], accessories: [] }, redirects: new Map() };
const torneiosLine = (today) => llmsLines(catalog, today).find((l) => l.startsWith("- Torneios:"));

// [data, abre todos os dias, aviso do Ano-Novo]
// O 25/12 (Natal, G1102) está no g1102-torneios-natal.
const DIAS = [
  ["2026-12-26", false, NEW_YEAR_CLOSED_NOTE],
  ["2026-12-31", false, NEW_YEAR_CLOSED_NOTE],
  ["2027-01-01", false, NEW_YEAR_CLOSED_NOTE_LAST],
  ["2027-01-02", true, null],
];

for (const [dia, todos, aviso] of DIAS) {
  test(`G1095.1 FAQ de /torneios em ${dia}`, () => {
    const esperado = todos
      ? `Sim. A loja tem mesas para jogar e abre todos os dias: ${STORE_HOURS_TEXT}.`
      : `Sim. A loja tem mesas para jogar: ${STORE_HOURS_TEXT}. ${aviso}`;
    assert.equal(playTablesAnswer(dia), esperado);
  });

  test(`G1095.2 descrição de /torneios e llms.txt em ${dia}`, () => {
    assert.equal(torneiosDescription(dia).endsWith(todos ? "com mesas todos os dias." : "com mesas."), true, torneiosDescription(dia));
    assert.equal(
      torneiosLine(dia),
      `- Torneios: toda semana na loja, com torneios com premiação, torneios gratuitos e encontros 4fun; mesas para jogar${todos ? " todos os dias" : ""}`,
    );
    // G1351: o llms.txt leva o aviso do Ano-Novo do dia (antes, pela G1064, não levava).
    assert.deepEqual(llmsLines(catalog, dia).filter((l) => l.includes("01/01")), aviso ? [`- ${aviso}`] : [], "llms.txt com o aviso do dia");
  });
}

test("G1095.3 a descrição fora da semana do Ano-Novo é a de antes", () => {
  // G1223 V18-4: o texto do Designer, até 155 com "todos os dias".
  const texto = torneiosDescription("2027-01-02");
  assert.equal(
    texto,
    "Torneios de card games toda semana na Collecta, em Goiânia: com premiação, gratuitos e encontros 4fun. Galeria Badra, Setor Oeste, com mesas todos os dias.",
  );
  assert.ok(texto.length <= 155, `${texto.length}`);
});

test("G1095.4 a página usa os textos pela data de hoje, e o texto da loja pelo OpenEveryDay", () => {
  const page = read("app/torneios/page.tsx");
  assert.match(page, /a: playTablesAnswer\(\),/);
  assert.match(page, /export function generateMetadata\(\): Metadata \{[\s\S]*?description: torneiosDescription\(\),/);
  assert.doesNotMatch(page, /export const metadata/);
  assert.match(page, /com mesas para jogar\s*<OpenEveryDay initial=\{openEveryDay\(\)\}> todos os dias<\/OpenEveryDay> \(\{STORE_HOURS_TEXT\}\)\./);
  const resto = page.replace(/<OpenEveryDay[^>]*>[^<]*<\/OpenEveryDay>/g, "");
  assert.doesNotMatch(resto, /todos os dias/);
  // O OpenEveryDay já tem teste próprio (G1064.12): some de 26/12 a 01/01, também no navegador.
});

test("G1095.5 o llms.txt usa a data que recebe", () => {
  assert.match(read("lib/llms.ts"), /mesas para jogar\$\{openEveryDay\(today\) \? " todos os dias" : ""\}/);
});
