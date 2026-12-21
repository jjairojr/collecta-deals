import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("G866: o acessório termina com Mais acessórios, até 4 com estoque, a mesma categoria primeiro", () => {
  const page = read("app/acessorio/[slug]/page.tsx");
  assert.match(page, /const \[\{ freeShippingMinBRL, accessories \}, reviews\] = await Promise\.all\(\[loadCatalog\(\)/);
  assert.match(page, /const others = moreAccessories\(item, accessories\);/);
  // Sem o próprio item, sem esgotado; mesma categoria primeiro e corte em 4.
  assert.match(page, /accessories\.filter\(\(a\) => a\.slug !== item\.slug && !a\.soldOut\)/);
  assert.match(page, /ACCESSORY_CATEGORIES\.find\(\(c\) => c\.match\.test\(item\.name\)\)/);
  assert.match(page, /\[\.\.\.same, \.\.\.others\.filter\(\(a\) => !same\.includes\(a\)\)\]\.slice\(0, 4\)/);
  // Os textos do Designer, sem acento nas letras pixel.
  assert.ok(page.includes('title="Mais acessórios"'));
  assert.ok(page.includes('eyebrow="PROTEJA SUA COLECAO"'));
  assert.ok(page.includes('action={{ label: "VER ACESSORIOS ›", href: "/acessorios" }}'));
  assert.ok(page.includes('<SealedGrid list={others} listId="acessorio_mais" listName="Mais acessórios" />'));
  // Sem outro com estoque, a seção não sai; nada de lista vazia.
  assert.match(page, /\{others\.length > 0 && \(\s*<section className="mt-10">/);
  // O Container sai sempre; só as avaliações seguem condicionais.
  assert.match(page, /<Container className="pb-6">\s*\{reviews && <ProductReviewsSection reviews=\{reviews\} card=\{false\} \/>\}/);
  assert.doesNotMatch(page, /\{reviews && \(\s*<Container/);
});

test("G866: a regra de ordem, com dados de exemplo", () => {
  const cats = [{ match: /sleeve|shield/i }, { match: /deck box/i }];
  const pick = (item, list) => {
    const others = list.filter((a) => a.slug !== item.slug && !a.soldOut);
    const category = cats.find((c) => c.match.test(item.name));
    const same = category ? others.filter((a) => category.match.test(a.name)) : [];
    return [...same, ...others.filter((a) => !same.includes(a))].slice(0, 4).map((a) => a.slug);
  };
  const list = [
    { slug: "box-1", name: "Deck Box A" },
    { slug: "sl-1", name: "Sleeve Azul" },
    { slug: "eu", name: "Gem Shield" },
    { slug: "box-2", name: "Deck Box B" },
    { slug: "sl-2", name: "Shield Preto", soldOut: true },
    { slug: "sl-3", name: "Sleeve Verde" },
  ];
  assert.deepEqual(pick({ slug: "eu", name: "Gem Shield" }, list), ["sl-1", "sl-3", "box-1", "box-2"]);
  assert.deepEqual(pick({ slug: "eu", name: "Gem Shield" }, [{ slug: "eu", name: "Gem Shield" }]), []);
});

test("G884: no /carrinho do celular somem a faixa e o menu; o topo com busca e carrinho fica", () => {
  const top = read("components/chrome/ShopTop.tsx");
  assert.match(top, /const hide = path === "\/carrinho" \? "max-lg:hidden" : undefined;/);
  assert.match(top, /<div className=\{hide\}>\{strip\}<\/div>\s*\{children\}\s*<div className=\{hide\}>\{menu\}<\/div>/);
  // O checkout e o pedido seguem só com a marca (G434).
  assert.match(top, /if \(path === "\/checkout" \|\| path\.startsWith\("\/pedido\/"\)\) return <CheckoutHeader \/>;/);
  const layout = read("app/layout.tsx");
  const shop = layout.slice(layout.indexOf("<ShopTop"), layout.indexOf("</ShopTop>"));
  assert.match(shop, /strip=\{\s*<DeadlineBar conflicts=\{conflicts\}>/);
  assert.ok(shop.includes("menu={<TabBar games={games} showAccessories={showAccessories} />}"));
  // O Header fica fora do embrulho: a marca, a busca e o carrinho continuam no /carrinho.
  assert.match(shop, />\s*<Header \/>\s*$/);
});

test("G884: o carrinho com item começa 16 px mais alto no celular", () => {
  const view = read("components/cart/CartView.tsx");
  assert.ok(view.includes('<Container narrow className="pt-5 pb-9 sm:py-9">\n      <h1 className="font-display text-4xl font-bold leading-none text-white sm:text-[52px]">'));
});
