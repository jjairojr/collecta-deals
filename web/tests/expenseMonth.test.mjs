import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
after(() => vite.close());

const { EXPENSE_SAVED_MS, expenseLanding, expenseMonthNote, expenseSavedNote } = await vite.ssrLoadModule(
  "/src/components/ExpensesPage.tsx",
);

const plain = (s) => s.replace(/ /g, " ");
const once = (date) => ({ date, recurring: false, endDate: "" });

test("data de outro mês avisa embaixo do campo", () => {
  assert.equal(expenseMonthNote(once("2026-11-28"), "2026-12"), "Fica em novembro de 2026.");
  assert.equal(expenseMonthNote(once("2027-01-05"), "2026-12"), "Fica em janeiro de 2027.");
  assert.equal(expenseMonthNote(once("2026-12-03"), "2026-12"), null);
  assert.equal(expenseMonthNote(once(""), "2026-12"), null);
  assert.equal(expenseMonthNote(once("2026-1"), "2026-12"), null);
});

test("fixa que já vale no mês não avisa; fixa que começa depois avisa", () => {
  assert.equal(expenseMonthNote({ date: "2026-03-01", recurring: true, endDate: "" }, "2026-12"), null);
  assert.equal(expenseMonthNote({ date: "2027-02-01", recurring: true, endDate: "" }, "2026-12"), "Começa em fevereiro de 2027.");
});

test("depois de adicionar, a tela vai para o mês da despesa", () => {
  assert.equal(expenseLanding(once("2026-11-28"), "2026-12"), "2026-11");
  assert.equal(expenseLanding(once("2026-12-03"), "2026-12"), "2026-12");
  assert.equal(expenseLanding({ date: "2026-03-01", recurring: true, endDate: "" }, "2026-12"), "2026-12");
});

test("linha verde diz o dia, o que, quanto e o mês na tela, por 8 s", () => {
  const sent = { ...once("2026-11-28"), description: "Fita e etiquetas (exemplo)", amountBRL: 48.9 };
  assert.equal(
    plain(expenseSavedNote(sent, "2026-11")),
    "Despesa salva em 28/11: Fita e etiquetas (exemplo), R$ 48,90. Você está vendo novembro de 2026.",
  );
  assert.equal(EXPENSE_SAVED_MS, 8000);
});
