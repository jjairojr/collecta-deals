import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks, createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G1202: as cartas Riftbound esgotadas sem foto (alpha-wildclaw-057-219 e outras 5 do
// Merchant, 26/12) respondiam 200 sem og:image e sem image no JSON-LD. A carta sem foto
// leva a imagem padrão do site, nunca vazio; a carta com foto fica igual; o feed segue sem
// imagem genérica. O catálogo é o recorte do lote 168a com 3 cartas Riftbound de teste
// (nomes do Merchant, sem dado de cliente); o servidor aqui é de teste.
const API = "https://collecta-deals-production.up.railway.app";
process.env.STOREFRONT_API = API;
process.env.STOREFRONT_TOKEN = "teste";

const base = JSON.parse(readFileSync(new URL("./catalogo-168a.json", import.meta.url), "utf8"));
const rift = (name, number, extra) => ({
  sku: `teste|g1202|${number}`,
  game: "riftbound",
  gameLabel: "Riftbound",
  name,
  number,
  set: "UNL",
  condition: "NM",
  askBRL: 10,
  askUSD: 2,
  cardBRL: 11,
  addedAt: "2026-12-01T00:00:00Z",
  ...extra,
});
const FOTO = "https://repositorio.sbrauble.com/arquivos/in/riftbound/10/foto-teste-g1202.jpg";
const catalogo = {
  ...base,
  items: [...base.items, rift("Encore Teste", "152/219", { qty: 1, imageURL: FOTO })],
  soldOut: [
    ...base.soldOut,
    // Sem arte no cadastro.
    rift("Alpha Wildclaw", "057/219", { qty: 0, noArt: true }),
    // Com a arte do catálogo, que o servidor responde 404.
    rift("The Ruination", "180/219", { qty: 0 }),
  ],
};
globalThis.fetch = async (url) => {
  const u = new URL(String(url));
  if (u.pathname === "/api/storefront") {
    return new Response(JSON.stringify(catalogo), { headers: { "content-type": "application/json" } });
  }
  if (u.pathname === "/api/card-image" || u.pathname === "/img") {
    return u.searchParams.get("number") === "180/219"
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
  'export default function Image(p) { return globalThis.__h1202("img", { src: typeof p.src === "string" ? p.src : "", alt: p.alt }); }' +
    " export function getImageProps(p) { return { props: { src: p.src, alt: p.alt } }; }",
)}`;
globalThis.__h1202 = (await import("react")).createElement;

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
const { buildFeed } = await import("../lib/feed.ts");
const carta = await import("../app/carta/[slug]/page.tsx");

// O merge de metadados do próprio Next (layout + página), como no G1104.
const FAKE = "file:///virtual/server-only-g1202.cjs";
registerHooks({
  resolve: (spec, ctx, next) => (spec === "server-only" ? { url: FAKE, shortCircuit: true } : next(spec, ctx)),
  load: (url, ctx, next) => (url === FAKE ? { format: "commonjs", source: "", shortCircuit: true } : next(url, ctx)),
});
const { accumulateMetadata } = createRequire(new URL("../package.json", import.meta.url))(
  "next/dist/lib/metadata/resolve-metadata",
);
const SITE = new URL("https://www.collectatcg.com.br");
const LAYOUT = { metadataBase: SITE, openGraph: { type: "website", locale: "pt_BR", siteName: "Collecta" }, twitter: { card: "summary_large_image" } };

const { singles, soldOut } = await loadCatalog();
const todas = [...singles, ...soldOut.singles];
const slugDe = (name) => {
  const s = todas.find((x) => x.game === "riftbound" && x.name === name);
  assert.ok(s, `sem a carta ${name}`);
  return s.slug;
};
const SEM_ARTE = slugDe("Alpha Wildclaw");
const ARTE_404 = slugDe("The Ruination");
const A_VENDA = slugDe("Encore Teste");

async function pagina(slug) {
  const params = Promise.resolve({ slug });
  const meta = await carta.generateMetadata({ params });
  const ctx = { metadataBase: SITE, trailingSlash: false, isStaticMetadataRouteFile: false, pathname: `/carta/${slug}` };
  const r = await accumulateMetadata("/carta/[slug]", [[LAYOUT, null], [meta, null]], `/carta/${slug}`, ctx);
  const html = renderToStaticMarkup(createElement(CartProvider, null, await carta.default({ params })));
  const lds = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].map((m) => JSON.parse(m[1]));
  return {
    og: (r.openGraph?.images ?? []).map((i) => String(i.url)),
    tw: r.twitter,
    product: lds.find((j) => j["@type"] === "Product"),
  };
}

const PADRAO = "https://www.collectatcg.com.br/opengraph-image";

test("G1202: carta Riftbound esgotada sem foto leva a imagem padrão do site no og:image e no JSON-LD", async () => {
  for (const slug of [SEM_ARTE, ARTE_404]) {
    const p = await pagina(slug);
    assert.ok(p.product, `${slug}: a página sai com o Product`);
    assert.equal(p.product.offers.availability, "https://schema.org/OutOfStock", slug);
    assert.deepEqual(p.og, [PADRAO], slug);
    assert.equal(p.product.image, PADRAO, slug);
    assert.doesNotMatch(JSON.stringify(p.product), /\/img\?/, `${slug}: sem a arte que responde 404`);
  }
});

test("G1202: a carta Riftbound à venda segue com a foto dela, pelo /foto do site", async () => {
  const p = await pagina(A_VENDA);
  const foto = `https://www.collectatcg.com.br/foto?u=${encodeURIComponent(FOTO)}`;
  assert.deepEqual(p.og, [foto]);
  assert.equal(p.product.image, foto);
  assert.equal(p.product.offers.availability, "https://schema.org/InStock");
  assert.equal(p.tw.card, "summary_large_image");
});

test("G1202: o twitter:card da carta sem foto segue summary (G1104), com a mesma imagem padrão", async () => {
  const p = await pagina(SEM_ARTE);
  assert.equal(p.tw.card, "summary");
  assert.deepEqual((p.tw.images ?? []).map((i) => String(i.url)), [PADRAO]);
});

test("G1202: o feed segue sem a carta sem foto e sem a imagem padrão", async () => {
  const feed = await buildFeed();
  assert.ok(!feed.some((f) => /opengraph-image/.test(f.imageLink ?? "")), "nenhum item do feed com a imagem padrão");
  assert.ok(feed.some((f) => f.link.endsWith(`/carta/${A_VENDA}`)), "a Riftbound à venda continua no feed");
  for (const slug of [SEM_ARTE, ARTE_404]) {
    assert.ok(!feed.some((f) => f.link.endsWith(`/carta/${slug}`)), slug);
  }
});

test("G1202: a imagem padrão existe (PNG 1200x630)", () => {
  const og = readFileSync(new URL("../app/opengraph-image.tsx", import.meta.url), "utf8");
  assert.match(og, /export const contentType = "image\/png";/);
  assert.match(og, /export const size = \{ width: 1200, height: 630 \};/);
});
