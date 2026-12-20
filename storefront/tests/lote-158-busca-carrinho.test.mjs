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
