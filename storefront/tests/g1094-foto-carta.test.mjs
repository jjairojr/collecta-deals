import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1094: a foto da carta no og:image e no JSON-LD sai pelo /foto do site, como no selado e
// no acessório. Só dado inventado; o endereço do servidor aqui é de teste.

const API = "https://api-teste.exemplo.invalid";
process.env.STOREFRONT_API = API;

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const { singleProductJsonLd, singleSharePhoto, productOpenGraph } = await import("../lib/seo.ts");
const { absoluteURL } = await import("../lib/site.ts");

const CARTA = {
  slug: "carta-teste-psa-10",
  name: "Carta Teste",
  number: "001/100",
  set: "Set Teste",
  game: "pokemon",
  gameLabel: "Pokémon",
  condition: "PSA 10",
  grade: "PSA 10",
  price: 100,
  soldOut: false,
  imageURL: `${API}/api/item-photos/foto-teste-1.jpg`,
};

test("G1094.1: JSON-LD da carta com foto própria usa /foto?item= do site", () => {
  const ld = singleProductJsonLd(CARTA);
  assert.equal(ld.image, absoluteURL("/foto?item=foto-teste-1.jpg"));
  assert.ok(!ld.image.includes(new URL(API).host), ld.image);
});

test("G1094.2: og:image da carta com foto própria usa /foto?item= do site", () => {
  const og = productOpenGraph("/carta/carta-teste-psa-10", singleSharePhoto(CARTA));
  const urls = JSON.stringify(og);
  assert.ok(urls.includes("/foto?item=foto-teste-1.jpg"), urls);
  assert.ok(!urls.includes(new URL(API).host), urls);
});

test("G1094.3: arte do catálogo (/img?) e carta sem foto ficam como estavam", () => {
  const arte = { ...CARTA, imageURL: "/img?id=arte-teste" };
  assert.equal(singleSharePhoto(arte), "/img?id=arte-teste");
  assert.equal(singleProductJsonLd(arte).image, absoluteURL("/img?id=arte-teste"));
  const semFoto = { ...CARTA, imageURL: undefined };
  assert.equal(singleSharePhoto(semFoto), undefined);
  assert.equal(singleProductJsonLd(semFoto).image, undefined);
});

test("G1094.4: a página da carta passa a foto do site ao og:image", () => {
  const page = read("app/carta/[slug]/page.tsx");
  assert.match(page, /productOpenGraph\(`\/carta\/\$\{slug\}`, singleSharePhoto\(item\)\)/);
  assert.ok(!/productOpenGraph\([^)]*item\.imageURL\)/.test(page));
});

test("G1094.5: a tela segue com o endereço de sempre (otimizador de imagens)", () => {
  // A troca vale só para compartilhar e para o Google. O card na tela continua com o
  // endereço do servidor, que o ArtPlaceholder manda pelo otimizador do next/image.
  const catalog = read("lib/catalog.ts");
  assert.match(catalog, /imageURL: resolveImage\(it, version\),/);
  assert.match(read("components/ui/ArtPlaceholder.tsx"), /\/api\/item-photos\//);
});
