import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks, createRequire } from "node:module";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import ts from "typescript";

// Lote 168a (G542, G542b, G544, G550, G553). O catálogo é um recorte do catálogo
// público da loja em 13/12/2026 (selados, acessórios e as coleções 30C, 30th
// Celebration JP, SCR, OP18 e EB05), sem dado de cliente.
const API = "https://collecta-deals-production.up.railway.app";
process.env.STOREFRONT_API = API;
process.env.STOREFRONT_TOKEN = "teste";

const BOOSTER = "pokemon-30th-booster-jp";
const BOX = "pokemon-30th-jap-booster-box";
// Cartas sem arte no servidor (o /img responde 404), como as do Merchant.
const SEM_ARTE = new Set(["OP18-029", "EB05-001"]);

const catalogo = readFileSync(new URL("./catalogo-168a.json", import.meta.url), "utf8");
const artes = [];
globalThis.fetch = async (url) => {
  const u = new URL(String(url));
  if (u.pathname === "/api/storefront") {
    return new Response(catalogo, { headers: { "content-type": "application/json" } });
  }
  // A página da carta pergunta ao servidor; o feed pergunta ao /img do site, como já fazia com o selado.
  if (u.pathname === "/api/card-image" || u.pathname === "/img") {
    artes.push(u.searchParams.get("number"));
    return SEM_ARTE.has(u.searchParams.get("number"))
      ? new Response("unknown card", { status: 404 })
      : new Response("", { status: 200, headers: { "content-type": "image/webp" } });
  }
  return new Response("", { status: 404 });
};

// Sem o roteador do Next: os componentes de navegação leem valores vazios.
const NAVIGATION = `data:text/javascript,${encodeURIComponent(`
  export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} });
  export const usePathname = () => "/";
  export const useSearchParams = () => new URLSearchParams();
  export const useParams = () => ({});
  export const notFound = () => { throw new Error("NEXT_NOT_FOUND"); };
  export const redirect = (to) => { throw new Error("NEXT_REDIRECT " + to); };
  export const permanentRedirect = redirect;
`)}`;

// A imagem do Next vira um <img> simples (o pacote dele não tem export padrão em ESM).
const IMAGE = `data:text/javascript,${encodeURIComponent(
  'export default function Image(p) { return globalThis.__h168("img", { src: typeof p.src === "string" ? p.src : "", alt: p.alt }); }' +
    " export function getImageProps(p) { return { props: { src: p.src, alt: p.alt } }; }",
)}`;
globalThis.__h168 = (await import("react")).createElement;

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
const { buildFeed } = await import("../lib/feed.ts");
const { findFlags, coverFlags } = await import("../lib/flag-corner.ts");
const { listingPhotoURL } = await import("../lib/photo.ts");
const { sealedProductJsonLd } = await import("../lib/seo.ts");
const { sealedForSet, sealedForShelf } = await import("../lib/sealed-links.ts");
const { loadCatalog } = await import("../lib/catalog.ts");
const { CartProvider } = await import("../lib/cart.tsx");
const { createElement } = await import("react");
const sharp = createRequire(import.meta.url)("sharp");

const appDir = fileURLToPath(new URL("../app/", import.meta.url));
function pages(dir = appDir) {
  return readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    if (statSync(p).isDirectory()) {
      return pages(p);
    }
    return f === "page.tsx" ? [p] : [];
  });
}

// Todas as páginas com descrição própria, com todos os parâmetros que o build gera.
async function descricoes() {
  const out = [];
  for (const file of pages()) {
    const mod = await import(file);
    const route = path.relative(appDir, path.dirname(file)) || "/";
    const list = mod.generateStaticParams ? await mod.generateStaticParams() : [{}];
    for (const p of list) {
      const meta = mod.generateMetadata ? await mod.generateMetadata({ params: Promise.resolve(p), searchParams: Promise.resolve({}) }) : mod.metadata;
      if (!meta) {
        continue;
      }
      out.push({
        route,
        params: p,
        textos: [meta.description, meta.openGraph?.description, meta.twitter?.description].filter(Boolean),
        meta,
      });
    }
  }
  return out;
}

const todas = await descricoes();
const daRota = (route, key, value) => todas.find((d) => d.route === route && d.params[key] === value);

test("G550: nenhuma descrição de página traz valor em reais, menos o booster e a box 30 Anos JP (168b)", () => {
  const rotas = new Set(todas.map((d) => d.route));
  for (const r of [
    "carta/[slug]",
    "selado/[slug]",
    "selado/[slug]/[colecao]",
    "acessorio/[slug]",
    "acessorios/[categoria]",
    "singles/[jogo]/colecao/[set]",
    "cartinhas-pokemon",
    "pokemon-tcg",
  ]) {
    assert.ok(rotas.has(r), `faltou a rota ${r}`);
  }
  assert.ok(todas.length > 150, `só ${todas.length} páginas`);
  // G1246: o guia de presente diz a faixa ("até R$ 100") no title e na description. É filtro,
  // não preço de produto, e não muda com o catálogo. Qualquer outro valor nele ainda conta.
  const semFaixa = (d, t) => (d.route === "guia/[slug]" && d.params.slug === "presente-pokemon-ate-100" ? t.replaceAll("até R$ 100", "") : t);
  const comReal = todas
    .filter((d) => !(d.route === "selado/[slug]" && [BOOSTER, BOX].includes(d.params.slug)))
    .filter((d) => d.textos.some((t) => /R\$/.test(semFaixa(d, t))))
    .map((d) => `${d.route} ${JSON.stringify(d.params)}: ${d.textos.find((t) => /R\$/.test(semFaixa(d, t)))}`);
  assert.deepEqual(comReal, []);
});

test("G550: a descrição do booster e da box 30 Anos JP fica como na main", () => {
  assert.match(daRota("selado/[slug]", "slug", BOOSTER).meta.description, /, por R\$ 55,90\. Retire/);
  assert.match(daRota("selado/[slug]", "slug", BOX).meta.description, /, por R\$ 1\.199,00\. Retire/);
});

test("G550: a coleção Celebração de 30 Anos e a de cartas com 1 carta não citam preço", () => {
  const cel = daRota("selado/[slug]/[colecao]", "colecao", "celebracao-30-anos");
  assert.ok(cel, "sem a página da coleção");
  assert.doesNotMatch(cel.meta.description, /a partir de|R\$/);
  const uma = todas.find((d) => d.route === "singles/[jogo]/colecao/[set]" && /^1 carta /.test(d.meta.description ?? ""));
  assert.ok(uma, "sem coleção de 1 carta");
  assert.doesNotMatch(uma.meta.description, /1 cartas/);
});

test("G542: a carta sem arte sai do feed e a página dela fica sem imagem", async () => {
  artes.length = 0;
  const feed = await buildFeed();
  const ids = new Set(feed.map((f) => f.id));
  assert.ok(!ids.has("onepiece-tony-tony-chopper-op18-029-nm"));
  assert.ok(!ids.has("onepiece-jewelry-bonney-eb05-001-nm"));
  assert.ok(ids.has("onepiece-tom-op18-070-nm"), "a carta com arte continua");
  assert.ok(artes.includes("OP18-070"));
  // A foto do fornecedor (sbrauble) não passa pela conferência.
  assert.ok(!artes.some((n) => /^\d+\/103$/.test(n ?? "")), artes.join(","));
  const sem = daRota("carta/[slug]", "slug", "onepiece-tony-tony-chopper-op18-029-nm");
  assert.equal(sem.meta.openGraph?.images, undefined);
  const com = daRota("carta/[slug]", "slug", "onepiece-tom-op18-070-nm");
  assert.ok(com.meta.openGraph?.images, "a carta com arte mantém a imagem");
});

test("G542b: acha a bandeira solta no canto e não mexe no produto que encosta na borda", async () => {
  const W = 400;
  const H = 400;
  const foto = (rects) => {
    const px = Buffer.alloc(W * H * 3, 255);
    for (const [x, y, w, h] of rects) {
      for (let j = y; j < y + h; j++) {
        for (let i = x; i < x + w; i++) {
          px.set([200, 30, 30], (j * W + i) * 3);
        }
      }
    }
    return px;
  };
  // Bandeira 40x24 solta no canto de baixo à direita.
  assert.equal(findFlags(foto([[340, 360, 40, 24]]), W, H, 3).length, 1);
  // A mesma mancha encostada na borda do canto é produto, não bandeira.
  assert.equal(findFlags(foto([[340, 376, 40, 24]]), W, H, 3).length, 0);
  // Mancha quadrada ou fora do canto também não.
  assert.equal(findFlags(foto([[340, 340, 30, 30]]), W, H, 3).length, 0);
  assert.equal(findFlags(foto([[20, 20, 40, 24]]), W, H, 3).length, 0);
  assert.equal(findFlags(foto([]), W, H, 3).length, 0);

  const png = await sharp(foto([[340, 360, 40, 24], [100, 100, 150, 150]]), { raw: { width: W, height: H, channels: 3 } })
    .png()
    .toBuffer();
  const limpo = await coverFlags(png);
  const { data } = await sharp(limpo).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const at = (x, y) => [...data.subarray((y * W + x) * 3, (y * W + x) * 3 + 3)];
  assert.deepEqual(at(360, 372), [255, 255, 255], "a bandeira some");
  assert.deepEqual(at(175, 175), [200, 30, 30], "o produto fica");
  const semBandeira = await sharp(foto([[100, 100, 150, 150]]), { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();
  assert.equal(await coverFlags(semBandeira), semBandeira, "sem bandeira, a foto não muda");
});

test("G542b: feed, JSON-LD e og usam a foto sem bandeira, menos o booster e a box 30 Anos JP", async () => {
  assert.equal(listingPhotoURL("outro", "/foto?item=a.jpg"), "/foto?item=a.jpg&canto=limpo");
  assert.equal(listingPhotoURL("outro", "/img?game=pokemon&number=1"), "/img?game=pokemon&number=1&canto=limpo");
  assert.equal(listingPhotoURL("outro", "https://exemplo.test/a.jpg"), "https://exemplo.test/a.jpg");
  assert.equal(listingPhotoURL(BOOSTER, "/foto?item=a.jpg"), "/foto?item=a.jpg");
  assert.equal(listingPhotoURL(BOX, "/foto?item=a.jpg"), "/foto?item=a.jpg");
  assert.equal(listingPhotoURL("outro", undefined), undefined);

  const { sealed } = await loadCatalog();
  const booster = sealed.find((s) => s.slug === BOOSTER);
  assert.match(booster.imageURL, /^\/foto\?/);
  const feed = await buildFeed();
  const doFeed = (slug) => feed.find((f) => f.link.endsWith(`/selado/${slug}`));
  assert.doesNotMatch(doFeed(BOOSTER).imageLink, /canto=limpo/);
  assert.doesNotMatch(doFeed(BOX).imageLink, /canto=limpo/);
  assert.doesNotMatch(JSON.stringify(sealedProductJsonLd(booster)), /canto=limpo/);
  const outro = sealed.find((s) => s.slug !== BOOSTER && s.slug !== BOX && s.imageURL?.startsWith("/foto?"));
  assert.match(doFeed(outro.slug).imageLink, /canto=limpo$/);
  assert.match(JSON.stringify(sealedProductJsonLd(outro)), /canto=limpo/);
  assert.doesNotMatch(JSON.stringify(daRota("selado/[slug]", "slug", BOOSTER).meta.openGraph), /canto=limpo/);
  assert.match(JSON.stringify(daRota("selado/[slug]", "slug", outro.slug).meta.openGraph), /canto=limpo/);
});

function jsonLd(html) {
  return [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].map((m) => JSON.parse(m[1]));
}

async function render(file, params) {
  const { default: Page } = await import(`../app/${file}`);
  return renderToStaticMarkup(createElement(CartProvider, null, await Page({ params: Promise.resolve(params) })));
}

test("G544: a coleção de cartas é CollectionPage, sem Product nem Offer no nível de cima", async () => {
  for (const d of todas.filter((x) => x.route === "singles/[jogo]/colecao/[set]")) {
    const html = await render("singles/[jogo]/colecao/[set]/page.tsx", d.params);
    const tipos = jsonLd(html).map((j) => j["@type"]);
    assert.ok(tipos.includes("CollectionPage"), `${d.params.set}: ${tipos}`);
    assert.ok(!tipos.some((t) => ["Product", "Offer", "ProductGroup"].includes(t)), `${d.params.set}: ${tipos}`);
    assert.doesNotMatch(html, /itemtype="https?:\/\/schema\.org\/(Product|Offer)"/);
  }
});

test("G553: as vizinhas do booster 30 Anos JP apontam para ele com o nome do produto", async () => {
  const { sealed } = await loadCatalog();
  const booster = sealed.find((s) => s.slug === BOOSTER);
  const nome = booster.headline ?? booster.name;
  const link = `<a class="text-brand-soft underline underline-offset-4 hover:no-underline" href="/selado/${BOOSTER}">${nome}</a>`;

  assert.deepEqual(sealedForSet("pokemon", "30C", sealed).map((s) => s.slug), [BOOSTER]);
  assert.deepEqual(sealedForSet("pokemon", "30th Celebration (Japanese)", sealed).map((s) => s.slug), [BOOSTER]);
  assert.deepEqual(sealedForSet("pokemon", "SCR", sealed), []);
  assert.deepEqual(sealedForSet("onepiece", "30C", sealed), []);
  assert.deepEqual(sealedForShelf("pokemon", "booster-box", sealed, []).map((s) => s.slug), [BOOSTER]);
  assert.deepEqual(sealedForShelf("pokemon", "booster-box", sealed, [booster]), [], "na prateleira dele, não repete");
  assert.deepEqual(sealedForShelf("pokemon", "elite-trainer-box", sealed, []), []);

  const colecoes = todas.filter((d) => d.route === "singles/[jogo]/colecao/[set]" && d.params.jogo === "pokemon");
  for (const d of colecoes) {
    const html = await render("singles/[jogo]/colecao/[set]/page.tsx", d.params);
    const temLink = html.includes(link);
    const titulo = typeof d.meta.title === "string" ? d.meta.title : d.meta.title.absolute;
    const e30 = /30th Celebration|30C/i.test(titulo);
    assert.equal(temLink, e30, `${d.params.set}`);
  }
  const carta = await render("carta/[slug]/page.tsx", { slug: "pokemon-toxtricity-30th-celebration-jp-109-103-foil-jp-nm" });
  assert.ok(carta.includes(link), "a carta da coleção aponta para o booster");
  assert.ok(carta.includes("Da mesma coleção, lacrado:"));
  const outra = await render("carta/[slug]/page.tsx", { slug: "pokemon-squirtle-148-142-148-foil-nm" });
  assert.ok(!outra.includes("Da mesma coleção, lacrado:"), "carta de outra coleção não ganha a linha");

  const prateleiras = ["booster-box", "combo-de-pacotes", "blister"].filter((p) => daRota("selado/[slug]/[colecao]", "colecao", p));
  assert.ok(prateleiras.length >= 2, prateleiras.join(","));
  for (const prateleira of prateleiras) {
    const html = await render("selado/[slug]/[colecao]/page.tsx", { slug: "pokemon", colecao: prateleira });
    assert.ok(html.replaceAll("<!-- -->", "").includes(`Também na loja: <span>${link}</span>`), prateleira);
  }
  // A prateleira só de anúncio (chinês) fica como está.
  const chines = await render("selado/[slug]/[colecao]/page.tsx", { slug: "pokemon", colecao: "chines-disponiveis" });
  assert.match(chines, /<h1/);
  assert.ok(!chines.includes("Também na loja:"), "a prateleira só de anúncio não ganha a linha");
});

test("G553: na home, o VER e o título do slide levam o nome do produto", () => {
  const src = readFileSync(new URL("../components/home/HeroCarousel.tsx", import.meta.url), "utf8");
  assert.match(src, /VER<span className="sr-only"> \{slide\.name\}<\/span>/);
  assert.match(src, /<Link href=\{slide\.href\} onClick=\{\(\) => onView\(slide, index\)\}>\s*\{slide\.name\}\s*<\/Link>/);
});
