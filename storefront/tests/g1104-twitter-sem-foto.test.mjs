import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";

// G1104: carta sem foto vai com twitter:card "summary"; carta com foto fica igual
// ("summary_large_image" com a imagem). Só dado inventado; o servidor aqui é de teste.

const API = "https://api-teste.exemplo.invalid";
process.env.STOREFRONT_API = API;

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const seo = await import("../lib/seo.ts");
const { productOpenGraph, singleSharePhoto } = seo;

// O merge de metadados do próprio Next (layout + página), como na página de verdade.
// O Next carrega "server-only" por require; aqui ele vira um módulo vazio.
const FAKE = "file:///virtual/server-only-g1104.cjs";
registerHooks({
  resolve: (spec, ctx, next) => (spec === "server-only" ? { url: FAKE, shortCircuit: true } : next(spec, ctx)),
  load: (url, ctx, next) => (url === FAKE ? { format: "commonjs", source: "", shortCircuit: true } : next(url, ctx)),
});
const require = createRequire(new URL("../package.json", import.meta.url));
const { accumulateMetadata } = require("next/dist/lib/metadata/resolve-metadata");

const BASE = new URL("https://collectatcg.com.br");
// O que o layout põe em todas as páginas (conferido no G1104.4).
const LAYOUT = {
  metadataBase: BASE,
  openGraph: { type: "website", locale: "pt_BR", siteName: "Collecta" },
  twitter: { card: "summary_large_image" },
};

async function twitterOf(page) {
  const ctx = { metadataBase: BASE, trailingSlash: false, isStaticMetadataRouteFile: false, pathname: "/carta/x" };
  const r = await accumulateMetadata("/carta/[slug]", [[LAYOUT, null], [page, null]], "/carta/x", ctx);
  return r.twitter;
}

const CARTA = {
  slug: "carta-teste-op99-001",
  name: "Carta Teste",
  number: "OP99-001",
  set: "OP99",
  game: "onepiece",
  gameLabel: "One Piece",
  condition: "NM",
  price: 10,
  soldOut: false,
  imageURL: `${API}/api/item-photos/foto-teste-g1104.jpg`,
};
const SEM_FOTO = { ...CARTA, slug: "carta-teste-op99-002", imageURL: undefined, noArt: true };

// A metadata da página como o generateMetadata monta (título e descrição à parte).
function pageMeta(item, withTwitter) {
  const photo = singleSharePhoto(item);
  const meta = { title: { absolute: item.name }, description: "d", openGraph: productOpenGraph(`/carta/${item.slug}`, photo) };
  if (withTwitter) meta.twitter = seo.productTwitter(photo);
  return meta;
}

test("G1104.1: sem imagem, o cartão é o pequeno (summary)", () => {
  assert.equal(typeof seo.productTwitter, "function");
  assert.deepEqual(seo.productTwitter(undefined), { card: "summary" });
  assert.deepEqual(seo.productTwitter(""), { card: "summary" });
  assert.deepEqual(seo.productTwitter("/foto?item=a.jpg"), { card: "summary_large_image" });
});

test("G1104.2: carta sem foto sai com twitter:card summary e sem twitter:image", async () => {
  assert.equal(singleSharePhoto(SEM_FOTO), undefined);
  const tw = await twitterOf(pageMeta(SEM_FOTO, true));
  assert.equal(tw.card, "summary");
  assert.equal(tw.images, undefined);
  // Só o cartão muda: o resto é o mesmo de antes.
  const antes = await twitterOf(pageMeta(SEM_FOTO, false));
  assert.equal(antes.card, "summary_large_image");
  assert.deepEqual({ ...tw, card: antes.card }, antes);
});

test("G1104.3: carta com foto fica igual (summary_large_image com a imagem)", async () => {
  const tw = await twitterOf(pageMeta(CARTA, true));
  const antes = await twitterOf(pageMeta(CARTA, false));
  assert.deepEqual(tw, antes);
  assert.equal(tw.card, "summary_large_image");
  assert.deepEqual(tw.images.map((i) => String(i.url)), ["https://collectatcg.com.br/foto?item=foto-teste-g1104.jpg"]);
  // Arte do catálogo (/img?) também conta como imagem.
  const arte = await twitterOf(pageMeta({ ...CARTA, imageURL: "/img?id=arte-teste" }, true));
  assert.equal(arte.card, "summary_large_image");
  assert.equal(arte.images.length, 1);
});

test("G1104.4: a página da carta usa a mesma imagem no og e no twitter; o layout segue igual", () => {
  const page = read("app/carta/[slug]/page.tsx");
  // G1202: o og:image da carta sem foto é a imagem padrão do site; o cartão segue pela foto.
  assert.match(page, /openGraph: productOpenGraph\(`\/carta\/\$\{slug\}`, singlePagePhoto\(item\)\),\n\s*twitter: productTwitter\(singleSharePhoto\(item\)\),/);
  assert.equal((page.match(/twitter:/g) ?? []).length, 1);
  const layout = read("app/layout.tsx");
  assert.match(layout, /twitter: \{\s*card: "summary_large_image",\s*\},/);
});
