// Lote 292 (G891): fileira "EM ESTOQUE AGORA" no celular, logo abaixo do H1 de /pokemon-tcg e
// /cartinhas-pokemon. Só estoque, sem pré-venda, português primeiro, até 6, e o grid não muda.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const row = read("components/hub/StockRow.tsx");
const hub = read("components/hub/GameHubPage.tsx");
const cart = read("app/cartinhas-pokemon/page.tsx");
const hubs = read("lib/game-hubs.ts");
const { stockRowItems, inStockNow } = await import(new URL("../lib/stock-row.ts", import.meta.url));

const s = (slug, extra = {}) => ({ kind: "sealed", slug, name: slug, price: 10, ...extra });

test("G891: só estoque e sem pré-venda; português primeiro; ordem de hoje dentro do grupo; até 6", () => {
  const list = [
    s("chn-a", { featured: true }),
    s("chn-b", { featured: true }),
    s("pt-1", { language: "Português" }),
    s("en-1", { language: "Inglês" }),
    s("pt-pre", { language: "Português", shipsFrom: "2027-01-10" }),
    s("pt-esgotado", { language: "Português", soldOut: true }),
    s("pt-2", { language: "Português", featured: true }),
    s("pt-3", { language: "Português" }),
    s("jp-1", { language: "Japonês" }),
  ];
  const got = stockRowItems(list).map((x) => x.slug);
  assert.deepEqual(got, ["pt-2", "pt-1", "pt-3", "chn-a", "chn-b", "en-1"]);
  assert.equal(inStockNow(list).length, 7);
  assert.equal(stockRowItems(list, 2).length, 2);
  // Nada muda na lista de entrada: o grid segue com a ordem dele.
  assert.equal(list[0].slug, "chn-a");
});

test("G891: o componente segue a spec do Designer", () => {
  assert.match(row, /^"use client";/);
  assert.match(row, /if \(items\.length < 2\) return null;/);
  assert.match(row, /<section className="mt-3 sm:hidden"/);
  assert.match(row, /font-pixel text-\[9px\] leading-5 text-brand">\s*EM ESTOQUE AGORA/);
  assert.match(row, /overflow-x-auto[^"]*\[scrollbar-width:none\]/);
  assert.match(row, /w-\[132px\] shrink-0 snap-start/);
  assert.match(row, /h-\[88px\] border-b-4 border-outline bg-white p-1\.5/);
  assert.match(row, /line-clamp-3 text-\[14px\] font-bold leading-\[17px\]/);
  assert.match(row, /\{item\.cardPrice !== undefined && <span[^>]*>NO PIX<\/span>\}/);
  assert.match(row, /VER OS \{total\} SELADOS ›/);
  assert.match(row, /trackSelectItem\(sealedItem\(item\), listName\)/);
  assert.match(row, /\{visible && <TrackViewItemList items=\{items\} listId=\{listId\}/);
  // Sem número fixo no último cartão.
  assert.doesNotMatch(row, /VER OS \d+/);
});

test("G891: logo abaixo do H1, antes do texto, nas 2 páginas; o grid não muda", () => {
  const h1 = hub.indexOf('heading="h1" />');
  const r = hub.indexOf("<StockRow", h1);
  const intro = hub.indexOf("<CategoryIntro>", h1);
  assert.ok(h1 > 0 && h1 < r && r < intro, "hub: H1, fileira, abertura");
  assert.match(hub, /hub\.stockRow \? stockRowItems\(boxes\) : \[\]/);
  assert.match(hub, /total=\{inStockNow\(boxes\)\.length\}/);
  assert.match(hub, /listId=\{`hub_\$\{hub\.game\}_fileira`\}/);
  assert.match(hubs, /game: "pokemon",[\s\S]{0,200}stockRow: true,/);
  assert.equal((hubs.match(/stockRow: true/g) ?? []).length, 1, "só o hub de Pokémon");

  const c1 = cart.indexOf('heading="h1" />');
  const c2 = cart.indexOf("<StockRow", c1);
  const c3 = cart.indexOf("<CategoryIntro>", c1);
  assert.ok(c1 > 0 && c1 < c2 && c2 < c3, "cartinhas: H1, fileira, abertura");
  assert.match(cart, /listId="cartinhas_fileira"/);
  assert.match(cart, /href="\/selado\/pokemon"/);

  // O grid de baixo segue com o destaque da loja na frente.
  for (const src of [hub, cart]) {
    assert.match(src, /\.sort\(\(a, b\) => Number\(Boolean\(b\.featured\)\) - Number\(Boolean\(a\.featured\)\)\)\.slice\(0, 8\)/);
  }
});

test("G891 (CEO no #406): o view_item_list da fileira só sai abaixo de sm, nunca a 1280", () => {
  // Mesmo limite do sm:hidden do Tailwind (640 px).
  assert.match(row, /STOCK_ROW_MEDIA = "\(max-width: 639px\)"/);
  assert.match(row, /useState\(false\)/);
  assert.match(row, /setVisible\(window\.matchMedia\(STOCK_ROW_MEDIA\)\.matches\)/);
  // Só uma montagem do evento na fileira, e sempre atrás do visible.
  assert.equal((row.match(/<TrackViewItemList/g) ?? []).length, 1);
  assert.doesNotMatch(row, /^\s*<TrackViewItemList/m);
  // Os hooks vêm antes do retorno cedo (regra dos hooks do React).
  assert.ok(row.indexOf("useState(false)") < row.indexOf("if (items.length < 2) return null;"));
});
