import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 194: busca no celular (G616 a G626). Casos do Designer em review/design.md,
// rodadas de 14/12 "busca no celular até o carrinho" e "One Piece e Riftbound".
const { searchCatalog } = await import("../lib/search.ts");

const ler = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

const carta = (slug, name, set, number, extra = {}) => ({
  kind: "single",
  slug,
  game: "pokemon",
  name,
  set,
  number,
  condition: "NM",
  language: "",
  price: 1000,
  qty: 1,
  ...extra,
});
const selado = (slug, name, extra = {}) => ({ kind: "sealed", slug, game: "pokemon", name, set: "", price: 1000, qty: 1, ...extra });
const catalogo = ({ singles = [], sealed = [], accessories = [] } = {}) => ({
  singles,
  sealed,
  accessories,
  soldOut: { singles: [], sealed: [], accessories: [] },
});

// G616: os 3 Psyduck 199 (coleção de 193) vêm antes no catálogo, como no ar.
const NUMERO = catalogo({
  singles: [
    carta("psyduck-1", "Psyduck", "M2A", "199", { variant: "Art Rare JP" }),
    carta("psyduck-2", "Psyduck", "M2A", "199", { variant: "Art Rare JP" }),
    carta("psyduck-3", "Psyduck", "M2A", "199", { variant: "Art Rare JP" }),
    carta("charizard", "Charizard ex", "MEW", "199", { variant: "Special Illustration Rare" }),
    carta("outra-199", "Gardevoir ex", "PAL", "199"),
  ],
});

test("G616: 199/165 abre com a carta da coleção de 165 e nunca tira as outras", () => {
  const { byNumber } = searchCatalog(NUMERO, "199/165");
  assert.ok(byNumber);
  assert.deepEqual(
    byNumber.singles.map((s) => s.slug),
    ["charizard", "psyduck-1", "psyduck-2", "psyduck-3", "outra-199"],
  );
  assert.equal(byNumber.sameTotal, 1);
});

test("G616: número com letras (GG30/GG70) fica como estava", () => {
  const gg = catalogo({ singles: [carta("pikachu", "Pikachu", "CZGG", "GG30"), carta("mew", "Mew", "CZGG", "GG30")] });
  const r = searchCatalog(gg, "GG30/GG70");
  assert.deepEqual(r.byNumber.singles.map((s) => s.slug), ["pikachu", "mew"]);
  assert.equal(r.byNumber.sameTotal, 2);
});

test("G616: sem carta da coleção pedida, o exemplo é só o número, sem nome", () => {
  const src = ler("components/search/NoResults.tsx");
  assert.match(src, /const first = sameTotal > 0 \? singles\[0\] : undefined;/);
  assert.match(src, /Para ir direto, busque com o nome da carta e o número \$\{number\}\./);
  const { byNumber } = searchCatalog(catalogo({ singles: [carta("psyduck", "Psyduck", "M2A", "199")] }), "199/165");
  assert.equal(byNumber.sameTotal, 0);
});

test("G617: nota igual desempata pelo destaque, depois pela ordem do catálogo", () => {
  const cat = catalogo({
    sealed: [
      selado("mini-lata", "Mini Lata - Celebração de 30 Anos"),
      selado("blister", "Blister Triplo - Celebração de 30 Anos"),
      selado("caixa-jp", "Booster Box Coleção 30 Anos Japonesa", { featured: true }),
      selado("combo", "Combo de Pacotes - Celebração de 30 Anos"),
      selado("booster-jp", "Booster coleção de 30 Anos Japonês", { featured: true }),
    ],
  });
  assert.deepEqual(
    searchCatalog(cat, "30 anos").sealed.map((p) => p.slug),
    ["caixa-jp", "booster-jp", "mini-lata", "blister", "combo"],
  );
  // O destaque só desempata: nota maior continua na frente.
  assert.equal(searchCatalog(cat, "booster japones").sealed[0].slug, "booster-jp");
  assert.deepEqual(searchCatalog(cat, "mini lata").sealed.map((p) => p.slug), ["mini-lata"]);
});

test("G618: pikachu 30 anos acha o booster e a caixa 30 JP, e só eles", () => {
  const cat = catalogo({
    sealed: [
      selado("mini-lata", "Mini Lata - Celebração de 30 Anos"),
      selado("caixa-jp", "Booster Box Coleção 30 Anos Japonesa"),
      selado("booster-jp", "Booster coleção de 30 Anos Japonês"),
    ],
    singles: [carta("pikachu-vmax", "Pikachu VMAX", "CRZ", "TG29")],
  });
  const r = searchCatalog(cat, "pikachu 30 anos");
  assert.deepEqual(r.sealed.map((p) => p.slug), ["caixa-jp", "booster-jp"]);
  assert.equal(r.singles.length, 0);
  // "pikachu" sozinho: a carta continua em 1º, o booster vem em Selados.
  const so = searchCatalog(cat, "pikachu");
  assert.equal(so.order[0], "single");
  assert.deepEqual(so.sealed.map((p) => p.slug), ["caixa-jp", "booster-jp"]);
});

test("G623: league of legends, lol e legends trazem Riftbound", () => {
  const rb = (slug, name, extra) => ({ ...selado(slug, name), game: "riftbound", gameLabel: "Riftbound", ...extra });
  const cat = catalogo({
    sealed: [rb("rb-box", "Booster Box Origins"), selado("pk-box", "Booster Box Coleção 30 Anos Japonesa")],
    singles: [carta("rb-ahri", "Ahri, Alluring", "OGN", "66", { game: "riftbound" })],
  });
  for (const term of ["league of legends", "lol", "legends", "LoL"]) {
    const r = searchCatalog(cat, term);
    assert.deepEqual(r.sealed.map((p) => p.slug), ["rb-box"], term);
    assert.deepEqual(r.singles.map((p) => p.slug), ["rb-ahri"], term);
  }
  assert.equal(searchCatalog(cat, "lol").corrected, undefined);
});
