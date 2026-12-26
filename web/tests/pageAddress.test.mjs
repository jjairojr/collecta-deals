import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error", optimizeDeps: { noDiscovery: true } });
after(() => vite.close());

const page = await vite.ssrLoadModule("/src/pageAddress.ts");
const unsaved = await vite.ssrLoadModule("/src/unsaved.ts");

const source = (name) => readFileSync(new URL(`../src/components/${name}`, import.meta.url), "utf8");

test("G1257: withParams muda só os nomes pedidos e tira o vazio", () => {
  assert.equal(page.withParams("?tab=compras&jogo=pokemon", { "compras-busca": "charizard" }), "?tab=compras&jogo=pokemon&compras-busca=charizard");
  assert.equal(page.withParams("?tab=compras&compras-busca=x", { "compras-busca": "" }), "?tab=compras");
  assert.equal(page.withParams("?tab=compras", { compra: null }), "?tab=compras");
  assert.equal(page.withParams("", { "compras-busca": null }), "");
});

test("G1257: Compras volta com aba, busca, filtros, jogo e compra aberta", () => {
  const place = {
    tab: "items",
    query: "lote do natal",
    status: "sold",
    kinds: ["sealed", "single"],
    transitOnly: true,
    noCostOnly: true,
    open: "c42",
    game: "pokemon",
  };
  const search = page.withParams("?tab=compras", page.purchasesParams(place, "orders"));
  const back = page.readPurchasesPlace(search);
  assert.deepEqual(back, { ...place, kinds: ["single", "sealed"] });
  assert.match(search, /^\?tab=compras&/, "a tela continua sendo Compras");
});

test("G1257: Compras no padrão não suja o endereço", () => {
  const place = page.readPurchasesPlace("?tab=compras");
  assert.deepEqual(place, {
    tab: null,
    query: "",
    status: "holding",
    kinds: [],
    transitOnly: false,
    noCostOnly: false,
    open: null,
    game: "all",
  });
  assert.equal(page.withParams("?tab=compras", page.purchasesParams({ ...place, tab: "orders" }, "orders")), "?tab=compras");
  // Valor estranho no endereço vira o padrão, sem quebrar a tela.
  const odd = page.readPurchasesPlace("?compras-aba=xyz&compras-status=perdido&compras-tipos=single,carta");
  assert.equal(odd.tab, null);
  assert.equal(odd.status, "holding");
  assert.deepEqual(odd.kinds, ["single"]);
});

test("G1257: Anúncios volta com a busca", () => {
  const search = page.withParams("?tab=estoque", page.stockParams("pikachu 25"));
  assert.equal(page.readStockQuery(search), "pikachu 25");
  assert.equal(page.withParams(search, page.stockParams("")), "?tab=estoque");
});

test("G1257: Pedidos volta com filtro, busca e pedido aberto", () => {
  const place = { filter: "shipped", query: "kit 6", open: "p123" };
  const search = page.withParams("?tab=pedidos", page.ordersParams(place));
  assert.deepEqual(page.readOrdersPlace(search), place);
  // Sem filtro escolhido, a tela escolhe sozinha, como hoje.
  assert.deepEqual(page.readOrdersPlace("?tab=pedidos"), { filter: null, query: "", open: null });
  assert.equal(page.withParams(search, page.ordersParams({ filter: null, query: "", open: null })), "?tab=pedidos");
});

test("G1257: Vendas volta com visão, período, canais, filtros, busca e ordem", () => {
  const place = {
    view: "packages",
    period: 90,
    channels: ["myp", "liga"],
    hideWriteOff: false,
    onlySemLastro: true,
    query: "charizard 199",
    sort: { key: "profit", dir: "asc" },
  };
  const search = page.withParams("?tab=vendas", page.salesParams(place));
  assert.deepEqual(page.readSalesPlace(search), { ...place, channels: ["liga", "myp"] });

  const plain = page.readSalesPlace("?tab=vendas");
  assert.deepEqual(plain, {
    view: "items",
    period: 30,
    channels: ["liga", "myp", "site", "balcao", "outros"],
    hideWriteOff: true,
    onlySemLastro: false,
    query: "",
    sort: { key: "date", dir: "desc" },
  });
  assert.equal(page.withParams("?tab=vendas", page.salesParams(plain)), "?tab=vendas");
  // "Tudo" é período 0, e nenhum canal marcado é diferente de todos.
  const none = page.withParams("", page.salesParams({ ...plain, period: 0, channels: [] }));
  assert.equal(page.readSalesPlace(none).period, 0);
  assert.deepEqual(page.readSalesPlace(none).channels, []);
});

test("G1257: as telas usam nomes diferentes, e uma não apaga a outra", () => {
  let search = "?tab=compras";
  search = page.withParams(search, page.purchasesParams({ ...page.readPurchasesPlace(search), query: "feira" }, "orders"));
  search = page.withParams(search, page.ordersParams({ filter: "paid", query: "booster", open: null }));
  search = page.withParams(search, page.stockParams("mew"));
  search = page.withParams(search, page.salesParams({ ...page.readSalesPlace(search), query: "angela" }));
  assert.equal(page.readPurchasesPlace(search).query, "feira");
  assert.equal(page.readOrdersPlace(search).query, "booster");
  assert.equal(page.readStockQuery(search), "mew");
  assert.equal(page.readSalesPlace(search).query, "angela");
});

test("G1257: com rascunho, o voltar recusado leva ao endereço com a busca nova", () => {
  const saved = globalThis.window;
  globalThis.window = { location: { href: "http://lab/?tab=estoque" } };
  try {
    const owner = {};
    const drop = unsaved.noteUnsaved(owner, 1);
    unsaved.followAddress();
    assert.equal(unsaved.unsavedAddress(), "http://lab/?tab=estoque");
    window.location.href = "http://lab/?tab=estoque&anuncios-busca=mew";
    unsaved.followAddress();
    assert.equal(unsaved.unsavedAddress(), "http://lab/?tab=estoque&anuncios-busca=mew");
    drop();
    window.location.href = "http://lab/?tab=compras";
    unsaved.followAddress();
    assert.equal(unsaved.unsavedAddress(), "http://lab/?tab=estoque&anuncios-busca=mew", "sem rascunho, nada muda");
  } finally {
    globalThis.window = saved;
  }
});

test("G1257: as quatro telas leem e gravam o endereço", () => {
  const compras = source("PurchasesPage.tsx");
  assert.match(compras, /readPurchasesPlace\(window\.location\.search\)/);
  assert.match(compras, /useAddress\(\s*purchasesParams\(/);
  assert.match(compras, /useState<string \| null>\(start\.open\)/, "a compra aberta volta aberta");

  const anuncios = source("StockPage.tsx");
  assert.match(anuncios, /readStockQuery\(window\.location\.search\)/);
  assert.match(anuncios, /useAddress\(stockParams\(query\)\)/);
  assert.match(anuncios, /published \? "" :/, "quem chega de um anúncio novo vê o item");

  const pedidos = source("PedidosPage.tsx");
  assert.match(pedidos, /readOrdersPlace\(window\.location\.search\)/);
  assert.match(pedidos, /useAddress\(ordersParams\(\{ filter: picked, query, open \}\)\)/);
  assert.match(pedidos, /focus \? \{ filter: "all" as const, query: "", open: focus \}/, "o pedido vindo de outra tela ganha do endereço");

  const vendas = source("LigaSalesPage.tsx");
  assert.match(vendas, /readSalesPlace\(window\.location\.search\)/);
  assert.match(vendas, /useAddress\(salesParams\(/);
});
