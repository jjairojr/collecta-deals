import { test } from "node:test";
import assert from "node:assert/strict";
import { packageLabel, packageLines } from "../src/orderPackage.ts";

// Dados inventados.
test("6 boosters: envelope 16×4×24 cm e o peso, sem valor declarado", () => {
  const line = packageLabel({ envelope: true, width: 16, height: 4, length: 24, weightKG: 0.2, quantity: 1 });
  assert.equal(line, "envelope 16×4×24 cm, 0,20 kg");
  assert.doesNotMatch(line, /R\$|declar/);
});

test("caixa repetida diz quantas e o peso de cada", () => {
  assert.equal(
    packageLabel({ envelope: false, width: 12, height: 16, length: 9, weightKG: 0.9, quantity: 2 }),
    "2× caixa 12×16×9 cm, 0,90 kg cada",
  );
  assert.equal(packageLabel({ envelope: true, width: 11, height: 16, length: 2, weightKG: 0.175, quantity: 1 }), "envelope 11×16×2 cm, 0,175 kg");
});

test("sem pacotes, sem linha", () => {
  assert.deepEqual(packageLines(undefined), []);
  assert.deepEqual(packageLines([]), []);
});
