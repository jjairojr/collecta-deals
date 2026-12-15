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
