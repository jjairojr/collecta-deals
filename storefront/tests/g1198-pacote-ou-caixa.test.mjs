import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1198 (design.md, 15ª volta), só o OP18: o pacote avulso e a caixa pareciam a mesma coisa.
// O título do pacote diz "(1 pacote)", a descrição diz o que vem, e uma linha abaixo do preço
// leva do pacote à caixa e da caixa ao pacote. O Radiance fica fora até o Jairo dar o idioma.
// Preços do catálogo de teste (recorte do lote 168a); nenhum preço muda.
const catalogo = JSON.parse(readFileSync(new URL("./catalogo-168a.json", import.meta.url), "utf8"));
process.env.STOREFRONT_API = "https://teste.invalid";
process.env.STOREFRONT_TOKEN = "teste";
globalThis.fetch = async (url) =>
  new URL(String(url)).pathname === "/api/storefront"
    ? new Response(JSON.stringify(catalogo), { headers: { "content-type": "application/json" } })
    : new Response("", { status: 404 });

const { sealedProductTitle, TITLE_MAX } = await import("../lib/titles.ts");
const { collectionOf, contentsOf, packOrBox, packOrBoxLink, packWords } = await import("../lib/sealed-guide.ts");
const { loadCatalog } = await import("../lib/catalog.ts");
const { brl } = await import("../lib/format.ts");
const lido = await loadCatalog();
const selados = [...lido.sealed, ...lido.soldOut.sealed];
const selado = (slug) => selados.find((s) => s.slug === slug);
const titulo = (s) => sealedProductTitle(s).absolute;

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "").replace(/\{\s*\}/g, "");

const PACOTE = "onepiece-booster-one-piece-op18-the-dominance-of-god";
const CAIXA = "onepiece-booster-box-one-piece-op18-the-dominance-of-god";
const CASE = "onepiece-case-op18";
const DP13 = "onepiece-case-double-pack-op18";
const linha = (l) => (l ? `${l.lead} ${l.name}, ${brl(l.price)} no Pix ›` : null);

test("título: o pacote OP18 diz (1 pacote) e fica no molde da caixa (G1221); case e DP-13 iguais", () => {
  // O jogo fica no nome. Inteiro passa de 60 (65), e o subtítulo sai, como na caixa.
  assert.equal(titulo(selado(PACOTE)), "Booster One Piece OP18 (1 pacote) | Collecta");
  assert.ok(titulo(selado(PACOTE)).length <= TITLE_MAX);
  assert.equal(titulo(selado(CAIXA)), "Booster Box One Piece OP18 (24 pacotes) | Collecta");
  assert.equal(titulo(selado(CASE)), "Case OP18 · One Piece | Collecta");
  assert.equal(titulo(selado(DP13)), "ONE PIECE OP 18 THE DOMINANCE OF GOD DOUBLE PACK (DP-13) | Collecta");
  // Só o pacote e a caixa do OP18 entram na regra.
  assert.deepEqual(
    selados.filter((s) => packOrBox(s)).map((s) => [s.slug, packOrBox(s)]).sort(),
    [
      [CAIXA, "box"],
      [PACOTE, "pack"],
    ],
  );
});

test("só o OP18: outro booster de 1 pacote e o Radiance ficam como estão", () => {
  // O 30 JP também é "1 pacote" no O que vem, e o título dele não muda (G1197).
  const jp = selados.find((s) => s.game === "pokemon" && /^1 pacote\b/.test(contentsOf(s) ?? "") && /^booster\b/i.test(s.name));
  assert.ok(jp, "o catálogo de teste tem um booster Pokémon de 1 pacote");
  assert.equal(packOrBox(jp), undefined);
  assert.ok(!titulo(jp).includes("(1 pacote)"), titulo(jp));
  // Inventado: o Radiance não está em SEALED_COLLECTIONS, sem link, sem idioma, sem "(1 pacote)".
  const radiance = { game: "riftbound", gameLabel: "Riftbound", name: "Booster Riftbound Radiance", slug: "riftbound-booster-radiance", price: 3000 };
  const caixaRadiance = { ...radiance, name: "Booster Box Riftbound Radiance", slug: "riftbound-booster-box-radiance", price: 70000 };
  assert.equal(collectionOf(radiance), undefined);
  assert.equal(packOrBox(radiance), undefined);
  assert.equal(packOrBoxLink(radiance, [radiance, caixaRadiance]), undefined);
  assert.ok(!titulo(radiance).includes("(1 pacote)"), titulo(radiance));
  // O OP18 em japonês tem outro número de cartas por pacote: sem fonte, fica fora.
  assert.equal(packOrBox({ ...selado(PACOTE), language: "Japonês" }), undefined);
});

test("descrição: 1 pacote com 12 cartas; caixa lacrada com 24 pacotes (288 cartas)", () => {
  assert.equal(packWords(selado(PACOTE)), "1 pacote com 12 cartas");
  assert.equal(packWords(selado(CAIXA)), "caixa lacrada com 24 pacotes (288 cartas)");
  assert.equal(packWords(selado(CASE)), undefined);
  assert.equal(packWords(selado(DP13)), undefined);
  // Os números vêm do O que vem da Bandai, não de outro lugar.
  assert.match(contentsOf(selado(PACOTE)), /^1 pacote com 12 cartas\./);
  assert.match(contentsOf(selado(CAIXA)), /^24 pacotes com 12 cartas cada, 288 no total\./);
  const page = code(read("app/selado/[slug]/page.tsx"));
  assert.ok(page.includes('lacrado na Collecta: ${packWords(item) ?? item.format ?? "produto selado"} de ${item.gameLabel}'));
  // Preço e KEPT_UNTIL_168B iguais.
  assert.ok(page.includes('KEPT_UNTIL_168B.has(item.slug) ? `, por ${brl(item.price)}` : ""'));
  assert.ok(page.includes('KEPT_UNTIL_168B.has(item.slug) ? ` Último preço ${brl(item.price)}.` : ""'));
});

test("a linha: do pacote à caixa e da caixa ao pacote, com o preço do catálogo", () => {
  const pacote = selado(PACOTE);
  const caixa = selado(CAIXA);
  const paraCaixa = packOrBoxLink(pacote, lido.sealed);
  assert.equal(linha(paraCaixa), `Quer a caixa? Booster Box OP18, 24 pacotes, ${brl(caixa.price)} no Pix ›`);
  assert.equal(paraCaixa.href, `/selado/${CAIXA}`);
  const paraPacote = packOrBoxLink(caixa, lido.sealed);
  assert.equal(linha(paraPacote), `Só 1 pacote? Booster OP18, ${brl(pacote.price)} no Pix ›`);
  assert.equal(paraPacote.href, `/selado/${PACOTE}`);
  // O preço é o do Pix, não o do cartão.
  assert.ok(caixa.cardPrice > caixa.price && paraCaixa.price === caixa.price);
  // Com o preço de hoje no catálogo de teste, o texto do Designer.
  assert.equal(linha(paraCaixa), "Quer a caixa? Booster Box OP18, 24 pacotes, R$ 800,00 no Pix ›");
  assert.equal(linha(paraPacote), "Só 1 pacote? Booster OP18, R$ 35,00 no Pix ›");
});

test("a linha só aparece com os dois à venda; case e DP-13 não ganham linha", () => {
  const pacote = selado(PACOTE);
  const caixa = selado(CAIXA);
  const semCaixa = lido.sealed.map((s) => (s.slug === CAIXA ? { ...s, soldOut: true } : s));
  assert.equal(packOrBoxLink(pacote, semCaixa), undefined);
  assert.equal(packOrBoxLink(pacote, lido.sealed.filter((s) => s.slug !== CAIXA)), undefined);
  const semPacote = lido.sealed.map((s) => (s.slug === PACOTE ? { ...s, soldOut: true } : s));
  assert.equal(packOrBoxLink(caixa, semPacote), undefined);
  assert.equal(packOrBoxLink({ ...pacote, soldOut: true }, lido.sealed), undefined);
  assert.equal(packOrBoxLink(selado(CASE), lido.sealed), undefined);
  assert.equal(packOrBoxLink(selado(DP13), lido.sealed), undefined);
});

test("a página passa a linha e a mostra logo abaixo do COMPRAR AGORA, não acima dos botões", () => {
  const page = code(read("app/selado/[slug]/page.tsx"));
  assert.match(page, /otherPack=\{packOrBoxLink\(item, sealed\)\}/);
  const view = code(read("components/product/SealedDetailView.tsx"));
  // texto, preço e link iguais; sem order no celular, para ficar colada no botão
  assert.match(
    view,
    /\{otherPack && \(\s*<p className="mt-3 text-sm text-muted">\s*\{otherPack\.lead\}\{" "\}\s*<Link href=\{otherPack\.href\} className="relative pt-2 pb-\[18px\] text-white underline underline-offset-2">\s*\{otherPack\.name\}, <strong>\{brl\(otherPack\.price\)\}<\/strong> no Pix ›\s*<\/Link>\s*<\/p>\s*\)\}/,
  );
  assert.equal(view.split("{otherPack && (").length, 2, "uma linha só");
  // 16ª volta do Designer (msg 20723): a 320, acima dos botões a linha tira o ADICIONAR do OP18 da 1ª tela
  const preco = view.indexOf("{brl(price)}");
  const faixa = view.indexOf('offer.kind !== "none" && (');
  const adicionar = view.indexOf('aria-label={preorder ? "Garantir pré-venda" : "Adicionar ao carrinho"}');
  const comprar = view.indexOf('aria-label="Comprar agora e ir para o checkout"');
  const fimDoBotao = view.indexOf("</button>", comprar);
  const aqui = view.indexOf("{otherPack && (");
  const specs = view.indexOf("item.specs.map");
  assert.ok(preco > 0 && faixa > preco && adicionar > faixa && comprar > adicionar, "preço, faixa, ADICIONAR, COMPRAR AGORA");
  assert.ok(aqui > fimDoBotao && fimDoBotao > comprar, "a linha vem depois do COMPRAR AGORA");
  assert.ok(specs > aqui, "e antes das especificações, ainda na caixa de compra");
  // entre o fim do COMPRAR AGORA e a linha, só a linha de devolução da G1319 (colada no botão)
  assert.match(
    view.slice(fimDoBotao, aqui),
    /^<\/button>\s*<ReturnLine sealed=\{sealed\} className="mt-2\.5" \/>\s*$/,
  );
});
