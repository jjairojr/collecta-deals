import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const loja = await import("../lib/store.ts");
const { buildOrder, openPickupWhatsApp } = await import("../lib/whatsapp.ts");
const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("COMO CHEGAR abre o perfil da loja, com o mesmo código do pedido de avaliação", () => {
  const url = new URL(loja.STORE_MAPS_URL);
  const codigo = le("../internal/postsale/review.go").match(/placeid=([\w-]+)/)[1];
  assert.equal(url.searchParams.get("query"), "Collecta TCG");
  assert.equal(url.searchParams.get("query_place_id"), codigo);
  // O mapa desenhado em /loja continua pelo endereço.
  assert.match(decodeURIComponent(loja.STORE_MAPS_EMBED_URL), /q=Rua 10, 163, Setor Oeste, Goiânia - GO, 74120-020&output=embed$/);
});

test("endereço e horário saem de um lugar só", () => {
  assert.equal(loja.STORE_ADDRESS_SHORT, "Rua 10, 163, Loja 03, Galeria Badra, Setor Oeste, Goiânia - GO");
  assert.equal(loja.STORE_ADDRESS_LINE, `${loja.STORE_ADDRESS_SHORT}, CEP 74120-020`);
  assert.equal(loja.STORE_HOURS_TEXT, "seg a sex, 13h às 20h; sáb, 13h às 22h; dom, 10h às 22h");
  for (const f of ["components/checkout/OrderStatusView.tsx", "components/checkout/CheckoutView.tsx"]) {
    assert.doesNotMatch(le(f), /Rua 10|Badra|13h|74120/, f);
  }
});

test("avisar que vai buscar: abre o WhatsApp da loja com o número, sem registrar o número", () => {
  const abertas = [];
  const registros = [];
  globalThis.window = {
    open: (...args) => void abertas.push(args),
    dataLayer: registros,
    gtag: (...args) => registros.push(args),
    fbq: (...args) => registros.push(args),
  };
  openPickupWhatsApp(123);
  delete globalThis.window;
  assert.equal(abertas.length, 1);
  const [url, alvo, opcoes] = abertas[0];
  assert.equal(new URL(url).pathname, "/5562993399980");
  assert.equal(new URL(url).searchParams.get("text"), "Oi! Paguei o pedido #123 e quero retirar na loja.");
  assert.deepEqual([alvo, opcoes], ["_blank", "noopener,noreferrer"]);
  assert.deepEqual(registros, []);
  const pagina = le("components/checkout/OrderStatusView.tsx");
  assert.match(pagina, /<button[^]{0,120}trackWhatsAppContact\("pedido_retirada"\);\s*openPickupWhatsApp\(order\.number\);/);
  assert.doesNotMatch(pagina, /href=\{[^}]*(number|whatsappURL)/);
});

test("onde retirar: só em retirada paga e ainda não feita; com pré-venda, sem o aviso", () => {
  const pagina = le("components/checkout/OrderStatusView.tsx");
  assert.equal(pagina.split("<PickupBox").length - 1, 1);
  assert.match(pagina, /\{!situation\.sent && isPickup\(order\.shipping\.serviceID\) && <PickupBox/);
  assert.match(pagina, /const ready = orderNote\(order\.lines, false\) === null;/);
  assert.match(pagina, /\{ready && \(\s*<div>\s*<button/);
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

test("carrinho: sem cotação, a retirada fica na linha do frete, com a frase da página do produto", () => {
  const frase = /Frete e prazos\s+<\/Link>\s+\. Em Goiânia, retire na loja sem frete: <StoreHoursInline \/>\./;
  assert.match(le("components/cart/CartView.tsx"), frase);
  assert.match(le("components/product/FreeShippingNote.tsx"), frase);
  // A frase não depende de CEP porque o servidor oferece a retirada em toda cotação.
  assert.match(le("../internal/api/orders.go"), /append\(services, shipping\.Pickup\(\), shipping\.Join\(\)\)/);
});

test("nada de prazo, documento ou outra pessoa na retirada sem a resposta da loja", () => {
  for (const f of ["components/checkout/OrderStatusView.tsx", "components/checkout/CheckoutView.tsx", "components/cart/CartView.tsx", "components/product/FreeShippingNote.tsx"]) {
    assert.doesNotMatch(le(f), /mesmo dia|24\/12|documento com foto|outra pessoa pode/i, f);
  }
});
