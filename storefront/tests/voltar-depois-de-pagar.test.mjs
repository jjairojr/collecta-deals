import "./hooks.mjs";
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const guardado = new Map();
let cheio = false;
globalThis.localStorage = {
  getItem: (k) => guardado.get(k) ?? null,
  setItem: (k, v) => {
    if (cheio) throw new Error("quota");
    guardado.set(k, v);
  },
  removeItem: (k) => guardado.delete(k),
};

const { cartStorage } = await import("../lib/cart-storage.ts");
const { addLine, capLines } = await import("../lib/cart-add.ts");
const { heldSKUs, rememberCartOrder, takeCartOrder, withoutBought } = await import("../lib/cart-order.ts");

const item = (sku) => ({ sku, stock: 9, slug: sku, kind: "sealed", name: sku, meta: "", seller: "Collecta Oficial", price: 100 });
const resumo = (lines) => lines.map((l) => [l.sku, l.qty]);

// Uma página aberta, como em lib/cart.tsx: a tela guarda o carrinho dela, e toda mudança
// parte do guardado se outra página mexeu nele.
function pagina() {
  const storage = cartStorage();
  const p = {
    cart: storage.changed() ?? [],
    volta: () => void (p.cart = storage.changed() ?? p.cart),
    muda: (f) => void (p.cart = storage.change(f).after),
    poe: (sku, qty = 1) => p.muda((c) => addLine(c, item(sku), qty)),
    estoque: (stock) => p.muda((c) => capLines(c, stock)),
    pedido: (id) => rememberCartOrder(id, p.cart),
    pago: (id) => {
      const bought = takeCartOrder(id);
      if (bought.length > 0) p.muda((c) => withoutBought(c, bought));
    },
  };
  return p;
}

beforeEach(() => {
  guardado.clear();
  cheio = false;
});

test("pagar e voltar: a página da memória mostra o carrinho sem o que foi pago, e não grava o velho", () => {
  const checkout = pagina();
  checkout.poe("caixa", 2);
  checkout.pedido("p1");
  pagina().pago("p1"); // a página do pedido
  assert.deepEqual(resumo(checkout.cart), [["caixa", 2]], "a tela guardada ainda é a de antes");
  checkout.volta();
  checkout.estoque({ caixa: 7 });
  assert.deepEqual(checkout.cart, []);
  assert.deepEqual(pagina().cart, []);
});

test("o estoque conferido antes de a página ler o guardado também não traz o item de volta", () => {
  const checkout = pagina();
  checkout.poe("caixa", 2);
  checkout.pedido("p1");
  pagina().pago("p1");
  checkout.estoque({ caixa: 7 });
  assert.deepEqual(checkout.cart, []);
  assert.deepEqual(pagina().cart, []);
});

test("voltar sem pagar, pendente ou recusado: nada muda e o pedido continua segurando o item", () => {
  const checkout = pagina();
  checkout.poe("caixa", 2);
  checkout.pedido("p1");
  const antes = checkout.cart;
  pagina(); // a página do pedido, ainda sem pagamento
  checkout.volta();
  assert.equal(checkout.cart, antes, "o mesmo carrinho: o frete não é cotado de novo");
  assert.deepEqual(heldSKUs(), ["caixa"]);
});

test("compra parcial: sai só o que foi pago", () => {
  const checkout = pagina();
  checkout.poe("caixa", 2);
  checkout.pedido("p1");
  const outra = pagina();
  outra.poe("caixa", 1);
  outra.poe("sleeve", 1);
  outra.pago("p1");
  checkout.volta();
  checkout.estoque({ caixa: 7, sleeve: 9 });
  assert.deepEqual(resumo(pagina().cart), [["caixa", 1], ["sleeve", 1]]);
});

test("item novo posto depois da compra fica, e o mesmo item pode ser comprado de novo", () => {
  const checkout = pagina();
  checkout.poe("caixa", 1);
  checkout.pedido("p1");
  pagina().pago("p1");
  pagina().poe("sleeve");
  checkout.volta();
  assert.deepEqual(resumo(checkout.cart), [["sleeve", 1]]);
  checkout.poe("caixa");
  assert.deepEqual(resumo(pagina().cart), [["sleeve", 1], ["caixa", 1]], "uma unidade, e não duas");
});

test("duas abas: a velha parte do carrinho novo, mesmo sem ter sido avisada", () => {
  const a = pagina();
  a.poe("caixa", 2);
  a.pedido("p1");
  const b = pagina();
  b.pago("p1");
  a.poe("sleeve");
  assert.deepEqual(resumo(a.cart), [["sleeve", 1]]);
  b.volta();
  assert.deepEqual(resumo(b.cart), [["sleeve", 1]]);
});

test("sem espaço para gravar, vale o carrinho da tela", () => {
  const a = pagina();
  a.poe("caixa", 2);
  cheio = true;
  a.poe("sleeve");
  a.volta();
  assert.deepEqual(resumo(a.cart), [["caixa", 2], ["sleeve", 1]]);
});

test("várias abas: quem só recebe a mudança de outra nunca grava", () => {
  const a = pagina();
  a.poe("caixa", 1);
  const outras = [pagina(), pagina(), pagina()];
  let gravou = 0;
  const { setItem } = globalThis.localStorage;
  globalThis.localStorage.setItem = (k, v) => {
    gravou++;
    setItem(k, v);
  };
  try {
    for (let n = 0; n < 5; n++) {
      a.poe("caixa", 1);
      outras.forEach((p) => p.volta());
    }
    assert.equal(gravou, 5, "uma gravação por toque");
    outras.forEach((p) => p.estoque({ caixa: 9 }));
    assert.equal(gravou, 5, "estoque igual não grava");
  } finally {
    globalThis.localStorage.setItem = setItem;
  }
  for (const p of [a, ...outras]) {
    assert.deepEqual(resumo(p.cart), [["caixa", 6]]);
  }
});

test("a tela não grava ao desenhar: só change() grava", () => {
  const tela = readFileSync(new URL("../lib/cart.tsx", import.meta.url), "utf8");
  assert.equal(tela.match(/storage\.change\(/g).length, 1);
  assert.doesNotMatch(tela, /storage\.save|setLines\(\(/);
});

test("a tela lê o guardado ao voltar da memória, ao voltar para a aba e quando outra aba grava", () => {
  const tela = readFileSync(new URL("../lib/cart.tsx", import.meta.url), "utf8");
  // na captura: antes de lib/cart-stock.ts conferir o estoque do carrinho velho
  assert.match(tela, /addEventListener\("pageshow", sync, true\)/);
  assert.match(tela, /addEventListener\("visibilitychange", onVisible, true\)/);
  assert.match(tela, /addEventListener\("storage", sync\)/);
  // fora do abrir e do voltar, todo setLines passa por change()
  assert.equal(tela.match(/setLines\(/g).length, 2);
  assert.doesNotMatch(tela, /localStorage/);
});
