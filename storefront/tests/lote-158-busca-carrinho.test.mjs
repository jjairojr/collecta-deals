import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { searchCatalog } = await import("../lib/search.ts");

// Lote 158: da busca ao carrinho no celular. Textos do Designer em design.md,
// "Rodada (12/12): da busca ao carrinho, no celular".
const raw = JSON.parse(readFileSync(new URL("./busca-catalogo.json", import.meta.url), "utf8"));
const GONE = { kind: "single", slug: "op16-esgotada", game: "onepiece", name: "Carta Esgotada", set: "OP16", number: "OP16-050", condition: "NM", language: "" };
const CATALOG = {
  singles: raw.singles.map((s) => ({ kind: "single", set: "", language: "", ...s })),
  sealed: raw.sealed.map((s) => ({ kind: "sealed", set: "", ...s })),
  accessories: raw.accessories.map((s) => ({ kind: "accessory", game: "acessorios", set: "", ...s })),
  soldOut: { singles: [GONE], sealed: [], accessories: [] },
};
const find = (term) => searchCatalog(CATALOG, term);
const names = (list) => list.map((p) => p.name);
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("G505: código de carta que não temos oferece a coleção dela", () => {
  for (const [term, code, set] of [
    ["op16-001", "OP16-001", "OP16"],
    ["OP17-999", "OP17-999", "OP17"],
    ["st15-002", "ST15-002", "ST15"],
    // Colado, como sai de uma cópia, vira o código com hífen.
    ["op16001", "OP16-001", "OP16"],
  ]) {
    const r = find(term);
    assert.equal(r.total, 0, term);
    assert.deepEqual(r.missingCode, { code, set }, term);
    assert.deepEqual(r.parts, [set.toLowerCase()], term);
    // O link da coleção abre a lista dela.
    assert.ok(find(set.toLowerCase()).total > 0, set);
  }
  // A carta que temos continua abrindo a carta.
  const ace = find("op16-118");
  assert.ok(ace.singles.some((s) => s.number === "OP16-118"));
  assert.equal(ace.missingCode, undefined);
  // Carta esgotada continua na página de esgotados.
  const gone = find("op16-050");
  assert.deepEqual(gone.soldOut.map((s) => s.slug), ["op16-esgotada"]);
  assert.equal(gone.missingCode, undefined);
  // Coleção sem nada em estoque: fica como antes.
  assert.equal(find("op13-118").missingCode, undefined);
  assert.deepEqual(find("op13-118").parts, []);
  // Código de selado sem número na coleção ("dp-13") e duas palavras não mudam.
  assert.equal(find("dp-99").missingCode, undefined);
  assert.equal(find("op16 001").missingCode, undefined);
});

test("G505: a tela usa o texto do Designer, com o link da coleção", () => {
  const tela = read("components/search/NoResults.tsx");
  assert.ok(tela.includes("Não temos a {missingCode.code} agora. Veja as cartas da{\" \"}"));
  assert.ok(tela.includes("href={searchPath(missingCode.set.toLowerCase())}"));
  assert.ok(read("app/buscar/page.tsx").includes("missingCode={result.missingCode}"));
  // Sobre a cadeia da #462: a tela do código vem logo depois da busca por número e antes
  // do guia de presente e da lista até o preço (lote 279), sem condição a mais.
  const semNumero = tela.indexOf("if (byNumber) {");
  const codigo = tela.indexOf("  if (missingCode) {\n    return (");
  assert.ok(semNumero > 0 && codigo > semNumero, "depois do número");
  assert.ok(codigo < tela.indexOf("const gift = "), "antes do presente");
});

test("G506: sigla de raridade acha a carta", () => {
  const sir = find("special illustration rare").singles.map((s) => s.slug).sort();
  assert.ok(sir.length > 0);
  assert.deepEqual(find("sir").singles.map((s) => s.slug).sort(), sir);
  assert.equal(find("charizard sir").singles[0].slug, "pokemon-charizard-ex-199-special-illustration-rare-psa-10");
  // "ir" não traz carta SIR; traz as Illustration Rare.
  const ir = find("ir").singles;
  assert.ok(ir.length > 0);
  assert.ok(ir.every((s) => s.variant === "Illustration Rare"), ir.map((s) => s.variant).join());
  assert.deepEqual(names(find("piplup ir").singles), ["Piplup"]);
  // O nome do arquivo oficial em português.
  assert.deepEqual(find("ilustração rara especial").singles.map((s) => s.slug).sort(), sir);
  assert.equal(find("charizard ilustracao rara especial").singles[0].name, "Charizard ex");
  // Sigla não pega pedaço de nome.
  assert.equal(find("sir").sealed.length + find("sir").accessories.length, 0);
});

test("G509: nome do treinador em português acha a carta em inglês", () => {
  const card = (slug, name, number) => ({ kind: "single", slug, game: "pokemon", name, set: "PAL", number, condition: "NM", language: "" });
  const catalog = {
    ...CATALOG,
    singles: [
      ...CATALOG.singles,
      card("boss-172", "Boss's Orders (Ghetsis)", "172"),
      card("boss-265", "Boss’s Orders", "265"),
      card("iono-185", "Iono", "185"),
      card("bellibolt", "Iono's Bellibolt ex", "053"),
    ],
  };
  const slugs = (term) => searchCatalog(catalog, term).singles.map((s) => s.slug).sort();
  assert.deepEqual(slugs("ordem da chefia"), ["boss-172", "boss-265"]);
  assert.deepEqual(slugs("Ordem da Chefia"), ["boss-172", "boss-265"]);
  assert.deepEqual(slugs("kissera"), ["iono-185"]);
  // O nome em inglês continua achando.
  assert.deepEqual(slugs("boss's orders"), ["boss-172", "boss-265"]);
  assert.ok(slugs("iono").includes("iono-185"));
});

test("G508: linha com mais de 1 mostra o preço de cada", async () => {
  const { eachText } = await import("../lib/cart-notice.ts");
  assert.equal(eachText(4, 17490), "4 × R$ 174,90");
  assert.equal(eachText(2, 112320), "2 × R$ 1.123,20");
  // Com 1 unidade, nada muda.
  assert.equal(eachText(1, 17490), null);
  const view = read("components/cart/CartView.tsx");
  assert.match(view, /<div className="ml-auto text-right sm:ml-0">\s*<div className="font-pixel text-\[13px\] text-brand">\{brl\(l\.price \* l\.qty\)\}<\/div>/);
  // 12 px, apagado, numa linha só: não empurra o nome da carta.
  assert.match(view, /<div className="mt-1 whitespace-nowrap text-xs text-muted">\{eachText\(l\.qty, l\.price\)\}<\/div>/);
});

test("G507: a página da carta conta o que já está no carrinho", async () => {
  const { roomLeft, alreadyInCartText, ALL_IN_CART, enteredOfText, enteredPart, capText } = await import("../lib/cart-notice.ts");
  const { addLine, addedUnits } = await import("../lib/cart-add.ts");
  const shanks = { slug: "shanks", sku: "S-004", kind: "single", name: "Shanks", meta: "", seller: "Collecta", price: 17490, stock: 4 };

  // Estoque 4: escolher 3 e adicionar.
  let cart = [];
  assert.equal(addedUnits(cart, shanks, 3), 3);
  cart = addLine(cart, shanks, 3);
  assert.equal(alreadyInCartText(3), "Já no carrinho: 3.");
  assert.equal(roomLeft(4, 3), 1, "o seletor vai só até 1");
  // Mais 1: tudo no carrinho, o seletor some e o ADICIONAR desliga.
  cart = addLine(cart, shanks, 1);
  assert.equal(cart[0].qty, 4);
  assert.equal(roomLeft(4, 4), 0);
  assert.equal(ALL_IN_CART, "TODAS NO CARRINHO");

  // Pediu 4 com 3 no carrinho (o seletor de antes): entrou 1.
  const before = addLine([], shanks, 3);
  const added = addedUnits(before, shanks, 4);
  assert.equal(added, 1);
  assert.ok(enteredPart(added, 4));
  assert.equal(enteredOfText(added, 4), "ENTROU 1 DE 4");
  assert.equal(capText(4), "Só temos 4, e já estão no carrinho.");
  // Entrou tudo, nada, ou COMPRAR AGORA (sem pedido guardado): o aviso de sempre.
  assert.ok(!enteredPart(4, 4));
  assert.ok(!enteredPart(0, 4));
  assert.ok(!enteredPart(1, undefined));

  const page = read("components/product/SingleDetailView.tsx");
  assert.match(page, /const inCart = lines\.find\(\(l\) => lineKey\(l\) === item\.sku\)\?\.qty \?\? 0;/);
  assert.match(page, /const qty = Math\.max\(1, Math\.min\(chosen, room\)\);/);
  assert.match(page, /\{room > 0 && <Stepper value=\{qty\} onChange=\{setQty\} max=\{room\} \/>\}/);
  assert.match(page, /\{\.\.\.allInCartButton\(room, addFocused\)\}/);
  // Com a G882 da main: no celular ADICIONAR, no computador ADICIONAR AO CARRINHO.
  assert.match(page, /\{room === 0 \? \(\s*ALL_IN_CART\s*\) : \(\s*<>\s*ADICIONAR\s*<span className="max-lg:hidden"> AO CARRINHO<\/span>\s*<\/>\s*\)\}/);
  // A linha vem depois dos botões, só com algo no carrinho, e o link tem 44 px de toque.
  const at = (t) => page.indexOf(t);
  assert.ok(at("COMPRAR AGORA\n") < at("{inCart > 0 && ("));
  assert.match(page, /<p className="mt-2 flex flex-wrap items-center gap-x-3 text-\[13px\] text-brand-soft">\s*\{alreadyInCartText\(inCart\)\}\s*<Link href="\/carrinho" className="inline-flex min-h-11 items-center font-pixel text-\[10px\] underline">\s*VER CARRINHO/);
  // COMPRAR AGORA segue sem somar (lote 111) e abre o checkout mesmo com tudo no carrinho.
  assert.match(page, /\(origin === BUY_NOW_LIST \? ensure : add\)\(line, qty\)/);
  assert.match(page, /return added > 0 \|\| lines\.some\(\(l\) => lineKey\(l\) === lineKey\(line\)\);/);

  const cartSource = read("lib/cart.tsx");
  assert.match(cartSource, /asked: buyNow \? undefined : qty,\s*added,/);
  const toast = read("components/cart/CartToast.tsx");
  assert.match(toast, /const partOf = shown && enteredPart\(shown\.added, shown\.asked\) \? shown\.asked : null;/);
  assert.match(toast, /\{enteredOfText\(shown\.added, partOf\)\}<\/div>\s*<div className="text-sm font-bold leading-snug text-white">\{capText\(shown\.stock\)\}<\/div>/);
});

test("G507: o leitor de tela diz TODAS NO CARRINHO quando a tela diz; no resto, o texto da main", () => {
  const page = read("components/product/SingleDetailView.tsx");
  const i = page.indexOf("ref={addButton}");
  assert.ok(i > 0);
  const botao = page.slice(page.lastIndexOf("<button", i), page.indexOf("</button>", i));
  // Mesma condição do texto visível: room === 0 nos dois.
  assert.match(botao, /aria-label=\{room === 0 \? "Todas no carrinho" : "Adicionar ao carrinho"\}/);
  assert.match(botao, /\{room === 0 \? \(\s*ALL_IN_CART\s*\)/);
  assert.equal(botao.match(/aria-label=/g).length, 1);
  assert.equal("Todas no carrinho".toUpperCase(), "TODAS NO CARRINHO");
});
