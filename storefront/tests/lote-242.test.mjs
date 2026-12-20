import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 242 (G754): pedido vencido, comprar de novo em um toque.
process.env.STOREFRONT_API = "https://loja.teste";
const { buyAgainLines, buyAgainView } = await import("../lib/buy-again.ts");
const { cartLink, decodeCart, encodeCart } = await import("../lib/inapp.ts");
const { resolveCartLines } = await import("../lib/catalog.ts");
const le = (p) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\s+/g, " ");

const linha = (sku, qty = 1) => ({ sku, qty, name: `Carta ${sku}`, kind: "single", meta: "NM", unitBRL: 10 });
const pedido = (status, lines, mais = {}) => ({ number: 134, status, lines, ...mais });
const tela = (p, stock) => buyAgainView(p, buyAgainLines(p), stock);

test("só o vencido e o recusado que só volta ao carrinho compram de novo, e com SKU em toda linha", () => {
  const ab = [linha("a", 2), linha("b")];
  assert.deepEqual(buyAgainLines(pedido("expired", ab)), [{ sku: "a", qty: 2 }, { sku: "b", qty: 1 }]);
  assert.ok(buyAgainLines(pedido("failed", ab)));
  assert.equal(buyAgainLines(pedido("failed", ab, { initPoint: "https://mp.teste" })), null);
  assert.equal(buyAgainLines(pedido("expired", [linha("a"), { ...linha("b"), sku: undefined }])), null);
  assert.equal(buyAgainLines(pedido("expired", [])), null);
  for (const status of ["pending", "paid", "shipped", "delivered", "cancelled", "refunded", "oversold"]) {
    assert.equal(buyAgainLines(pedido(status, ab)), null, status);
  }
  const muitas = (n) => Array.from({ length: n }, (_, i) => linha(`s${i}`));
  assert.equal(buyAgainLines(pedido("expired", muitas(20))).length, 20);
  assert.equal(buyAgainLines(pedido("expired", muitas(21))), null, "o link corta em 20");
});

test("tudo em estoque: 1 item no singular, por linha e não por unidade", () => {
  const um = tela(pedido("expired", [linha("a", 3)]), { a: 3 });
  assert.equal(um.title, "Seu item ainda está aqui");
  assert.equal(um.missing, "");
  const dois = tela(pedido("expired", [linha("a"), linha("b")]), { a: 1, b: 1 });
  assert.equal(dois.title, "Seus itens ainda estão aqui");
  assert.equal(dois.text, "O prazo para pagar o pedido #134 acabou, mas dá para comprar de novo em um toque. Preço e estoque de agora.");
});

test("falta uma parte: avisa, leva o que há e põe o esgotado no fim", () => {
  const v = tela(pedido("expired", [linha("a"), linha("b", 3), linha("c", 2)]), { a: 0, b: 2, c: 5 });
  assert.equal(v.title, "Parte do pedido ainda está aqui");
  assert.equal(v.missing, "Carta a esgotou e ficou de fora. Só restaram 2 de Carta b.");
  assert.deepEqual(v.cart, [{ sku: "b", qty: 2 }, { sku: "c", qty: 2 }]);
  assert.deepEqual(v.lines.map((l) => [l.sku, l.take, l.note]), [
    ["b", 2, "Só restaram 2. Você pediu 3."],
    ["c", 2, undefined],
    ["a", 0, "Esgotou"],
  ]);
  const varios = tela(pedido("expired", [linha("a"), linha("b"), linha("c", 3), linha("d", 3)]), { a: 0, b: 0, c: 1, d: 1 });
  assert.equal(varios.missing, "2 itens esgotaram e ficaram de fora. 2 itens têm menos unidades do que você pediu.");
});

test("todos esgotados: sem carrinho; sem resposta do estoque: ninguém diz que esgotou", () => {
  const p = pedido("expired", [linha("a"), linha("b")]);
  const nada = tela(p, { a: 0, b: 0 });
  assert.deepEqual([nada.title, nada.soldOut, nada.missing, nada.cart], ["Seus itens esgotaram", true, "", []]);
  const mudo = tela(p, null);
  assert.equal(mudo.title, "Compre de novo em um toque");
  assert.equal(mudo.cart.length, 2);
  assert.doesNotMatch(JSON.stringify(mudo), /esgot/i);
});

test("recusado: o título de hoje e o texto que manda escolher como pagar", () => {
  const p = pedido("failed", [linha("a"), linha("b")]);
  for (const stock of [{ a: 1, b: 1 }, { a: 0, b: 1 }, { a: 0, b: 0 }, null]) {
    const v = tela(p, stock);
    assert.equal(v.title, "O pagamento não foi aprovado");
    assert.match(v.text, /^O Mercado Pago recusou o pagamento\. Nada foi cobrado\. /);
    assert.doesNotMatch(v.text, /prazo/);
  }
});

test("20 itens com o maior SKU da loja cabem no cookie e voltam iguais", () => {
  const itens = Array.from({ length: 20 }, (_, i) => ({ sku: `${i}-`.padEnd(115, "x"), qty: 3 }));
  assert.ok(encodeCart(itens).length < 3800, `${encodeCart(itens).length}`);
  assert.deepEqual(decodeCart(encodeCart(itens)), itens);
  assert.match(le("../lib/handoff.ts"), /jar\.set\(HANDOFF_COOKIE, encodeCart\(lines\)/);
});

const item = (slug, qty) => ({ slug, sku: slug, game: "pokemon", gameLabel: "Pokémon", kind: "sealed", number: "", name: slug, set: "30th Celebration", qty, askBRL: 50 });
const loja = (qty) => ({
  fxRate: 5, count: 2, items: [item("booster", qty), item("outro", 4)],
  kits: [{ sku: "kit-2-booster", baseSKU: "booster", units: 2, askBRL: 95 }],
});

test("kit esgotado conta como faltando, sem linha de quantidade 0", async () => {
  globalThis.fetch = async () => Response.json(loja(1));
  assert.deepEqual(await resolveCartLines([{ sku: "kit-2-booster", qty: 1 }]), { lines: [], missing: 1 });
  globalThis.fetch = async () => Response.json(loja(5));
  const { lines, missing } = await resolveCartLines([{ sku: "kit-2-booster", qty: 3 }]);
  assert.deepEqual([lines.length, lines[0].qty, missing], [1, 2, 0]);
});

test("o carrinho do link lê o estoque de agora, e só usa a cópia se a loja não responder", async () => {
  const pedidos = [];
  let cai = false;
  globalThis.fetch = async (_, init) => {
    pedidos.push(init.cache ?? "copia");
    return cai && init.cache === "no-store" ? new Response("", { status: 503 }) : Response.json(loja(3));
  };
  assert.equal((await resolveCartLines([{ sku: "outro", qty: 1 }])).lines.length, 1);
  assert.deepEqual(pedidos, ["no-store"]);
  cai = true;
  assert.equal((await resolveCartLines([{ sku: "outro", qty: 1 }])).lines.length, 1);
  assert.deepEqual(pedidos, ["no-store", "no-store", "copia"]);
});

test("a tela: botão antes dos itens, JA PAGUEI junto dele no Pix, e <a> em vez de <Link>", () => {
  const fonte = le("../components/checkout/OrderStatusView.tsx");
  const ramo = fonte.slice(fonte.indexOf("if (again) {"), fonte.indexOf('if (pix.kind === "over"'));
  const ordem = ["{view.text}", "Não pague com o código Pix antigo.", "{view.missing}", "COMPRAR DE NOVO", "<AlreadyPaid", "<AgainLines"].map((t) => ramo.indexOf(t));
  assert.ok(ordem.every((i) => i > 0));
  assert.deepEqual([...ordem].sort((a, b) => a - b), ordem);
  assert.match(ramo, /<a href=\{cartLink\("", view\.cart\)\}/);
  assert.doesNotMatch(ramo, /<Link|brl\(|totals|TIME OUT|expirad/);
  assert.match(cartLink("", [{ sku: "a", qty: 1 }]), /^\/carrinho\/levar\?l=/);
});
