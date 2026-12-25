import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1101: a data de cada lista do sitemap é a mudança mais recente dos itens dela
// (addedAt ou siteChangedAt, em estoque ou esgotados), nunca antes da data do modelo.
// Só dado inventado: o catálogo é o recorte público do lote 168a, sem dado de cliente,
// e os itens de teste abaixo são fictícios.
process.env.STOREFRONT_API = "https://api-teste.exemplo.invalid";
process.env.STOREFRONT_TOKEN = "teste";

const base = JSON.parse(readFileSync(new URL("./catalogo-168a.json", import.meta.url), "utf8"));
let catalogo = base;
globalThis.fetch = async (url) => {
  const u = new URL(String(url));
  if (u.pathname === "/api/storefront") {
    return new Response(JSON.stringify(catalogo), { headers: { "content-type": "application/json" } });
  }
  return new Response("", { status: 404 });
};

const { MODEL_UPDATED, listLastModified } = await import("../lib/sitemap-dates.ts");
const { default: sitemap } = await import("../app/sitemap.ts");

const ms = (at) => new Date(at).getTime();
const caminho = (url) => new URL(url).pathname;
const VELHA = "2026-03-01T10:00:00Z";
// "Hoje": depois do modelo e antes de agora, para não ser cortada.
const HOJE = new Date(Date.now() - 60 * 1000).toISOString();

const TIPOS = {
  single: { game: "onepiece", gameLabel: "One Piece", set: "OP18", number: "OP18-990", condition: "NM" },
  sealed: { kind: "sealed", game: "pokemon", gameLabel: "Pokémon", set: "SEALED", number: "" },
  accessory: { kind: "accessory", game: "acessorios", gameLabel: "Acessórios", set: "ACESSORIO", number: "" },
};
const item = (tipo, slug, extra) => ({
  ...TIPOS[tipo],
  name: `Item ${slug}`,
  sku: `teste|g1101|${slug}`,
  slug,
  qty: 1,
  askBRL: 100,
  cardBRL: 115,
  askUSD: 0,
  addedAt: VELHA,
  ...extra,
});

async function comCatalogo(extra, fn) {
  catalogo = { ...base, ...extra };
  try {
    return await fn();
  } finally {
    catalogo = base;
  }
}

// Listas: endereços "daily" fora a home. Produto e guia são "weekly"; as fixas não têm data.
const listas = (mapa) =>
  new Map(mapa.filter((u) => u.changeFrequency === "daily" && caminho(u.url) !== "/").map((u) => [caminho(u.url), u.lastModified]));
const mudaram = (mapa) => [...listas(mapa)].filter(([, at]) => at !== MODEL_UPDATED.lista).map(([p]) => p).sort();

test("G1101.1: a lista leva a data mais nova dos itens, nunca antes do modelo nem depois de agora", () => {
  const agora = new Date("2026-12-20T12:00:00Z");
  // Sem item, ou só itens velhos, vazios ou quebrados: a data do modelo, como antes.
  assert.equal(listLastModified([], agora), MODEL_UPDATED.lista);
  assert.equal(listLastModified([{ addedAt: VELHA }, { siteChangedAt: "" }, { addedAt: "ontem" }, {}], agora), MODEL_UPDATED.lista);
  // A mais nova entre todos os itens, cadastro ou mudança, no texto original.
  const itens = [
    { addedAt: VELHA, siteChangedAt: "2026-12-17T08:00:00Z" },
    { addedAt: "2026-12-18T09:30:00Z" },
    { addedAt: VELHA, siteChangedAt: "quebrada" },
  ];
  assert.equal(listLastModified(itens, agora), "2026-12-18T09:30:00Z");
  assert.equal(listLastModified([...itens].reverse(), agora), "2026-12-18T09:30:00Z");
  // Compara como hora: 06:00-03:00 é 09:00Z, mais nova que 08:00Z.
  assert.equal(listLastModified([{ addedAt: "2026-12-17T08:00:00Z" }, { siteChangedAt: "2026-12-17T06:00:00-03:00" }], agora), "2026-12-17T06:00:00-03:00");
  // Data no futuro: fica "agora", nunca depois.
  assert.equal(listLastModified([{ siteChangedAt: "2099-01-01T00:00:00Z" }], agora), agora.toISOString());
  // Aceita qualquer coleção percorrível.
  assert.equal(listLastModified(new Set(itens), agora), "2026-12-18T09:30:00Z");
});

test("G1101.2: lista sem mudança fica igual: o catálogo de base e itens velhos deixam tudo na data do modelo", async () => {
  const mapa = await sitemap();
  assert.equal(mapa.length, 686);
  assert.ok(listas(mapa).size >= 40, "listas no sitemap");
  assert.deepEqual(mudaram(mapa), []);
  // Itens novos com datas velhas, vazias ou quebradas não mexem em nada.
  const com = await comCatalogo(
    {
      items: [
        ...base.items,
        item("sealed", "teste-g1101-velho", { game: "riftbound", gameLabel: "Riftbound", siteChangedAt: "2026-02-01T00:00:00Z" }),
        item("single", "teste-g1101-vazio", { siteChangedAt: "" }),
        item("accessory", "teste-g1101-quebrado", { name: "Central Shield - Teste G1101", siteChangedAt: "quebrada" }),
      ],
    },
    () => sitemap(),
  );
  assert.deepEqual(mudaram(com), []);
});

test("G1101.3: selado de um jogo mudado hoje muda só /selado, a lista do jogo e a página do jogo", async () => {
  const mapa = await comCatalogo(
    { items: [...base.items, item("sealed", "teste-g1101-rift", { game: "riftbound", gameLabel: "Riftbound", siteChangedAt: HOJE })] },
    () => sitemap(),
  );
  assert.deepEqual(mudaram(mapa), ["/riftbound", "/selado", "/selado/riftbound"]);
  const l = listas(mapa);
  for (const p of ["/riftbound", "/selado", "/selado/riftbound"]) {
    assert.equal(l.get(p), HOJE, p);
  }
});

test("G1101.4: carta nova hoje muda a coleção dela, o jogo e /singles, com as páginas 2+; a outra coleção fica igual", async () => {
  const mapa = await comCatalogo(
    {
      items: [
        ...base.items,
        item("single", "teste-g1101-carta", { addedAt: HOJE }),
        // Graduadas: a de Pokémon mudou hoje; a de One Piece é velha e fica com o modelo.
        item("single", "teste-g1101-psa-pkm", { game: "pokemon", gameLabel: "Pokémon", set: "SCR", number: "SCR-990", condition: "PSA 10", siteChangedAt: HOJE }),
        item("single", "teste-g1101-psa-op", { condition: "PSA 9" }),
      ],
    },
    () => sitemap(),
  );
  const l = listas(mapa);
  const fora = mudaram(mapa).filter(
    (p) =>
      !/^\/singles(\/pagina\/\d+)?$/.test(p) &&
      !/^\/singles\/(onepiece|pokemon)(\/pagina\/\d+)?$/.test(p) &&
      !/^\/singles\/(onepiece\/colecao\/op18|pokemon\/colecao\/scr)(\/pagina\/\d+)?$/.test(p) &&
      !["/one-piece-card-game", "/pokemon-tcg", "/cartinhas-pokemon", "/graduadas/pokemon"].includes(p),
  );
  assert.deepEqual(fora, []);
  for (const p of ["/singles", "/singles/onepiece", "/singles/onepiece/colecao/op18", "/one-piece-card-game", "/graduadas/pokemon", "/singles/pokemon/colecao/scr", "/cartinhas-pokemon"]) {
    assert.equal(l.get(p), HOJE, p);
  }
  // As páginas 2+ levam a data da lista inteira.
  const paginas = [...l.keys()].filter((p) => /^\/singles(\/onepiece)?\/pagina\/\d+$/.test(p));
  assert.ok(paginas.length > 0, "há páginas 2+");
  for (const p of paginas) {
    assert.equal(l.get(p), HOJE, p);
  }
  assert.equal(l.get("/singles/onepiece/colecao/eb05"), MODEL_UPDATED.lista);
  assert.equal(l.get("/graduadas/onepiece"), MODEL_UPDATED.lista);
  assert.equal(l.get("/selado/onepiece"), MODEL_UPDATED.lista);
});

test("G1101.5: item esgotado hoje também muda as listas de onde saiu", async () => {
  const mapa = await comCatalogo(
    {
      soldOut: [
        ...base.soldOut,
        item("sealed", "teste-g1101-esgotou", { name: "(PT-BR) Caixa de Booster - Teste G1101", qty: 0, siteChangedAt: HOJE }),
      ],
    },
    () => sitemap(),
  );
  const l = listas(mapa);
  for (const p of ["/selado", "/selado/pokemon", "/pokemon-tcg", "/cartinhas-pokemon", "/selado/pokemon/booster-box"]) {
    assert.equal(l.get(p), HOJE, p);
  }
  for (const p of ["/selado/pokemon/elite-trainer-box", "/selado/onepiece", "/singles", "/acessorios", "/one-piece-card-game"]) {
    assert.equal(l.get(p), MODEL_UPDATED.lista, p);
  }
});

test("G1101.6: acessório mudado hoje muda /acessorios e a categoria dele; a outra categoria fica igual", async () => {
  const mapa = await comCatalogo(
    { items: [...base.items, item("accessory", "teste-g1101-shield", { name: "Central Shield - Matte: Teste G1101", siteChangedAt: HOJE })] },
    () => sitemap(),
  );
  assert.deepEqual(mudaram(mapa), ["/acessorios", "/acessorios/sleeves"]);
  assert.equal(listas(mapa).get("/acessorios/sleeves"), HOJE);
});

test("G1101.7: coleção de selado leva a data dos itens dela, em estoque ou esgotados", async () => {
  const pokemon = base.items.filter((i) => i.kind === "sealed" && i.game === "pokemon" && /reinado delta/i.test(i.name));
  assert.ok(pokemon.length >= 2, "a coleção existe no catálogo de base");
  const molde = pokemon[0];
  for (const lista of ["items", "soldOut"]) {
    const novo = { ...molde, sku: `teste|g1101|delta-${lista}`, slug: `teste-g1101-delta-${lista}`, name: `(PT-BR) Teste G1101 ${lista} - Reinado Delta`, qty: lista === "items" ? 1 : 0, siteChangedAt: HOJE };
    const mapa = await comCatalogo({ [lista]: [...base[lista], novo] }, () => sitemap());
    const l = listas(mapa);
    assert.equal(l.get("/selado/pokemon/reinado-delta"), HOJE, lista);
    assert.equal(l.get("/selado/pokemon/mega-forcas"), MODEL_UPDATED.lista, lista);
  }
});

test("G1101.8: as páginas 2+ de uma coleção de cartas levam a data da coleção inteira", async () => {
  // 30 cartas velhas e 1 mudada hoje numa coleção inventada: duas páginas de 24.
  const cartas = Array.from({ length: 30 }, (_, n) =>
    item("single", `teste-g1101-eb99-${n}`, { set: "EB99", number: `EB99-${String(n).padStart(3, "0")}` }),
  );
  cartas[29] = { ...cartas[29], siteChangedAt: HOJE };
  const mapa = await comCatalogo({ items: [...base.items, ...cartas] }, () => sitemap());
  const l = listas(mapa);
  assert.equal(l.get("/singles/onepiece/colecao/eb99"), HOJE);
  assert.equal(l.get("/singles/onepiece/colecao/eb99/pagina/2"), HOJE);
  assert.equal(l.has("/singles/onepiece/colecao/eb99/pagina/3"), false);
  assert.equal(l.get("/singles/onepiece/colecao/eb05"), MODEL_UPDATED.lista);
});
