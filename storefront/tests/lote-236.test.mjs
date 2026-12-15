import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 236 (G740, G739, G745): nas listas de selados, no celular, o preço do 1º produto cabe na
// 1ª tela. Só abaixo de 640 px.
const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("236.1: em /selado o texto segue no código uma vez só, e no celular vai para depois dos cards", () => {
  const pagina = le("app/selado/page.tsx");
  assert.equal(pagina.split("<CategoryIntro>").length, 2);
  assert.match(pagina, /<div className="max-sm:flex max-sm:flex-col">\s*<div className="max-sm:order-last">\s*<CategoryIntro>/);
  assert.match(
    pagina,
    /booster box, ETB, blister, boxes de coleção e decks de card games com lacre original de fábrica, conferidos\s+antes do envio\. Pix ou cartão, envio para todo o Brasil ou retirada na loja em Goiânia\./,
  );
  // PRESENTE POKEMON continua o primeiro atalho.
  const atalhos = pagina.slice(pagina.indexOf("const shortcuts"), pagina.indexOf("return (", pagina.indexOf("const shortcuts")));
  assert.ok(atalhos.indexOf("PRESENTE POKEMON") < atalhos.indexOf("sealedShortcuts(sealed)"));
});

test("236.1: o topo curto vale nas duas páginas de lista, e só no celular", () => {
  for (const f of ["app/selado/page.tsx", "app/selado/[slug]/page.tsx"]) {
    assert.match(le(f), /<Container className="py-9 max-sm:pt-4">/, f);
    assert.match(le(f), /heading="h1"\s+tight/, f);
  }
  const cabeca = le("components/ui/SectionHead.tsx");
  assert.match(cabeca, /tight = false,/);
  assert.match(cabeca, /\$\{tight \? "max-sm:mb-3" : ""\}/);
  const ordem = le("components/sealed/SortableSealedGrid.tsx");
  assert.match(ordem, /<span className="sm:hidden">Relevantes<\/span>\s*<span className="max-sm:hidden">Mais relevantes<\/span>/);
});

test("236.3: one-piece e /graduadas levam para a lista certa, e nenhum deles está no sitemap", async () => {
  const { default: config } = await import("../next.config.mjs");
  const regras = Object.fromEntries((await config.redirects()).map((r) => [r.source, r]));
  assert.deepEqual(regras["/selado/one-piece"], { source: "/selado/one-piece", destination: "/selado/onepiece", permanent: true });
  assert.deepEqual(regras["/singles/one-piece"], { source: "/singles/one-piece", destination: "/singles/onepiece", permanent: true });
  // Temporário: um dia pode existir a página geral de graduadas.
  assert.deepEqual(regras["/graduadas"], { source: "/graduadas", destination: "/graduadas/pokemon", permanent: false });
  const mapa = le("app/sitemap.ts");
  assert.doesNotMatch(mapa, /one-piece"|\/graduadas["`]/);
});

test("236.2: o card em linha é desligado por padrão e só a lista de /selado liga", () => {
  const card = le("components/SealedCard.tsx");
  const grade = le("components/SealedGrid.tsx");
  assert.match(card, /row = false,/);
  assert.match(grade, /row = false,/);
  // Tudo o que o card em linha muda é do celular.
  const extras = [...card.matchAll(/\$\{row \? "([^"]+)"/g)].map((m) => m[1]);
  assert.equal(extras.length, 5);
  for (const extra of extras) {
    assert.ok(extra.split(" ").every((c) => c.startsWith("max-sm:") || c.startsWith("max-[359px]:")), extra);
  }
  // De 640 px para cima a foto baixa no tamanho de hoje.
  const hoje = le("components/ui/ArtPlaceholder.tsx").match(/sizes = "(.+), 45vw"/)[1];
  assert.ok(card.includes(`sizes={row ? "${hoje}, 124px" : undefined}`));
  assert.match(grade, /\$\{row \? "grid-cols-1 gap-3\.5 sm:gap-4" : "grid-cols-2 gap-4"\} sm:grid-cols-3 lg:grid-cols-4 lg:gap-5/);
  assert.match(le("components/sealed/SortableSealedGrid.tsx"), /<SealedGrid [^>]* row \/>/);
  for (const f of [
    "app/page.tsx",
    "app/cartinhas-pokemon/page.tsx",
    "app/guia/[slug]/page.tsx",
    "app/acessorios/page.tsx",
    "app/acessorios/[categoria]/page.tsx",
    "app/selado/[slug]/page.tsx",
    "app/selado/[slug]/[colecao]/page.tsx",
    "components/search/Results.tsx",
    "components/search/InStockNow.tsx",
    "components/hub/GameHubPage.tsx",
  ]) {
    assert.doesNotMatch(le(f), /<Sealed(Card|Grid)[^>]*\srow[\s/]/, f);
  }
});
