import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const loja = await import("../lib/store.ts");
const { buildOrder } = await import("../lib/whatsapp.ts");
const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("COMO CHEGAR abre o perfil da loja, com o mesmo código do pedido de avaliação", () => {
  const url = new URL(loja.STORE_MAPS_URL);
  const codigo = le("../internal/postsale/review.go").match(/placeid=([\w-]+)/)[1];
  assert.equal(url.searchParams.get("query"), "Collecta TCG");
  assert.equal(url.searchParams.get("query_place_id"), codigo);
  // O mapa desenhado em /loja continua pelo endereço.
  assert.match(decodeURIComponent(loja.STORE_MAPS_EMBED_URL), /q=Rua 10, 163, Setor Oeste, Goiânia - GO, 74120-020&output=embed$/);
});

test("mensagem pronta: retirada marcada diz retirada; o resto continua a combinar", () => {
  const item = { name: "Booster", meta: "Pokémon", qty: 1, price: 5000 };
  const fim = (...a) => buildOrder([item], 5000, ...a).split("\n").at(-1);
  assert.equal(fim(), "Frete: a combinar");
  assert.equal(fim([], false), "Frete: a combinar");
  assert.equal(fim([], true), "Entrega: retirar na loja, em Goiânia");
  assert.match(le("components/checkout/CheckoutView.tsx"), /activeCoupons, mode === "pickup"\)/);
  assert.match(le("components/cart/CartView.tsx"), /buildOrder\(lines, total\)/);
});

test("carrinho: a retirada entra na lista, mas não na medição da cotação", () => {
  const tela = le("components/cart/CartShippingEstimate.tsx");
  assert.match(tela, /Retirar na loja, em Goiânia/);
  assert.match(tela, /const found = carriersOf\(services\);/);
  assert.match(tela, /trackShippingQuote\("cart", found\.length > 0 \? "ok" : "empty", quoteSummary\(found\), itemsCents\)/);
});
