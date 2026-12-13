import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G498 (lote 155): quem vem do anúncio no Instagram só descobria no passo 3 que o
// cartão não funciona ali, e no Safari recomeçava pelo carrinho.

const { earlyCardText, stepCardText, linkLoadedNote, LINK_EXPIRED, EARLY_CARD_TITLE, encodeCart, decodeCart, cartLink } =
  await import("../lib/inapp.ts");

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const view = read("components/checkout/CheckoutView.tsx");
const early = read("components/checkout/InAppEarlyNotice.tsx");

test("aviso do passo 1: texto do Designer, com o nome do app", () => {
  assert.equal(EARLY_CARD_TITLE, "VAI PAGAR NO CARTÃO?");
  assert.equal(
    earlyCardText("instagram"),
    "No Instagram, o cartão não funciona. Abra a loja no navegador antes de preencher: o carrinho vai junto. No Pix, dá para pagar aqui mesmo.",
  );
  assert.match(earlyCardText("facebook"), /^No Facebook, o cartão não funciona\./);
  assert.match(early, /ABRIR NO NAVEGADOR/);
  assert.match(early, /min-h-11/);
});

test("aviso do passo 3 diz que os dados vão junto (lote 159)", () => {
  assert.equal(
    stepCardText("instagram"),
    "Aqui dentro do Instagram, o cartão não funciona. Abra a loja no navegador do celular: o carrinho, a entrega e os seus dados vão junto, e lá você só digita o cartão. Ou pague no Pix aqui mesmo, com aprovação na hora.",
  );
  assert.match(read("components/checkout/InAppCardNotice.tsx"), /stepCardText\(app\)/);
});

test("o aviso cedo só existe dentro do app e só no passo 1", () => {
  const at = view.indexOf("<InAppEarlyNotice");
  assert.ok(at > 0);
  const before = view.slice(Math.max(0, at - 400), at);
  assert.match(before, /step === STEP_DELIVERY && \(\s*<StepCard step=\{STEP_DELIVERY\}/);
  assert.match(view.slice(at - 20, at), /\{inApp && $/);
  // Acima do CEP: vem antes do campo "Seu CEP" do mesmo passo.
  assert.ok(at < view.indexOf('"Seu CEP"'));
  // O aviso do passo 3 continua.
  assert.match(view, /\{inAppNotice\}/);
});

test("no passo 1 dentro do app, a barra de endereço leva o carrinho (⋯ › Abrir no navegador)", () => {
  assert.match(view, /const carryCart = cardOutside \|\| step === STEP_DELIVERY;/);
  assert.match(view, /carryCart \? checkoutCartPath\(cartRefs, inApp\)/);
});

test("/carrinho/levar abre o checkout, e o checkout lê o carrinho do link", () => {
  const route = read("app/carrinho/levar/route.ts");
  assert.match(route, /"\/checkout\?origem=link"\);/);
  assert.doesNotMatch(route, /\/carrinho\?origem=link/);
  const page = read("app/checkout/page.tsx");
  assert.match(page, /const fromLink = sp\.origem === "link";/);
  assert.match(page, /fromLink=\{fromLink\}/);
  assert.match(view, /fetch\("\/api\/carrinho\/app\/linhas"/);
  assert.match(view, /replaceState\(window\.history\.state, "", "\/checkout"\)/);
});

test("nota do passo 1 quando o carrinho chega pelo link", () => {
  assert.equal(linkLoadedNote(1, 0), "Carrinho carregado: 1 item. Falta a entrega e os seus dados.");
  assert.equal(linkLoadedNote(3, 0), "Carrinho carregado: 3 itens. Falta a entrega e os seus dados.");
  assert.equal(
    linkLoadedNote(2, 1),
    "Carrinho carregado: 2 itens. 1 item esgotou e ficou de fora. Falta a entrega e os seus dados.",
  );
  assert.equal(linkLoadedNote(0, 2), "Nenhum item do link está disponível. 2 itens esgotaram e ficaram de fora.");
  assert.match(LINK_EXPIRED, /^O carrinho não veio pelo link\./);
});

test("nenhum dado pessoal no link: só SKU e quantidade", () => {
  const line = { sku: "sealed|pokemon|booster coleção de 30 anos japonês|||", qty: 3, name: "Fulana", email: "x@y.z", cpf: "000" };
  const link = cartLink("https://www.collectatcg.com.br", [line]);
  const raw = JSON.parse(Buffer.from(link.split("l=")[1], "base64url").toString("utf8"));
  assert.deepEqual(raw, [[line.sku, 3]]);
  assert.deepEqual(decodeCart(encodeCart([line])), [{ sku: line.sku, qty: 3 }]);
});
