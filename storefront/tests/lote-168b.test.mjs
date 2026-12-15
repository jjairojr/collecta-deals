import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// Lote 168b (G553 motivos 1 a 3, decisão do CEO do Kit 6 de 13/12 ~16h55, G571 e G572).
// O catálogo é o recorte público do lote 168a (booster 30 JP com 554 no estoque, R$ 55,90
// no Pix e R$ 61,49 no cartão), sem dado de cliente.
const API = "https://collecta-deals-production.up.railway.app";
process.env.STOREFRONT_API = API;
process.env.STOREFRONT_TOKEN = "teste";

const BOOSTER = "pokemon-30th-booster-jp";
const KIT = "kit-6-boosters-pokemon-30th-celebration-jp";

const catalogo = readFileSync(new URL("./catalogo-168a.json", import.meta.url), "utf8");
globalThis.fetch = async (url) => {
  const u = new URL(String(url));
  if (u.pathname === "/api/storefront") {
    return new Response(catalogo, { headers: { "content-type": "application/json" } });
  }
  return new Response("", { status: 404 });
};

const NAVIGATION = `data:text/javascript,${encodeURIComponent(`
  export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} });
  export const usePathname = () => "/";
  export const useSearchParams = () => new URLSearchParams();
  export const useParams = () => ({});
  export const notFound = () => { throw new Error("NEXT_NOT_FOUND"); };
  export const redirect = (to) => { throw new Error("NEXT_REDIRECT " + to); };
  export const permanentRedirect = redirect;
`)}`;
const IMAGE = `data:text/javascript,${encodeURIComponent(
  'export default function Image(p) { return globalThis.__h168b("img", { src: typeof p.src === "string" ? p.src : "", alt: p.alt }); }' +
    " export function getImageProps(p) { return { props: { src: p.src, alt: p.alt } }; }",
)}`;
globalThis.__h168b = (await import("react")).createElement;

registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "next/navigation") {
      return { url: NAVIGATION, shortCircuit: true };
    }
    if (spec === "next/image") {
      return { url: IMAGE, shortCircuit: true };
    }
    if (spec === "next/link" || spec === "next/headers") {
      return next(`${spec}.js`, ctx);
    }
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (!url.endsWith(".tsx")) {
      return next(url, ctx);
    }
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement } = await import("react");
const { CartProvider } = await import("../lib/cart.tsx");
const { loadCatalog } = await import("../lib/catalog.ts");
const { brl } = await import("../lib/format.ts");
const { searchCatalog } = await import("../lib/search.ts");
const site = await import("../lib/site-pages.ts");
const { boxLineOf, contentsOf } = await import("../lib/sealed-guide.ts");
const pagina = await import("../app/selado/[slug]/page.tsx");
const { default: sitemap } = await import("../app/sitemap.ts");

const ler = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const texto = (html) => html.replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
const meta = (slug) => pagina.generateMetadata({ params: Promise.resolve({ slug }) });
async function render(slug) {
  const el = await pagina.default({ params: Promise.resolve({ slug }), searchParams: Promise.resolve({}) });
  return renderToStaticMarkup(createElement(CartProvider, null, el));
}
function jsonLd(html) {
  return [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].map((m) => JSON.parse(m[1]));
}

const { sealed } = await loadCatalog();
const booster = sealed.find((s) => s.slug === BOOSTER);
const kitPage = await render(KIT);
const boosterPage = await render(BOOSTER);

test("o kit é sempre 6 vezes o booster, no Pix e no cartão, a qualquer preço", () => {
  const pack = site.sitePack(KIT);
  assert.equal(pack.units, 6);
  assert.equal(pack.base, BOOSTER);
  for (const [pix, card] of [
    [booster.price, booster.cardPrice],
    [12345, 13580],
    [1, undefined],
  ]) {
    const kit = site.packAsSealed(pack, { ...booster, price: pix, cardPrice: card, qty: 60 });
    assert.equal(kit.price, pix * 6);
    assert.equal(kit.cardPrice, card === undefined ? undefined : card * 6);
    assert.equal(kit.qty, 10);
  }
  // Na página: R$ 335,40 no Pix e R$ 368,94 no cartão, saídos do booster.
  const t = texto(kitPage);
  assert.ok(t.includes(brl(booster.price * 6)), brl(booster.price * 6));
  assert.ok(t.includes(brl(booster.cardPrice * 6)), brl(booster.cardPrice * 6));
  assert.match(t, new RegExp(`6 x ${brl(booster.price).replace(/[$.]/g, "\\$&")} no Pix, o preço do booster avulso`));
  const offer = jsonLd(kitPage).find((j) => j["@type"] === "Product").offers;
  assert.equal(JSON.stringify(offer).includes(`"${((booster.price * 6) / 100).toFixed(2)}"`), true, JSON.stringify(offer));
});

test("nenhum preço digitado: o kit não usa os kits do painel nem tem preço próprio", () => {
  const src = ler("lib/site-pages.ts");
  assert.doesNotMatch(src.replace(/\/\/.*$/gm, ""), /R\$|\d+,\d{2}\b|\bprice:\s*\d/);
  for (const p of site.SITE_PACKS) {
    assert.deepEqual(Object.keys(p).filter((k) => /price|preco|valor/i.test(k)), [], p.slug);
  }
  const kit = site.packAsSealed(site.sitePack(KIT), { ...booster, qty: 60, kits: [{ units: 6, price: 1 }], wasPrice: 9999, promo: "x" });
  assert.equal(kit.kits, undefined);
  assert.equal(kit.wasPrice, undefined);
  assert.equal(kit.promo, undefined);
  // A página do kit não tem preço riscado, promoção nem os botões de kit do painel.
  assert.doesNotMatch(kitPage, /line-through/);
  assert.doesNotMatch(kitPage, /KIT \d+ UNIDADES/);
  // O carrinho recebe o booster, 6 unidades por kit.
  assert.match(ler("components/product/SealedDetailView.tsx"), /const added = put\(line, qty \* units\);/);
});

test("com menos de 6 no estoque o kit fica esgotado, fora da busca e do sitemap", async () => {
  const pack = site.sitePack(KIT);
  for (const [qty, kits] of [[0, 0], [5, 0], [6, 1], [11, 1], [12, 2], [554, 92]]) {
    assert.equal(site.packStock(pack, qty), kits, String(qty));
    const kit = site.packAsSealed(pack, { ...booster, qty });
    assert.equal(kit.soldOut, kits === 0, String(qty));
    const comKit = site.withSitePages({ sealed: [{ ...booster, qty }] }).sealed.some((s) => s.slug === KIT);
    assert.equal(comKit, kits > 0, String(qty));
  }
  assert.equal(site.packAsSealed(pack, { ...booster, qty: 600, soldOut: true }).soldOut, true);
  const urls = (await sitemap()).map((u) => u.url);
  assert.ok(urls.some((u) => u.endsWith(`/selado/${KIT}`)), "com estoque, o kit entra no sitemap");
  // A página esgotada não oferece o carrinho.
  const src = ler("components/product/SealedDetailView.tsx");
  assert.match(src, /const soldOut = item\.soldOut \|\| \(pack !== undefined && packStock\(pack, item\.stockLeft\) === 0\);/);
});

test("frete: a frase única, sem número de boosters, no kit e no booster", () => {
  for (const [nome, html] of [["kit", kitPage], ["booster", boosterPage]]) {
    // O resumo embaixo do nome ("6 pacotes de 6 cartas foil") é outro parágrafo e não tem ponto
    // final: sai da conta só ele, inteiro, para não grudar na frase do frete.
    const linha = nome === "kit" ? site.sitePack(KIT).boxLine : boxLineOf(booster).line;
    assert.doesNotMatch(linha, /frete|gr[áa]tis/i, nome);
    assert.equal(texto(html).split(linha).length - 1, 2, `${nome}: a linha aparece no nome e embaixo do botão`);
    const t = texto(html).replaceAll(linha, ".");
    assert.ok(t.includes("Frete grátis a partir de R$\u00a0300 (valor no Pix)") || t.includes("Frete grátis na opção mais barata"), nome);
    for (const frase of t.split(/(?<=[.!?])\s/).filter((f) => /frete/i.test(f))) {
      assert.doesNotMatch(frase, /\d+\s*(boosters?|pacotes?|unidades)/i, `${nome}: ${frase}`);
    }
  }
});

test("G613 no Kit 6: a linha do que vem é a do kit, nunca a do pacote avulso", async () => {
  const { default: SealedDetailView } = await import("../components/product/SealedDetailView.tsx");
  const { loadSealedDetail } = await import("../lib/catalog.ts");
  const { item } = await loadSealedDetail(BOOSTER);
  const pack = site.sitePack(KIT);
  const avulso = boxLineOf(booster).line;
  assert.match(avulso, /^1 pacote com 6 cartas foil/);
  assert.equal(pack.boxLine, `${pack.units} pacotes de 6 cartas foil · Japonês`);
  const t = texto(kitPage);
  assert.ok(t.includes(pack.boxLine));
  assert.ok(!t.includes(avulso), "o kit não diz 1 pacote");
  assert.ok(texto(boosterPage).includes(avulso), "o avulso continua dizendo 1 pacote");
  // Quem explica o preço no kit é "6 x R$ … no Pix, o preço do booster avulso": sem a conta da caixa.
  assert.doesNotMatch(t, /cada pacote/);
  // Com 5 boosters o kit está esgotado: não há botão para empurrar, então a linha fica no nome também no celular.
  const ver = (stockLeft) =>
    renderToStaticMarkup(
      createElement(CartProvider, null, createElement(SealedDetailView, {
        item: { ...item, stockLeft }, title: pack.name, boxLine: pack.boxLine, pack: { units: pack.units, slug: pack.slug },
      })),
    );
  const linhas = (html) => [...html.matchAll(/<p class="([^"]*)">([^<]*)<\/p>/g)].filter((m) => m[2] === pack.boxLine).map((m) => m[1]);
  assert.equal(linhas(ver(5)).length, 1);
  assert.doesNotMatch(linhas(ver(5))[0], /max-lg:hidden/);
  assert.equal(linhas(ver(6)).length, 2);
  assert.match(linhas(ver(6))[0], /max-lg:hidden/);
});

test("Kit 6, O QUE VEM: a caixa fala dos 6 pacotes; a do booster avulso não muda", async () => {
  const quadro = (html) => texto(html.slice(html.indexOf(">O QUE VEM<") + 1).split("</p>")[0]);
  const pack = site.sitePack(KIT);
  assert.ok(quadro(kitPage).includes(pack.contents), quadro(kitPage));
  assert.match(pack.contents, /^6 pacotes com 6 cartas cada, 36 no total, todas foil\./);
  assert.equal(pack.units * 6, 36);
  assert.match(pack.contents, /Cada pacote tem 1 Energia Básica garantida\. A coleção tem 30 tipos de Pikachu foil\./);
  assert.ok(quadro(boosterPage).includes(contentsOf(booster)));
  assert.match(contentsOf(booster), /^1 pacote com 6 cartas/);
  // Nem na tela, nem no título, na descrição ou no que vai ao Google: o kit não diz 1 pacote.
  for (const t of [kitPage, JSON.stringify(await meta(KIT))]) {
    assert.doesNotMatch(t, /\b1 (pacote|booster)\b|\bum (pacote|booster)\b/i);
  }
  assert.match(boosterPage, /1 pacote com 6 cartas/);
});

test("Kit 6, perguntas: quanto custa e o que vem são do kit, com 6 vezes o preço do booster", async () => {
  const { productFaq } = await import("../lib/sealed-faq.ts");
  const pack = site.sitePack(KIT);
  const faq = (html) => texto(html.slice(html.indexOf("Perguntas frequentes")));
  const t = faq(kitPage);
  assert.ok(t.includes(`Quanto custa o ${pack.name}?`), t);
  assert.ok(t.includes(`${pack.name}: ${brl(booster.price * 6)} no Pix (${brl(booster.cardPrice * 6)} no cartão), na Collecta.`), t);
  assert.ok(t.includes(`O que vem no ${pack.name}?`), t);
  assert.ok(t.includes(pack.contents), t);
  // Nada do avulso nas perguntas do kit: nem o preço, nem o nome, nem o texto do pacote.
  for (const avulso of [brl(booster.price), brl(booster.cardPrice), booster.name, contentsOf(booster)]) {
    assert.ok(!t.includes(avulso), avulso);
  }
  // O preço acompanha o booster, e o kit esgotado não responde preço.
  const de = (item) => productFaq(site.packAsSealed(pack, item), undefined, 0, pack.contents);
  assert.equal(de({ ...booster, price: 1000, cardPrice: 1100 })[0].a, `${pack.name}: ${brl(6000)} no Pix (${brl(6600)} no cartão), na Collecta.`);
  assert.ok(!de({ ...booster, qty: 5 }).some((f) => f.q.startsWith("Quanto custa")));
  // A página do booster avulso segue igual.
  const b = faq(boosterPage);
  assert.ok(b.includes(`${booster.name}: ${brl(booster.price)} no Pix (${brl(booster.cardPrice)} no cartão), na Collecta.`), b);
  assert.ok(b.includes(contentsOf(booster)));
});

test("título, H1, descrição e ficha com 30th Celebration (M6a) e Celebração de 30 Anos, sem preço", async () => {
  for (const slug of [BOOSTER, KIT]) {
    const m = await meta(slug);
    const page = site.SITE_PAGES[slug] ?? site.sitePack(slug);
    assert.equal(m.title, page.name);
    assert.match(m.title, /30th Celebration \(M6a\)/);
    assert.match(m.description, /Celebração de 30 Anos/);
    assert.doesNotMatch(m.description, /R\$|\d+,\d{2}/);
    assert.equal(m.alternates.canonical, `/selado/${slug}`);
    const html = slug === KIT ? kitPage : boosterPage;
    assert.match(html, new RegExp(`<h1[^>]*>${page.name.replace(/[()]/g, "\\$&")}</h1>`));
    for (const chave of ["EDICAO", "IDIOMA", "CARTAS POR PACOTE"]) {
      assert.ok(texto(html).includes(chave), `${slug}: ${chave}`);
    }
    const produto = jsonLd(html).find((j) => j["@type"] === "Product");
    assert.equal(produto.name, page.name);
    // A coleção do kit é a do booster (30th Celebration JP), não a de outro produto com 30th no nome.
    assert.deepEqual(produto.additionalProperty.find((p) => p.name === "Coleção")?.value, "Coleção de 30 anos (japonês)");
    assert.doesNotMatch(produto.description, /chin[eê]s/i);
    assert.doesNotMatch(produto.description, /R\$/);
  }
  // A ficha não tem acento (fonte pixel) nem travessão.
  for (const p of [...Object.values(site.SITE_PAGES), ...site.SITE_PACKS]) {
    assert.deepEqual(Object.keys(p.specs).filter((k) => /[^\x20-\x7e]/.test(k)), []);
    assert.doesNotMatch(JSON.stringify(p), /\u2014|\u2013/);
  }
});

test("links: o booster leva ao kit, os dois voltam para Celebração e Japonês", () => {
  const href = (html) => [...html.matchAll(/<nav aria-label="Veja também"[\s\S]*?<\/nav>/g)].flatMap((n) => [...n[0].matchAll(/href="([^"]+)"/g)].map((m) => m[1]));
  assert.deepEqual(href(boosterPage), [`/selado/${KIT}`, "/selado/pokemon/celebracao-30-anos", "/selado/pokemon/japones"]);
  assert.deepEqual(href(kitPage), [`/selado/${BOOSTER}`, "/selado/pokemon/celebracao-30-anos", "/selado/pokemon/japones"]);
});

test("og:type de produto no booster e no kit; as outras páginas seguem website", async () => {
  for (const [slug, html] of [[BOOSTER, boosterPage], [KIT, kitPage]]) {
    assert.ok(html.includes('<meta property="og:type" content="product"/>'), slug);
    assert.equal((await meta(slug)).openGraph.type, undefined, slug);
  }
  const outro = sealed.find((s) => s.slug !== BOOSTER && !site.SITE_PAGES[s.slug]);
  assert.equal((await meta(outro.slug)).openGraph.type, "website");
  assert.ok(!(await render(outro.slug)).includes('content="product"'));
});

test("G571 e G572: a busca acha o Kit 6 e põe o booster antes dos blisters", () => {
  const cat = site.withSitePages({ singles: [], sealed, accessories: [], soldOut: { singles: [], sealed: [], accessories: [] } });
  const slugs = (t) => searchCatalog(cat, t).sealed.map((s) => s.slug);
  assert.equal(slugs("kit 6")[0], KIT);
  assert.ok(slugs("kit 6 boosters").includes(KIT));
  assert.ok(slugs("kit com 6 boosters").includes(KIT));
  for (const t of ["30 anos", "pokemon 30 anos"]) {
    const r = slugs(t);
    const blister = r.findIndex((s) => /blister/.test(s));
    assert.ok(r.indexOf(BOOSTER) >= 0 && (blister < 0 || r.indexOf(BOOSTER) < blister), `${t}: ${r.join(", ")}`);
    assert.ok(r.indexOf(KIT) >= 0 && (blister < 0 || r.indexOf(KIT) < blister), `${t}: ${r.join(", ")}`);
  }
  // Nada muda no preço nem no estoque do que aparece.
  const kit = searchCatalog(cat, "kit 6").sealed[0];
  assert.equal(kit.price, booster.price * 6);
  assert.equal(searchCatalog(cat, "booster 30").sealed.find((s) => s.slug === BOOSTER).price, booster.price);
  // Sem kit inteiro no estoque, a busca não mostra o kit.
  const pouco = site.withSitePages({ ...cat, sealed: sealed.map((s) => (s.slug === BOOSTER ? { ...s, qty: 5 } : s)) });
  assert.ok(!searchCatalog(pouco, "kit 6").sealed.some((s) => s.slug === KIT));
});

test("a busca só muda o lugar do booster e do Kit 6: os outros selados seguem na ordem de antes", () => {
  const cru = { singles: [], sealed, accessories: [], soldOut: { singles: [], sealed: [], accessories: [] } };
  const cat = site.withSitePages(cru);
  const outros = (c, t) => searchCatalog(c, t).sealed.map((s) => s.slug).filter((s) => s !== BOOSTER && s !== KIT);
  // As 5 com empate que o QA pediu, as do lote 194 e as gerais.
  for (const t of ["reinado delta", "caixa de booster", "box pokemon", "etb 30 anos", "starter deck one piece", "lol", "league of legends", "riftbound", "30 anos", "pokemon 30 anos", "pikachu", "booster", "box", "japones", "blister", "one piece"]) {
    assert.deepEqual(outros(cat, t), outros(cru, t), t);
  }
});

test("a exceção do 168a acabou e o anúncio do Lote A continua na mesma página", () => {
  assert.doesNotMatch(ler("lib/photo.ts"), /KEPT_UNTIL_168B/);
  assert.doesNotMatch(ler("app/selado/[slug]/page.tsx"), /KEPT_UNTIL_168B/);
  assert.match(boosterPage, /<h1/);
  assert.ok(texto(boosterPage).includes(brl(booster.price)));
});

test("pacote 30 JP: só o que a página oficial diz, sem 1 Pikachu garantido por pacote", async () => {
  for (const slug of [BOOSTER, KIT]) {
    const page = site.SITE_PAGES[slug] ?? site.sitePack(slug);
    const m = await meta(slug);
    for (const t of [page.description, m.description]) {
      assert.match(t, /6 cartas, todas foil, com 1 Energia Básica garantida\. A coleção tem 30 tipos de Pikachu foil\./, slug);
      assert.doesNotMatch(t, /1 Pikachu|Pikachu especial/i, slug);
    }
    assert.doesNotMatch(JSON.stringify(page.specs), /Pikachu|RARIDADE/i, slug);
    const html = slug === KIT ? kitPage : boosterPage;
    const produto = jsonLd(html).find((j) => j["@type"] === "Product");
    assert.doesNotMatch(produto.description, /1 Pikachu|Pikachu especial/i, slug);
  }
});

test("G588: o booster diz avulso, 30th Celebration e M6a no título, no H1 e na descrição, sem preço", async () => {
  const page = site.SITE_PAGES[BOOSTER];
  const m = await meta(BOOSTER);
  for (const t of [m.title, m.description]) {
    assert.match(t, /avulso/i);
    assert.match(t, /30th Celebration \(M6a\)/);
    assert.doesNotMatch(t, /R\$|\d+,\d{2}/);
  }
  assert.match(boosterPage, new RegExp(`<h1[^>]*>${page.name.replace(/[()]/g, "\\$&")}</h1>`));
  assert.equal(m.alternates.canonical, `/selado/${BOOSTER}`);
  // O Kit 6 continua sem "avulso" no nome: ele é o kit.
  assert.doesNotMatch(site.sitePack(KIT).name, /avulso/i);
});
