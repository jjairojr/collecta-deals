import assert from "node:assert/strict";
import { test } from "node:test";
import { averageText, averageValue, byFilter, byStars, countText, isLow, isUnanswered, reviewTotals, starCounts, starText } from "../src/reviews.ts";

const list = [
  { stars: 5, seen: true },
  { stars: 2, seen: false },
  { stars: 3, seen: true },
  { stars: 2, seen: true },
];

test("notas 1 a 3 são as baixas", () => {
  assert.deepEqual(list.map(isLow), [false, true, true, true]);
  assert.equal(isLow({ stars: 4 }), false);
});

test("contagem por nota e filtro", () => {
  assert.deepEqual(starCounts(list), { 1: 0, 2: 2, 3: 1, 4: 0, 5: 1 });
  assert.equal(byStars(list, null).length, 4);
  assert.deepEqual(byStars(list, 2).map((r) => r.seen), [false, true]);
  assert.equal(byStars(list, 4).length, 0);
});

test("estrelas e média em texto", () => {
  assert.equal(starText(2), "★★☆☆☆");
  assert.equal(starText(9), "★★★★★");
  assert.equal(averageText(0, 0), "Nenhuma avaliação ainda");
  assert.equal(averageText(4, 1), "4,0 de 5 · 1 avaliação");
  assert.equal(averageText(3.8, 6), "3,8 de 5 · 6 avaliações");
});

const panel = [
  { stars: 5, reply: { texto: "Obrigado" } },
  { stars: 5 },
  { stars: 2 },
  { stars: 3, reply: { texto: "Vamos melhorar" } },
  { stars: 1, hidden: { motivo: "spam" } },
];

test("filtros sem resposta, nota 1 a 3 e ocultas", () => {
  assert.deepEqual(byFilter(panel, "all").length, 5);
  assert.deepEqual(byFilter(panel, "unanswered").map((r) => r.stars), [5, 2]);
  assert.deepEqual(byFilter(panel, "low").map((r) => r.stars), [2, 3, 1]);
  assert.deepEqual(byFilter(panel, "hidden").map((r) => r.stars), [1]);
  assert.deepEqual(byFilter(panel, 5).length, 2);
  assert.equal(isUnanswered({ stars: 1, hidden: { motivo: "spam" } }), false);
});

test("números dos cartões", () => {
  assert.deepEqual(reviewTotals(panel), { unanswered: 2, low: 3, lowUnanswered: 1, hidden: 1 });
  assert.deepEqual(reviewTotals([]), { unanswered: 0, low: 0, lowUnanswered: 0, hidden: 0 });
  assert.equal(averageValue(4.6, 37), "4,6 de 5");
  assert.equal(averageValue(0, 0), "—");
  assert.equal(countText(1), "1 avaliação");
});
