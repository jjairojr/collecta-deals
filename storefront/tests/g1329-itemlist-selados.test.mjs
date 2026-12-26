import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1329: o ItemList de /selado/pokemon/ingles se chamava "Selados Selados Pokémon em inglês".
// O nome não repete "Selados" em nenhuma prateleira nem coleção de selado.
// E o card da grade e a tabela "Preços de ... hoje" leem o nome novo da G1317 do catálogo.
process.env.STOREFRONT_API = "https://teste.invalid";
process.env.STOREFRONT_TOKEN = "teste";

const { sealedListName, itemListJsonLd } = await import("../lib/seo.ts");
const { SEALED_SHELVES, SEALED_COLLECTIONS } = await import("../lib/sealed-guide.ts");
const { SEALED_RENAME } = await import("../lib/sealed-names.ts");
const { loadCatalog } = await import("../lib/catalog.ts");

test("G1329: a prateleira de inglês tem um só \"Selados\" no ItemList", () => {
  assert.equal(sealedListName("Selados Pokémon em inglês"), "Selados Pokémon em inglês");
  assert.equal(itemListJsonLd(sealedListName("Selados Pokémon em inglês"), ["/selado/x"]).name, "Selados Pokémon em inglês");
  assert.equal(sealedListName("Booster Box Pokémon"), "Selados Booster Box Pokémon");
});

test("G1329: nenhuma prateleira nem coleção de selado vira \"Selados Selados\"", () => {
  const nomes = [...SEALED_SHELVES.map((s) => s.name), ...SEALED_COLLECTIONS.map((c) => c.name)];
  assert.ok(nomes.length > 10);
  for (const nome of nomes) {
    const lista = sealedListName(nome);
    assert.doesNotMatch(lista, /selados?\s+selados?/i, nome);
    assert.equal((lista.match(/\bselados?\b/gi) ?? []).length >= 1, true, nome);
    assert.ok(lista.endsWith(nome.trim()), nome);
  }
});

test("G1329: a página da coleção usa o helper no ItemList", () => {
  const page = readFileSync(new URL("../app/selado/[slug]/[colecao]/page.tsx", import.meta.url), "utf8");
  assert.match(page, /itemListJsonLd\(sealedListName\(name\)/);
  assert.doesNotMatch(page, /itemListJsonLd\(`Selados \$\{name\}`/);
});

test("G1317: o card da grade e a tabela de preços leem o nome novo", async () => {
  const base = JSON.parse(readFileSync(new URL("./catalogo-168a.json", import.meta.url), "utf8"));
  globalThis.fetch = async () => Response.json(base);
  const { sealed } = await loadCatalog();
  let vistos = 0;
  for (const [slug, r] of Object.entries(SEALED_RENAME)) {
    const s = sealed.find((x) => x.slug === slug);
    if (!s) continue;
    vistos++;
    assert.equal(s.name, r.to, slug);
    // O card mostra item.name; a tabela mostra headline ?? name. Os dois são o nome novo.
    assert.equal(s.headline ?? s.name, r.to, slug);
  }
  assert.equal(vistos, Object.keys(SEALED_RENAME).length);
  const card = readFileSync(new URL("../components/SealedCard.tsx", import.meta.url), "utf8");
  assert.match(card, /\{item\.name\}/);
  const page = readFileSync(new URL("../app/selado/[slug]/[colecao]/page.tsx", import.meta.url), "utf8");
  const tabela = page.slice(page.indexOf("function PriceTable("));
  assert.match(tabela.slice(0, tabela.indexOf("\n}\n")), /\{s\.headline \?\? s\.name\}/);
});
