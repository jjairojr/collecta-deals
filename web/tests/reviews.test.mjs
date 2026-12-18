import assert from "node:assert/strict";
import { test } from "node:test";
import { averageText, byStars, isLow, starCounts, starText } from "../src/reviews.ts";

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
