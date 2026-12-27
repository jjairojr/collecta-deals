import "./hooks.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// G1351 (gaps.md; Explorer 27/12): o llms.txt (e o llms-full.txt, que parte dele) diz que a loja
// fecha em 31/12 e 01/01, como o rodapé e o JSON-LD da /loja. A linha fica logo depois do Horário,
// no lugar do aviso do Natal, de 26/12 até 01/01 pela data de Brasília. Antes e depois, nada.

const { llmsLines } = await import("../lib/llms.ts");
const { NEW_YEAR_CLOSED_NOTE, NEW_YEAR_CLOSED_NOTE_LAST } = await import("../lib/christmas.ts");

const catalog = { sealed: [], accessories: [], singles: [], games: [], freeShippingMinBRL: 0, soldOut: { sealed: [], singles: [], accessories: [] }, redirects: new Map() };
const loja = (today) => {
  const lines = llmsLines(catalog, today);
  return lines.slice(lines.indexOf("## A loja") + 1, lines.indexOf("", lines.indexOf("## A loja")));
};
const anoNovo = (today) => loja(today).filter((l) => l.startsWith("- Ano-Novo:"));

test("G1351.1 antes de 26/12: sem o aviso do Ano-Novo", () => {
  for (const d of ["2026-12-01", "2026-12-24", "2026-12-25"]) {
    assert.deepEqual(anoNovo(d), [], d);
    assert.ok(!llmsLines(catalog, d).some((l) => l.includes("31/12") || l.includes("01/01")), d);
  }
});

test("G1351.2 de 26/12 até 31/12: os dois dias, uma vez, logo depois do Horário", () => {
  for (const d of ["2026-12-26", "2026-12-27", "2026-12-30", "2026-12-31"]) {
    const l = loja(d);
    assert.deepEqual(anoNovo(d), [`- ${NEW_YEAR_CLOSED_NOTE}`], d);
    assert.equal(NEW_YEAR_CLOSED_NOTE, "Ano-Novo: loja fechada em 31/12 e 01/01.");
    assert.ok(l[l.findIndex((x) => x.startsWith("- Horário:")) + 1] === `- ${NEW_YEAR_CLOSED_NOTE}`, d);
    assert.ok(!l.some((x) => x.startsWith("- Natal:")), `${d}: nunca os dois avisos`);
  }
});

test("G1351.3 em 01/01: só ele", () => {
  assert.deepEqual(anoNovo("2027-01-01"), [`- ${NEW_YEAR_CLOSED_NOTE_LAST}`]);
  assert.equal(NEW_YEAR_CLOSED_NOTE_LAST, "Ano-Novo: loja fechada em 01/01.");
});

test("G1351.4 depois de 01/01: some", () => {
  for (const d of ["2027-01-02", "2027-01-15", "2027-12-26"]) {
    assert.deepEqual(anoNovo(d), [], d);
  }
});

test("G1351.5 o texto vem da conta do dia em lib/christmas.ts, com a data passada ao llmsLines", () => {
  const src = readFileSync(new URL("../lib/llms.ts", import.meta.url), "utf8");
  assert.match(src, /const newYear = newYearClosedNote\(today\);/);
  assert.match(src, /\.\.\.\(newYear \? \[`- \$\{newYear\}`\] : \[\]\),/);
  assert.ok(!src.includes("fechada em"), "sem texto próprio no llms.ts");
});
