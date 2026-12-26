import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G946 (E369): 2 endereços antigos de promo One Piece aparecem no Google e davam "Página não
// encontrada". Agora levam, com redirecionamento permanente, ao produto no endereço novo. O Double
// Pack OP17 saiu do catálogo e segue 404. O mapa é o do código (lib/legacy-slugs.json), não um
// apelido gravado no painel.
const { loadCatalog, loadSealedDetail } = await import("../lib/catalog.ts");
const LEGADO = JSON.parse(readFileSync(new URL("../lib/legacy-slugs.json", import.meta.url), "utf8"));

const MEAT_ANTIGO = "onepiece-meat-luffy";
const MEAT = "onepiece-monkey-d-luffy-p-159-shonen-jump-promo-29-aniversario-jp";
const MELANCIA_ANTIGO = "onepiece-watermelon-luffy-natsucomi-summer-comic-2026-promo-eiichiro-oda-one-piece-card-jp";
const MELANCIA = "onepiece-watermelon-luffy";
const DOUBLE_PACK = "onepiece-double-pack-op17";

const cru = (slug, name, mais = {}) => ({
  sku: `sealed|onepiece|${name.toLowerCase()}|||`,
  kind: "sealed",
  game: "onepiece",
  gameLabel: "One Piece",
  slug,
  name,
  number: "",
  set: "",
  qty: 1,
  askBRL: 500,
  imageURL: `/uploads/${slug}.webp`,
  addedAt: "2026-12-01",
  ...mais,
});
const MEAT_ITEM = cru(MEAT, "Meat Luffy Shonen Jump Promo 29º Aniversário");
const MELANCIA_ITEM = cru(MELANCIA, "Watermelon Luffy Natsucomi Summer Comic 2026 Promo Eiichiro Oda");

async function com(dados, fn) {
  const antes = { api: process.env.STOREFRONT_API, fetch: globalThis.fetch };
  process.env.STOREFRONT_API = "http://loja";
  globalThis.fetch = async () => Response.json(dados);
  try {
    return await fn();
  } finally {
    if (antes.api === undefined) {
      delete process.env.STOREFRONT_API;
    } else {
      process.env.STOREFRONT_API = antes.api;
    }
    globalThis.fetch = antes.fetch;
  }
}

test("G946: o mapa tem os 2 endereços antigos, cada um para o produto certo", () => {
  assert.equal(LEGADO[MEAT_ANTIGO], MEAT);
  assert.equal(LEGADO[MELANCIA_ANTIGO], MELANCIA);
  assert.equal(LEGADO[DOUBLE_PACK], undefined, "o Double Pack OP17 não tem para onde ir");
});

test("G946: os endereços antigos levam ao produto; o Double Pack OP17 segue 404", async () => {
  await com({ items: [MEAT_ITEM, MELANCIA_ITEM] }, async () => {
    assert.deepEqual(await loadSealedDetail(MEAT_ANTIGO), { redirect: `/selado/${MEAT}` });
    assert.deepEqual(await loadSealedDetail(MELANCIA_ANTIGO), { redirect: `/selado/${MELANCIA}` });
    assert.equal(await loadSealedDetail(DOUBLE_PACK), null);
    // Os endereços novos abrem o produto, sem volta.
    assert.equal((await loadSealedDetail(MEAT)).item.slug, MEAT);
    assert.equal((await loadSealedDetail(MELANCIA)).item.slug, MELANCIA);
    const { redirects } = await loadCatalog();
    assert.equal(redirects.get(MEAT_ANTIGO), `/selado/${MEAT}`);
    assert.equal(redirects.get(MELANCIA_ANTIGO), `/selado/${MELANCIA}`);
    assert.equal(redirects.has(MELANCIA), false, "o endereço novo do Watermelon não vira redirecionamento");
  });
});

test("G946: esgotado, o endereço antigo leva à página de esgotado do produto", async () => {
  await com({ items: [], soldOut: [{ ...MEAT_ITEM, qty: 0 }] }, async () => {
    assert.deepEqual(await loadSealedDetail(MEAT_ANTIGO), { redirect: `/selado/${MEAT}` });
  });
});

test("G946: produto fora do catálogo, o endereço antigo dá 404 em vez de levar a outro 404", async () => {
  await com({ items: [MELANCIA_ITEM] }, async () => {
    assert.equal(await loadSealedDetail(MEAT_ANTIGO), null);
    assert.deepEqual(await loadSealedDetail(MELANCIA_ANTIGO), { redirect: `/selado/${MELANCIA}` });
  });
});

test("G946: se um produto novo ganhar o endereço antigo, abre o produto", async () => {
  const novo = cru(MEAT_ANTIGO, "Meat Luffy Novo");
  await com({ items: [MEAT_ITEM, novo] }, async () => {
    assert.equal((await loadSealedDetail(MEAT_ANTIGO)).item.slug, MEAT_ANTIGO);
  });
});

test("G946: a página do selado usa redirecionamento permanente e 404 quando não acha", () => {
  const pagina = readFileSync(new URL("../app/selado/[slug]/page.tsx", import.meta.url), "utf8");
  assert.match(
    pagina,
    /const res = await loadSealedDetail\(slug\);\s+if \(!res\) \{\s+notFound\(\);\s+\}\s+if \("redirect" in res\) \{\s+permanentRedirect\(res\.redirect\);/,
  );
});
