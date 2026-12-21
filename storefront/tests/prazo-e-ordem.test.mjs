import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const { addBusinessDays, mayMissChristmas } = await import("../lib/christmas.ts");
const { byLowestPrice } = await import("../lib/sealed-sort.ts");
const { shippingDetails } = await import("../lib/seo.ts");

const HOJE = "2026-12-11"; // sexta-feira

test("dias úteis: pula sábado, domingo, 25/12 e 01/01", () => {
  assert.equal(addBusinessDays(HOJE, 0), HOJE);
  assert.equal(addBusinessDays(HOJE, 1), "2026-12-14");
  assert.equal(addBusinessDays("2026-12-12", 1), "2026-12-14");
  assert.equal(addBusinessDays(HOJE, 6), "2026-12-21");
  // Lote 192: 01/01 não é dia útil.
  assert.equal(addBusinessDays("2026-12-30", 3), "2027-01-05");
});

// Lote 272 (CEO): nenhum envio chega até 24/12, nem em Goiânia. Até 24/12, toda transportadora avisa.
test("aviso de Natal: até 24/12 toda transportadora avisa, qualquer que seja o prazo", () => {
  for (const dia of [HOJE, "2026-12-16", "2026-12-20", "2026-12-22", "2026-12-23", "2026-12-24"]) {
    for (const dias of [1, 2, 3, 5, 8, 9, 20]) {
      assert.equal(mayMissChristmas(dias, [], dia), true, `${dia}, ${dias} dias`);
    }
  }
});

test("aviso de Natal: some sozinho a partir de 25/12", () => {
  for (const dia of ["2026-12-25", "2026-12-28", "2027-01-04", "2027-12-10"]) {
    assert.equal(mayMissChristmas(20, [{ shipsFrom: "2026-12-15" }], dia), false, dia);
  }
});

test("aviso de Natal: a cotação sem prazo também avisa até 24/12 (a retirada não chama a conta)", () => {
  assert.equal(mayMissChristmas(0, [], HOJE), true);
  assert.equal(mayMissChristmas(0, [], "2026-12-25"), false);
});

test("aviso de Natal: com pré-venda também avisa até 24/12", () => {
  assert.equal(mayMissChristmas(5, [{}, { shipsFrom: "2026-12-17" }], HOJE), true);
  assert.equal(mayMissChristmas(1, [{ shipsFrom: "2026-12-01" }], HOJE), true);
  assert.equal(mayMissChristmas(1, [{ shipsFrom: "2026-12-01" }], "2026-12-26"), false);
});

test("menor preço: do mais barato ao mais caro, sem mexer na lista da página", () => {
  const lista = [{ n: "a", price: 250000 }, { n: "b", price: 3590 }, { n: "c", price: 3590 }, { n: "d", price: 1490 }];
  assert.deepEqual(byLowestPrice(lista).map((p) => p.n), ["d", "b", "c", "a"]);
  assert.equal(lista[0].n, "a");
});

test("dados do Google: prazo de postagem, sem número fixo de transporte", () => {
  const entrega = shippingDetails(70000, 600);
  assert.equal(entrega.deliveryTime.handlingTime.maxValue, 2);
  assert.equal("transitTime" in entrega.deliveryTime, false);
});

test("nenhum texto promete dias fixos de transporte nem marca de uso na foto", () => {
  const arquivos = ["app", "lib", "components"].flatMap((d) =>
    readdirSync(new URL(`../${d}`, import.meta.url), { recursive: true })
      .filter((f) => /\.tsx?$/.test(f))
      .map((f) => `${d}/${f}`),
  );
  assert.ok(arquivos.length > 100);
  for (const f of arquivos) {
    const texto = readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
    assert.doesNotMatch(texto, /transitDays|\d+ (a|e|ou) \d+ dias? út/i, f);
    // A foto da carta costuma ser a de catálogo: não dá para prometer que a marca aparece nela.
    assert.doesNotMatch(texto, /marca relevante|aparece na foto/i, f);
  }
});
