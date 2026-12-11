import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true }, appType: "custom", logLevel: "error" });
after(() => vite.close());
const { knownDetail, knownProducts, knownTitle, languageOf, languageOptions, moreKnown, stillSame, withLanguage } =
  await vite.ssrLoadModule("/src/sameProduct.ts");
const { missingLanguage } = await vite.ssrLoadModule("/src/listingCheck.ts");

let n = 0;
const lot = (name, more = {}) => {
  n += 1;
  return {
    id: `l${n}`,
    game: "pokemon",
    kind: "sealed",
    name,
    number: "",
    set: "SEALED",
    qty: 1,
    createdAt: `2026-12-01T10:00:${String(n).padStart(2, "0")}`,
    ...more,
  };
};
const card = (name, more = {}) => lot(name, { kind: undefined, number: "082", set: "PAL", condition: "NM", ...more });
const typed = (name, more = {}) => ({ kind: "sealed", game: "pokemon", name, number: "", variant: "", condition: "", ...more });
const typedCard = (name, more = {}) => typed(name, { kind: "single", condition: "NM", ...more });
const names = (stock, t) => knownProducts(stock, t).map((k) => k.ref.name);
const variants = (stock, t) => knownProducts(stock, t).map((k) => k.ref.variant);
const spaces = (s) => s.replaceAll(" ", " ");

test("acha o mesmo nome sem contar espaço, hífen, acento e maiúscula", () => {
  const stock = [lot("Booster Box Explorer Alfa"), lot("Coleção Épica")];
  assert.deepEqual(names(stock, typed("Booster Box - Explorer Alfa")), ["Booster Box Explorer Alfa"]);
  assert.deepEqual(names(stock, typed("booster box – explorer  alfa")), ["Booster Box Explorer Alfa"]);
  assert.deepEqual(names(stock, typed("colecao epica")), ["Coleção Épica"]);
  assert.deepEqual(names(stock, typed("Booster Box Explorer")), [], "nome parecido não é o mesmo");
  assert.deepEqual(names(stock, typed("")), []);
  assert.deepEqual(names(stock, typed("(PT-BR) ")), [], "só a marca de idioma não é nome");
});

test("só o mesmo jogo e o mesmo tipo; acessório vale em qualquer jogo", () => {
  const stock = [lot("Alfa"), lot("Alfa", { kind: "accessory", game: "acessorios" })];
  assert.equal(names(stock, typed("Alfa")).length, 1);
  assert.equal(names(stock, typed("Alfa", { game: "onepiece" })).length, 0);
  assert.equal(names(stock, typed("Alfa", { game: "onepiece", kind: "accessory" })).length, 1);
});

test("selado: acha sem a marca de idioma, e idioma diferente não é o mesmo", () => {
  const stock = [lot("(PT-BR) Caixa de Booster - Explorador Alfa")];
  assert.equal(names(stock, typed("caixa de booster explorador alfa")).length, 1);
  assert.equal(names(stock, typed("Caixa de Booster Explorador Alfa (PT)")).length, 1);
  assert.equal(names(stock, typed("(ING) Caixa de Booster - Explorador Alfa")).length, 0);
  const bare = knownProducts([lot("Deck Gama")], typed("(ING) Deck Gama"));
  assert.equal(knownDetail(bare[0], bare), "Deck Gama · sem idioma");
});

test("carta: PSA10 acha PSA 10, e outra condição, número ou variante não", () => {
  const stock = [card("Mew", { condition: "PSA 10", variant: "Holo" })];
  assert.equal(names(stock, typedCard("Mew", { condition: "PSA10" })).length, 1);
  assert.equal(names(stock, typedCard("Mew")).length, 0);
  assert.equal(names(stock, typedCard("Mew", { condition: "PSA10", number: "082" })).length, 1);
  assert.equal(names(stock, typedCard("Mew", { condition: "PSA10", number: "083" })).length, 0);
  assert.equal(names(stock, typedCard("Mew", { condition: "PSA10", variant: "Foil" })).length, 0);
  assert.equal(names([card("Mew", { condition: undefined })], typedCard("Mew")).length, 1, "lote sem condição aparece");
});

test("carta: o idioma separa EN de JP e acha a que está sem marca", () => {
  const stock = [card("Bombona", { variant: "Reverse Foil EN" }), card("Bombona", { variant: "Reverse Foil" })];
  assert.deepEqual(variants(stock, typedCard("Bombona", { variant: "Reverse Foil JP" })), ["Reverse Foil"]);
  assert.deepEqual(variants(stock, typedCard("Bombona", { variant: "PT" })), ["Reverse Foil"]);
  assert.equal(variants(stock, typedCard("Bombona", { variant: "EN" })).length, 2);
  const [k] = knownProducts([stock[1]], typedCard("Bombona", { variant: "Reverse Foil PT" }));
  assert.equal(knownDetail(k, [k]), "Bombona · 082 · Reverse Foil · NM · sem idioma");
  assert.equal(stillSame(k, typedCard("Bombona", { variant: "Reverse Foil PT", number: "082" })), false);
  assert.equal(stillSame(k, typedCard("Bombona", { variant: "Reverse Foil", number: "082" })), true);
  assert.equal(stillSame(k, typedCard("Bombona", { variant: "Reverse Foil", number: "082", condition: "LP" })), false);
});

test("soma os lotes em estoque e usa o menor preço do site, com o cartão do mesmo lote", () => {
  const stock = [
    lot("Alfa", { qty: 6, askBRL: 600, cardBRL: 660, listed: true }),
    lot("Alfa", { qty: 4, askBRL: 620, cardBRL: 640, listed: true, photos: ["/api/item-photos/a.jpg"] }),
    lot("Alfa", { qty: 9, askBRL: 1, listed: true, realized: true }),
    lot("Alfa", { qty: 2, askBRL: 500 }),
  ];
  const [k] = knownProducts(stock, typed("Alfa"));
  assert.equal(spaces(knownTitle(k)), "Já temos: 12 un., R$ 600,00");
  assert.equal(k.cardBRL, 660);
  assert.equal(k.onSite, true);
  assert.equal(k.ref.id, stock[1].id, "copia do lote que tem foto");
});

test("fora do site vale o preço mais novo; sem preço e vendido têm texto próprio", () => {
  const title = (...stock) => spaces(knownTitle(knownProducts(stock, typed("Alfa"))[0]));
  assert.equal(title(lot("Alfa", { askBRL: 5 }), lot("Alfa", { askBRL: 7 }), lot("Alfa")), "Já temos: 3 un., R$ 7,00");
  assert.equal(title(lot("Alfa")), "Já temos: 1 un., sem preço");
  assert.equal(title(lot("Alfa", { realized: true, askBRL: 600, listed: true })), "Já tivemos, acabou. Último preço R$ 600,00");
  assert.equal(title(lot("Alfa", { realized: true })), "Já tivemos, acabou.");
});

test("texto diferente no estoque é outro produto, e o que tem estoque vem primeiro", () => {
  const stock = [lot("Alfa", { condition: "Lacrado" }), lot("Alfa"), lot("Al-fa", { realized: true })];
  const found = knownProducts(stock, typed("Alfa"));
  assert.deepEqual(
    found.map((k) => knownDetail(k, found)),
    ["Alfa · sem condição", "Alfa · Lacrado", "Al-fa"],
  );
  assert.equal(moreKnown(1, "single"), "e mais 1. Preencha a variante para achar o certo.");
});

test("trocar o idioma troca a marca e nunca soma duas", () => {
  assert.equal(withLanguage("sealed", "Caixa Alfa", "pt"), "(PT-BR) Caixa Alfa");
  assert.equal(withLanguage("sealed", "(PT-BR) Caixa Alfa (PT-BR)", "en"), "(ING) Caixa Alfa");
  assert.equal(withLanguage("sealed", "(CHN) Caixa Alfa", ""), "Caixa Alfa");
  assert.equal(withLanguage("single", "Reverse Foil", "en"), "Reverse Foil EN");
  assert.equal(withLanguage("single", "Reverse Foil EN", "jp"), "Reverse Foil JP");
  assert.equal(withLanguage("single", "", "en"), "EN");
  assert.equal(withLanguage("single", "Event Promo", "jp"), "Event Promo JP", "EN dentro de palavra não é marca");
  assert.equal(languageOf("sealed", "(jap) Caixa"), "jp");
  assert.equal(languageOf("accessory", "(ING) Sleeve"), "");
});

test("Português em carta só no jogo de vários idiomas, e nenhuma escolha deixa o aviso de idioma", () => {
  const ids = (kind, multi) => languageOptions(kind, multi).map((l) => l.id);
  assert.deepEqual(ids("single", true), ["pt", "en", "jp"]);
  assert.deepEqual(ids("single", false), ["en", "jp"]);
  assert.deepEqual(ids("sealed", false), ["pt", "en", "jp", "cn"]);
  for (const id of ids("single", true)) {
    assert.equal(missingLanguage({ name: "Mew", variant: withLanguage("single", "Holo", id) }, true), false);
  }
  for (const id of ids("sealed", true)) {
    assert.equal(missingLanguage({ kind: "sealed", name: withLanguage("sealed", "Caixa", id) }, true), false);
  }
});

test("o código de barras vem do lote mais novo que tenha, vendido ou não, e nunca de outro produto", () => {
  const code = (t, ...stock) => knownProducts(stock, t).map((k) => k.gtin);
  const old = lot("Alfa", { gtin: "0000000000017", realized: true });
  const mid = lot("Alfa", { gtin: "0000000000024" });
  const bare = lot("Alfa");
  assert.deepEqual(code(typed("Alfa"), old, mid, bare), ["0000000000024"]);
  assert.deepEqual(code(typed("Alfa"), bare, old), ["0000000000017"]);
  assert.deepEqual(code(typed("Alfa"), bare), [""], "sem código cadastrado, não inventa");
  assert.deepEqual(code(typed("Al-fa"), lot("Al-fa"), old), ["", "0000000000017"], "cada texto exato é um produto");
  assert.deepEqual(code(typedCard("Iono"), card("Iono", { gtin: "0000000000031" })), [""], "carta não usa código de barras");
});
