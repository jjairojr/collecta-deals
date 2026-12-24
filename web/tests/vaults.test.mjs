import assert from "node:assert/strict";
import { test } from "node:test";
import {
  badgeText,
  byPlace,
  byText,
  cleanPlace,
  deadlineText,
  noPlace,
  onlyOverdue,
  places,
  toneOf,
  warningText,
} from "../src/vaults.ts";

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

test("busca pela carta e pelo número do pedido", () => {
  const withOrders = [
    { name: "Ana Souza", place: "Gaveta A", daysKept: 10, orders: [{ number: 1042, lines: [{ name: "Charizard ex" }] }] },
    { name: "Bruno Lima", place: "", daysKept: 3, orders: [{ number: 2077, lines: [{ name: "Booster Box Surging Sparks" }] }] },
  ];
  assert.deepEqual(byText(withOrders, "charizard").map((v) => v.name), ["Ana Souza"]);
  assert.deepEqual(byText(withOrders, "#2077").map((v) => v.name), ["Bruno Lima"]);
  assert.deepEqual(byText(withOrders, "1042").map((v) => v.name), ["Ana Souza"]);
  assert.deepEqual(byText(withOrders, "gaveta").map((v) => v.name), ["Ana Souza"]);
  assert.equal(byText(withOrders, "pikachu").length, 0);
});

test("chip Vencidos e selo com o que falta", () => {
  assert.deepEqual(byPlace(list, onlyOverdue).map((v) => v.name), ["Caio Melo"]);
  assert.equal(toneOf(list[1], [45, 55]), "warn");
  assert.equal(toneOf(list[3], [45, 55]), "late");
  assert.equal(toneOf(list[2], [45, 55]), "overdue");
  assert.equal(toneOf(list[3]), "warn");
  assert.equal(badgeText(list[1], 60), "Faltam 14 dias");
  assert.equal(badgeText(list[3], 60), "Faltam 4 dias");
  assert.equal(badgeText({ daysKept: 59 }, 60), "Falta 1 dia");
  assert.equal(badgeText({ daysKept: 60 }, 60), "Vence hoje");
  assert.equal(badgeText(list[2], 60), "Vencido");
});
