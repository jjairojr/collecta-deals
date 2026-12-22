import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G498 (lote 155): quem vem do anúncio no Instagram só descobria no passo 3 que o
// cartão não funciona ali, e no Safari recomeçava pelo carrinho.

const {
  stepCardText,
  linkLoadedNote,
  LINK_EXPIRED,
  EARLY_PIX,
  EARLY_CARD_ASK,
  EARLY_CARD_LINK,
  inAppBrowser,
  encodeCart,
  decodeCart,
  cartLink,
} = await import("../lib/inapp.ts");

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const view = read("components/checkout/CheckoutView.tsx");
const early = read("components/checkout/InAppEarlyNotice.tsx");

// G546 (lote 170): no Instagram, 18 de 26 pedidos no Pix foram pagos e 3 de 24 no
// cartão: o Pix vem primeiro. G655 (lote 202): o aviso tinha 4 linhas, e a 360x652 a barra
// do total cobria o preço da primeira entrega. Agora é 1 linha, com o mesmo link.
test("aviso cedo no app: Pix e cartão em 1 linha, o Pix primeiro", () => {
  // Texto do Designer (lote-202.md, 15/12).
  assert.equal(`${EARLY_PIX} ${EARLY_CARD_ASK} ${EARLY_CARD_LINK}.`, "Pix aqui. Cartão? Abra no navegador.");
  const line = early.indexOf('data-testid="inapp-early-line"');
  const tried = early.indexOf("{tried && (");
  assert.ok(line > 0 && tried > line);
  const html = early.slice(line, tried);
  // Um parágrafo só, em 13 px, com o Pix antes do cartão.
  assert.equal(early.slice(0, tried).split("<p").length - 1, 1);
  assert.match(html, /text-\[13px\]/);
  assert.ok(html.indexOf("{EARLY_PIX}") > 0 && html.indexOf("{EARLY_PIX}") < html.indexOf("{EARLY_CARD_ASK}"));
  // Sem o aviso azul de antes: sem caixa, sem título em letra de pixel, sem botão em caixa alta.
  assert.doesNotMatch(early, /VAI PAGAR NO CART|ABRIR NO NAVEGADOR|font-pixel|bg-royal/);
  // O link continua abrindo fora, com área de toque de 44 px sem abrir espaço na linha.
  assert.match(html, /onClick=\{onOpenBrowser\}/);
  assert.match(html, /-my-\[13px\] inline-block py-\[13px\]/);
  // Quem tocou e continuou aqui ainda lê que o carrinho vai junto.
  assert.match(early.slice(tried), /Abrir no navegador externo[\s\S]*O carrinho vai junto\./);
});

test("o Pix vem marcado; só o toque e o rascunho do cartão marcam o cartão", () => {
  assert.match(view, /useState<PaymentMethod>\("pix"\)/);
  const pixCard = view.indexOf('title="Pix"');
  assert.ok(pixCard > 0 && pixCard < view.indexOf('title="Cartão de crédito"'));
});

test("fora do Instagram e do Facebook, o aviso cedo não aparece", () => {
  const iphoneSafari =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
  const androidChrome =
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36";
  assert.equal(inAppBrowser(iphoneSafari), null);
  assert.equal(inAppBrowser(androidChrome), null);
  assert.equal(inAppBrowser(`${iphoneSafari} Instagram 330.0.0.0`), "instagram");
});

test("aviso do passo 3 diz que os dados vão junto (lote 159; texto curto do lote 289, G886)", () => {
  assert.equal(
    stepCardText("instagram"),
    "Aqui no Instagram o cartão não passa. Abra no navegador: carrinho, entrega e dados vão junto. Ou pague no Pix aqui.",
  );
  assert.equal(
    stepCardText("facebook"),
    "Aqui no Facebook o cartão não passa. Abra no navegador: carrinho, entrega e dados vão junto. Ou pague no Pix aqui.",
  );
  assert.match(read("components/checkout/InAppCardNotice.tsx"), /stepCardText\(app\)/);
});

test("o aviso cedo só existe dentro do app e só no passo 3 (G874 b)", () => {
  const at = view.indexOf("<InAppEarlyNotice");
  assert.ok(at > 0);
  assert.equal(view.split("<InAppEarlyNotice").length - 1, 1);
  const before = view.slice(Math.max(0, at - 600), at);
  assert.match(before, /step === STEP_PAYMENT && \(\s*<StepCard step=\{STEP_PAYMENT\} title="Pagamento"/);
  assert.match(view.slice(at - 40, at), /\{inApp && !cardOutside && $/);
  // Acima das formas de pagamento, e o aviso do cartão continua logo abaixo delas.
  const pay = view.indexOf('aria-label="Forma de pagamento"');
  assert.ok(at < pay);
  assert.ok(view.indexOf("{inAppNotice}", pay) > pay);
});

test("no app, a barra de endereço leva o carrinho no passo 1 e no 3 (⋯ › Abrir no navegador)", () => {
  assert.match(view, /const carryCart = cardOutside \|\| step === STEP_DELIVERY \|\| step === STEP_PAYMENT;/);
  assert.match(view, /carryCart \? checkoutCartPath\(cartRefs, inApp, exitAttributionFromCookie\(document\.cookie\)\)/);
});

test("/carrinho/levar abre o checkout, e o checkout lê o carrinho do link", () => {
  const route = read("app/carrinho/levar/route.ts");
  assert.match(route, /`\/checkout\?origem=link\$\{ad\}`\);/);
  assert.doesNotMatch(route, /\/carrinho\?origem=link/);
  const page = read("app/checkout/page.tsx");
  assert.match(page, /const fromLink = sp\.origem === "link";/);
  assert.match(page, /fromLink=\{fromLink\}/);
  assert.match(view, /fetch\("\/api\/carrinho\/app\/linhas"/);
  assert.match(view, /replaceState\(window\.history\.state, "", ad \? `\/checkout\?\$\{ad\.slice\(1\)\}` : "\/checkout"\)/);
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
