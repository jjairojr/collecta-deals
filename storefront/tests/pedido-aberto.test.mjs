import "./hooks.mjs";
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const guardado = new Map();
globalThis.localStorage = {
  getItem: (k) => guardado.get(k) ?? null,
  setItem: (k, v) => guardado.set(k, v),
  removeItem: (k) => guardado.delete(k),
};

const { RECENT_KEY, RECENT_MS, UNANSWERED_MS, boughtFor, forgetRecentOrder, markRecentPaid, recentKind, recentOrders, rememberRecentOrder } = await import(
  "../lib/recent-order.ts"
);
const { clearCardSent, markCardSent } = await import("../lib/card-sent.ts");
const { forgetCartOrder, rememberCartOrder } = await import("../lib/cart-order.ts");

const A = "0123456789abcdef";
const B = "fedcba9876543210";
const recentOrder = () => recentOrders()[0] ?? null;
const le = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

beforeEach(() => guardado.clear());

test("o pedido aberto fica lembrado por 2 horas, do mais novo para o mais velho", () => {
  assert.equal(recentOrder(), null);
  rememberRecentOrder(A, 1234);
  rememberRecentOrder(B, 1235);
  assert.deepEqual([recentOrder().id, recentOrder().number], [B, 1235]);
  for (let i = 0; i < 4; i++) rememberRecentOrder(`00000000000000${i}0`.slice(-16), 1236 + i);
  rememberRecentOrder("0000000000000010", 1237); // o mesmo pedido não repete
  assert.deepEqual(recentOrders().map((o) => o.number), [1237, 1239, 1238], "até três");
  const velho = (idade) => guardado.set(RECENT_KEY, JSON.stringify([{ id: A, number: 1234, at: Date.now() - idade }]));
  velho(RECENT_MS - 1000);
  assert.equal(recentOrder().id, A);
  velho(RECENT_MS);
  assert.equal(recentOrder(), null);
  rememberRecentOrder(B, 1235);
  assert.ok(!guardado.get(RECENT_KEY).includes(A), "vencido sai do navegador");
  velho(-60_000); // relógio do aparelho andou para trás
  assert.equal(recentOrder(), null);
});

test("tirar o item do carrinho não apaga o aviso", () => {
  rememberCartOrder(A, [{ sku: "caixa", qty: 1 }]);
  rememberRecentOrder(A, 1234);
  forgetCartOrder("caixa");
  forgetCartOrder();
  assert.equal(recentOrder().id, A);
});

test("guardado estragado ou código estranho não vira aviso nem link", () => {
  for (const raw of ["{", "null", "3", "{}", JSON.stringify([{ id: "/../x", number: 1, at: Date.now() }]), JSON.stringify([{ id: A, at: Date.now() }, null, 3])]) {
    guardado.set(RECENT_KEY, raw);
    assert.equal(recentOrder(), null, raw);
  }
  guardado.clear();
  rememberRecentOrder(A, undefined);
  assert.equal(recentOrder(), null);
});

test("cada situação do pedido", () => {
  const order = { id: A, number: 1234, at: Date.now() };
  for (const s of ["pending", "failed"]) {
    assert.equal(recentKind(order, s), "open", s);
    assert.equal(boughtFor(s), false, s);
  }
  for (const s of ["paid", "shipped", "delivered"]) {
    assert.equal(recentKind(order, s), "paid", s);
    assert.equal(boughtFor(s), true, s);
  }
  // Pago, com a loja conferindo o estoque: avisa, e o carrinho fica como na página do pedido.
  assert.equal(recentKind(order, "oversold"), "paid");
  assert.equal(boughtFor("oversold"), false);
  for (const s of ["cancelled", "expired", "refunded", "missing"]) {
    assert.equal(recentKind({ ...order, paid: true }, s), null, s);
    assert.equal(boughtFor(s), false, s);
  }
});

test("loja sem resposta: vale o que já se sabia, e nada sai do carrinho", () => {
  rememberRecentOrder(A, 1234);
  assert.equal(recentKind(recentOrder(), undefined), "open");
  markRecentPaid(B); // pedido antigo, aberto de novo
  assert.equal(recentKind(recentOrder(), undefined), "open");
  markRecentPaid(A);
  assert.equal(recentKind(recentOrder(), undefined), "paid");
  assert.equal(boughtFor(undefined), false);
});

test("cartão enviado e sem resposta: o aviso não convida a pagar de novo", () => {
  const order = { id: A, number: 1234, at: Date.now() };
  markCardSent(A, false);
  for (const s of ["pending", undefined]) assert.equal(recentKind(order, s), "confirming", String(s));
  assert.equal(recentKind({ ...order, id: B }, "pending"), "open", "outro pedido");
  assert.equal(recentKind(order, "failed"), "open", "um envio só: a recusa é dele");
  for (const s of ["paid", "shipped", "delivered", "oversold"]) assert.equal(recentKind(order, s), "paid", s);
  for (const s of ["cancelled", "expired", "refunded", "missing"]) assert.equal(recentKind(order, s), null, s);
  markCardSent(A, true);
  assert.equal(recentKind(order, "failed"), "confirming", "a recusa pode ser a da tentativa anterior");
  clearCardSent(A);
  assert.equal(recentKind(order, "pending"), "open");

  // Recusado antes e com outro envio sem resposta: também se confere de novo sozinho.
  assert.match(le("../lib/use-recent-order.ts"), /else if \(kind === "confirming" \|\| /);
  const checkout = le("../components/checkout/CheckoutView.tsx");
  const texto = checkout.slice(checkout.indexOf("  confirming: {"), checkout.indexOf("  paid: {"));
  assert.match(texto, /Não pague de novo: confira o pedido\./);
  assert.doesNotMatch(texto, /seguir por aqui/);
});

test("pedido vencido com o cartão sem resposta: o aviso segue dizendo para não pagar de novo", () => {
  rememberRecentOrder(A, 1234);
  for (const s of ["expired", "cancelled", "pending", "failed"]) {
    assert.equal(recentKind(recentOrder(), s, true), "confirming", s);
  }
  for (const s of ["expired", "cancelled"]) assert.equal(recentKind(recentOrder(), s, false), null, s);
  assert.equal(recentKind(recentOrder(), "paid", false), "paid");

  // O pedido vence nas mesmas 2 horas em que o aviso sairia do navegador.
  const [salvo] = recentOrders();
  const idade = (ms) => guardado.set(RECENT_KEY, JSON.stringify([{ ...salvo, at: Date.now() - ms }]));
  idade(RECENT_MS + 1000);
  assert.equal(recentOrder(), null, "sem cartão enviado, sai em 2 horas");
  markCardSent(A, false);
  assert.equal(recentKind(recentOrder(), "expired", true), "confirming");
  assert.equal(recentKind(recentOrder(), undefined), "confirming", "loja sem resposta");
  assert.equal(recentKind(recentOrder(), "failed", false), null, "já recusado: não volta a convidar depois de 2 horas");
  idade(UNANSWERED_MS);
  assert.equal(recentOrder(), null);
});

test("a espera da resposta do cartão vem antes das telas que oferecem pagar", () => {
  const tela = le("../components/checkout/OrderStatusView.tsx");
  const espera = tela.indexOf("if (confirming) {");
  const depois = Math.min(...["if (pix.kind", "switch (order.status)"].map((t) => tela.indexOf(t)).filter((i) => i > espera));
  assert.ok(espera > 0 && espera < tela.indexOf("switch (order.status)"));
  assert.doesNotMatch(tela.slice(espera, depois), /initPoint|\/carrinho/);
});

test("textos do desenho, e o código só no link do pedido", () => {
  const aviso = le("../components/checkout/CheckoutView.tsx");
  for (const t of [
    "Você abriu o pagamento do pedido #",
    "Se já pagou, não pague de novo: confira o pedido. Se não pagou, é só seguir por aqui.",
    "já está pago.",
    "Se quiser comprar mais, é só seguir por aqui.",
    "CONFERIR PEDIDO",
    "VER PEDIDO",
  ]) {
    assert.ok(aviso.includes(t), t);
  }
  for (const f of ["../components/checkout/RecentOrderNotice.tsx", "../lib/recent-order.ts", "../lib/use-recent-order.ts"]) {
    assert.doesNotMatch(le(f), /analytics|console\.|history\.|document\.cookie/, f);
  }
});

test("o checkout lembra o pedido ao criar e confere ao voltar da memória, à aba e na Revisão", () => {
  assert.match(le("../components/checkout/CheckoutView.tsx"), /rememberRecentOrder\(data\.id, data\.number\)/);
  const hook = le("../lib/use-recent-order.ts");
  assert.match(hook, /addEventListener\("pageshow", onPageShow\)/);
  assert.match(hook, /addEventListener\("visibilitychange", onVisible\)/);
  assert.match(hook, /addEventListener\("storage", onStorage\)/);
  assert.match(le("../lib/cart.tsx"), /markRecentPaid\(orderID\)/);
});

test("pedido cancelado porque o anterior foi pago diz que não vale mais", async () => {
  const { readFileSync } = await import("node:fs");
  const page = readFileSync(new URL("../components/checkout/OrderStatusView.tsx", import.meta.url), "utf8");
  assert.match(page, /order\.status === "cancelled" && order\.replacedBy/);
  assert.match(page, /não pague este pedido nem o Pix dele\./);
});

test("o recusado que vira Pix sai da lista; os outros ficam", () => {
  rememberRecentOrder(A, 1234);
  rememberRecentOrder(B, 1235);
  forgetRecentOrder(B);
  assert.deepEqual(recentOrders().map((o) => o.id), [A]);
  forgetRecentOrder(B);
  assert.deepEqual(recentOrders().map((o) => o.id), [A]);
});
