import assert from "node:assert/strict";
import { test } from "node:test";
import { byPlace, byText, cleanPlace, deadlineText, noPlace, places, toneOf, warningText } from "../src/vaults.ts";

const list = [
  { name: "Ana Souza", place: "Gaveta A", daysKept: 10 },
  { name: "Bruno Lima", place: "gaveta a", daysKept: 46, warning: 45 },
  { name: "Caio Melo", place: "", daysKept: 61, warning: 55, overdue: true },
  { name: "Duda Reis", place: "Caixa 3", daysKept: 56, warning: 55 },
];

test("locais sem repetir e filtro por local", () => {
  assert.deepEqual(places(list), ["Caixa 3", "Gaveta A"]);
  assert.equal(byPlace(list, "").length, 4);
  assert.deepEqual(
    byPlace(list, "Gaveta A").map((v) => v.name),
    ["Ana Souza", "Bruno Lima"],
  );
  assert.deepEqual(
    byPlace(list, noPlace).map((v) => v.name),
    ["Caio Melo"],
  );
});

test("busca por nome ou local, sem acento", () => {
  assert.deepEqual(
    byText(list, "caixa").map((v) => v.name),
    ["Duda Reis"],
  );
  assert.deepEqual(
    byText([{ name: "José Antônio", place: "", daysKept: 1 }], "jose anto").map((v) => v.name),
    ["José Antônio"],
  );
  assert.equal(byText(list, "  ").length, 4);
});

test("prazo, avisos de 45 e 55 e vencido", () => {
  assert.equal(toneOf(list[0]), "ok");
  assert.equal(toneOf(list[1]), "warn");
  assert.equal(toneOf(list[2]), "overdue");
  assert.equal(deadlineText(list[0], 60), "10 dias guardado · faltam 50 dias");
  assert.equal(deadlineText({ daysKept: 59 }, 60), "59 dias guardado · faltam 1 dia");
  assert.equal(deadlineText(list[2], 60), "61 dias guardado · venceu há 1 dia");
  assert.equal(warningText(list[0], 60), null);
  assert.equal(warningText(list[1], 60), "Passou de 45 dias (prazo de 60)");
  assert.equal(warningText(list[3], 60), "Passou de 55 dias (prazo de 60)");
  assert.equal(warningText(list[2], 60), "Prazo vencido: combinar com o cliente");
});

test("local como o servidor grava", () => {
  assert.equal(cleanPlace("  Gaveta   A,\tcaixa 3 "), "Gaveta A, caixa 3");
  assert.equal(cleanPlace("   "), "");
});
