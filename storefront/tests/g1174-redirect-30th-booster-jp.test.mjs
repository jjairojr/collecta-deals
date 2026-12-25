import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

// G1174: /selado/30th-booster-jp deu 3 x 404 no ar (QA, NO AR da #622). É um endereço
// antigo, de anúncio ou post. Vai com 301 para a página do produto, e a query vai junto.
const OLD = "/selado/30th-booster-jp";
const NEW = "/selado/pokemon-30th-booster-jp";

async function rules() {
  const { default: config } = await import("../next.config.mjs");
  return config.redirects();
}

test("G1174.1: o endereço antigo tem 301 para a página do produto", async () => {
  const list = await rules();
  const hits = list.filter((r) => r.source === OLD);
  assert.equal(hits.length, 1);
  const [r] = hits;
  assert.equal(r.destination, NEW);
  // 301, e não o 308 do permanent: true. Os dois não podem vir juntos.
  assert.equal(r.statusCode, 301);
  assert.equal(r.permanent, undefined);
});

test("G1174.2: a query não é cortada nem trocada", async () => {
  const [r] = (await rules()).filter((x) => x.source === OLD);
  // O Next repassa a query sozinho. Uma condição ou um "?" no destino mudaria isso.
  assert.equal(r.has, undefined);
  assert.equal(r.missing, undefined);
  assert.ok(!r.destination.includes("?"));
  assert.ok(!r.source.includes(":") && !r.source.includes("*"));
});

test("G1174.3: a página do produto e as outras regras não mudam", async () => {
  const list = await rules();
  // Nada sai do endereço do Lote A.
  assert.ok(!list.some((r) => r.source === NEW || r.source.startsWith(`${NEW}/`)));
  assert.ok(!list.some((r) => r.source.startsWith("/selado/:")));
  assert.ok(list.some((r) => r.source === "/search" && r.destination === "/buscar"));
  assert.ok(list.some((r) => r.source === "/jogo/:jogo" && r.destination === "/singles/:jogo"));
});
