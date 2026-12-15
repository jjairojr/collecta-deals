import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 191: o que vem e o idioma embaixo do nome (G613), o preço por pacote (G615), o
// título da caixa Reinado Delta (G619) e o título da prateleira de booster box (G622).
// Desenho em review/design.md (S1 e S3) e decisões em review/lotes/lote-191.md.

const { boxLineOf, contentsOf, sealedPageTitle, SEALED_SHELVES } = await import("../lib/sealed-guide.ts");

const ler = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// Como o catálogo entrega: a etiqueta da Liga já virou idioma; a "(CHN)" fica no nome.
const item = (name, language, fields = {}) => ({
  game: "pokemon",
  gameLabel: "Pokémon",
  kind: "sealed",
  name,
  language,
  price: 1000,
  ...fields,
});
const onePiece = (name, language, fields) => item(name, language, { game: "onepiece", gameLabel: "One Piece", ...fields });

const CAIXA_RD = item("Caixa de Booster - Megaevolução 6 - Reinado Delta", "Português", {
  slug: "pokemon-pt-br-caixa-de-booster-megaevolucao-6-reinado-delta-lacrado",
  format: "Booster Box",
  headline: "Booster Box Megaevolução 6 - Reinado Delta",
  price: 38950,
});
const COMBO_RD = item("Combo de Pacotes de Booster - Megaevolução 6 - Reinado Delta", "Português");
const UNITARIO_RD = item("Blister Unitário - Megaevolução 6 - Reinado Delta", "Português");
const TRIPLO_RD = item("Blister Triplo Megaevolução 6 - Reinado Delta - Spritzee", "Português");
const COMBO_30 = item("Combo de Pacotes - Celebração de 30 Anos", "Português");
const BOX_30_JP = item("Booster Box Coleção 30 Anos Japonesa", "Japonês");
const BOOSTER_30_JP = item("Booster coleção de 30 Anos Japonês", "Japonês");
const GEM_4 = item("(CHN) Caixa de Booster - GEM Pack Vol.4");
const GEM_7 = item("(CHN) Caixa de Booster - GEM Pack Vol.7");
const OP18 = onePiece("Booster One Piece OP18 The Dominance of God", "Inglês");
const OP18_BOX = onePiece("Booster Box One Piece OP18 The Dominance of God", "Inglês");
const ETB_30 = item("Coleção Treinador Avançado - Celebração de 30 Anos", "Inglês");

test("G613: a linha diz o que vem e o idioma, como no desenho S1", () => {
  assert.equal(boxLineOf(CAIXA_RD).line, "36 pacotes de booster · Português");
  assert.equal(boxLineOf(COMBO_RD).line, "18 pacotes de booster · Português");
  assert.equal(boxLineOf(OP18).line, "1 pacote com 12 cartas · Inglês");
  assert.equal(boxLineOf(BOOSTER_30_JP).line, "1 pacote com 6 cartas foil · Japonês");
  assert.equal(boxLineOf(UNITARIO_RD).line, "1 pacote com 6 cartas · Português");
  // A caixa chinesa não tem etiqueta: o idioma vem do nome.
  assert.equal(boxLineOf(GEM_4).line, "18 pacotes com 4 cartas foil · Chinês");
});

test("G613: sem o resumo no guia, a linha não aparece", () => {
  for (const s of [TRIPLO_RD, GEM_7, ETB_30]) {
    assert.deepEqual(boxLineOf(s), {}, s.name);
  }
});

test("G613: o resumo bate com o texto do que vem (mesma quantidade de pacotes)", () => {
  for (const s of [CAIXA_RD, COMBO_RD, COMBO_30, BOX_30_JP, GEM_4, OP18_BOX]) {
    const n = String(boxLineOf(s).packs);
    assert.match(contentsOf(s), new RegExp(`\\b${n} pacotes`), s.name);
    assert.ok(boxLineOf(s).line.startsWith(`${n} pacotes`), s.name);
  }
});

test("G615: só caixa e combo têm pacotes; pacote avulso, blister e ETB não", () => {
  assert.equal(boxLineOf(CAIXA_RD).packs, 36);
  assert.equal(boxLineOf(COMBO_RD).packs, 18);
  assert.equal(boxLineOf(COMBO_30).packs, 6);
  assert.equal(boxLineOf(BOX_30_JP).packs, 20);
  assert.equal(boxLineOf(OP18_BOX).packs, 24);
  for (const s of [OP18, BOOSTER_30_JP, UNITARIO_RD, TRIPLO_RD, ETB_30]) {
    assert.equal(boxLineOf(s).packs, undefined, s.name);
  }
});

test("G615: a linha do preço por pacote é só conta, sem kit e sem esgotado", () => {
  const view = ler("components/product/SealedDetailView.tsx");
  assert.match(view, /packs !== undefined && packs > 1 && !kit && !item\.soldOut \? \(/);
  assert.match(view, /brl\(Math\.round\(item\.price \/ packs\)\)/);
  assert.match(view, /cada pacote\s*\{cardPrice !== undefined \? " no Pix" : ""\}/);
  // R$ 389,50 / 36 = R$ 10,82, como no desenho S3.
  assert.equal(Math.round(CAIXA_RD.price / boxLineOf(CAIXA_RD).packs), 1082);
});

test("G613: a linha fica colada no nome, 14 px, branca, numa linha só", () => {
  const view = ler("components/product/SealedDetailView.tsx");
  const h1 = view.indexOf("</h1>");
  const line = view.indexOf("{boxLine && (", h1);
  assert.ok(h1 > 0 && line > h1 && line - h1 < 500);
  assert.match(view, /mt-1 truncate text-\[14px\] leading-5 font-semibold text-white/);
  const page = ler("app/selado/[slug]/page.tsx");
  assert.match(page, /boxLine=\{boxLine\}/);
  assert.match(page, /packs=\{packs\}/);
});

test("G619: a caixa Reinado Delta em português tem o título da busca", () => {
  assert.equal(sealedPageTitle(CAIXA_RD), "Booster Box Reinado Delta (ME06) PT-BR · 36 pacotes");
  // Com o " — Collecta" do layout, cabe em 65.
  assert.ok(`${sealedPageTitle(CAIXA_RD)} — Collecta`.length <= 65);
});

test("G619: os outros produtos mantêm o título de antes", () => {
  const combo = { ...COMBO_RD, format: "Combo", headline: "Combo de Pacotes Reinado Delta" };
  assert.equal(sealedPageTitle(combo), "Combo de Pacotes Reinado Delta · Pokémon");
  const op18 = { ...OP18_BOX, format: "Booster Box", headline: "Booster Box OP18" };
  assert.equal(sealedPageTitle(op18), "Booster Box OP18 · One Piece");
  const semCabecalho = { ...GEM_4, format: "Booster Box" };
  assert.equal(sealedPageTitle(semCabecalho), `${GEM_4.name} · Pokémon`);
  // Mesma caixa em outro idioma: sem "PT-BR".
  const ingles = { ...CAIXA_RD, language: "Inglês" };
  assert.equal(sealedPageTitle(ingles), "Booster Box Megaevolução 6 - Reinado Delta · Pokémon");
});

test("G619: a home leva à caixa só com ela em estoque", () => {
  const home = ler("app/page.tsx");
  assert.match(home, /pokemon-pt-br-caixa-de-booster-megaevolucao-6-reinado-delta-lacrado/);
  assert.match(home, /s\.slug === HOME_BOX && !s\.soldOut/);
  assert.match(home, /booster box Reinado Delta em português, com 36 pacotes/);
});

test("G622: a prateleira de booster box fala de português e 36 pacotes", () => {
  const shelf = SEALED_SHELVES.find((s) => s.slug === "booster-box");
  assert.equal(shelf.title, "Booster Box Pokémon em português (36 pacotes): caixas lacradas e preços");
});

// Proposta 2 do #273 (Lead 14/12): o COMPRAR AGORA não sai da 1ª tela no celular.
test("#273: no celular, só caixa e combo têm a linha do que vem embaixo do nome", () => {
  const view = ler("components/product/SealedDetailView.tsx");
  assert.match(view, /const boxLineFirst = \(packs \?\? 0\) > 1 \|\| item\.soldOut;/);
  assert.match(view, /font-semibold text-white \$\{boxLineFirst \? "" : "max-lg:hidden"\}/);
  // O preço por pacote embaixo do nome só no computador.
  assert.match(view, /\{perPack && <p className="text-\[14px\] leading-5 text-muted max-lg:hidden">\{perPack\}<\/p>\}/);
});

test("#273: no celular, as linhas ficam logo embaixo do COMPRAR AGORA, antes da caixa Entrega", () => {
  const view = ler("components/product/SealedDetailView.tsx");
  const comprar = view.indexOf("COMPRAR AGORA\n");
  const bloco = view.indexOf('<div className="mt-3 lg:hidden">');
  assert.ok(comprar > 0 && bloco > comprar && bloco - comprar < 700);
  const trecho = view.slice(bloco, view.indexOf("</div>", bloco));
  assert.match(trecho, /boxLine && !boxLineFirst/);
  assert.match(trecho, /\{perPack && <p className="text-\[14px\] leading-5 text-muted">\{perPack\}<\/p>\}/);
  // A caixa Entrega (FreeShippingNote) fica com order-1, então desce para depois do bloco.
  assert.match(view, /<div className="max-lg:order-1 max-lg:mt-2">\s*<FreeShippingNote/);
});

test("#273: a faixa rosa do frete grátis cai para 13 px abaixo de 380 px (a escura, para 12: lote 196)", () => {
  const faixa = ler("components/product/FreeShippingLine.tsx");
  assert.equal(faixa.match(/text-\[15px\] font-bold leading-tight max-\[379px\]:text-\[13px\]/g)?.length, 1);
});
