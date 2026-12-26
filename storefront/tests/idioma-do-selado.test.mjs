import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { SEALED_LANGUAGE } = await import("../lib/sealed-language.ts");
const { loadCatalog } = await import("../lib/catalog.ts");
const { buildFeed } = await import("../lib/feed.ts");
const { llmsLines } = await import("../lib/llms.ts");
const { searchCatalog } = await import("../lib/search.ts");
const { sealedProductJsonLd } = await import("../lib/seo.ts");
const guia = await import("../lib/sealed-guide.ts");

// Os produtos do site em 11/12/2026, uma linha por código. Produto novo na lista entra aqui também.
const fotoDoSite = JSON.parse(readFileSync(new URL("./busca-catalogo.json", import.meta.url), "utf8"));
// G1169: selados que entraram na lista depois da foto de 11/12. Ficam aqui, e não no
// busca-catalogo.json, para não mudar o que os testes da busca esperam.
const NOVOS = [
  { slug: "riftbound-caixa-de-booster-vendetta-en", game: "riftbound", name: "Caixa de Booster - Vendetta" },
  { slug: "riftbound-booster-riftbound-vendetta", game: "riftbound", name: "Booster Riftbound Vendetta" },
];
const doSite = { ...fotoDoSite, sealed: [...fotoDoSite.sealed, ...NOVOS] };

/** O que está errado numa lista de idiomas, para um catálogo com uma linha por código. */
function problemas(lista, { singles, sealed, accessories }) {
  return Object.entries(lista).flatMap(([slug, idioma]) => {
    const linhas = (tipo) => tipo.filter((p) => p.slug === slug);
    const selados = linhas(sealed);
    const outros = linhas(singles).length + linhas(accessories).length;
    const doNome = selados.map((p) => guia.languageOf(p)).find(Boolean);
    return [
      ...(outros > 0 ? [`${slug}: só selado entra na lista`] : []),
      ...(outros === 0 && selados.length === 0 ? [`${slug}: não é um selado do site`] : []),
      ...(selados.length + outros > 1 ? [`${slug}: endereço com mais de um código`] : []),
      ...(doNome && doNome !== idioma ? [`${slug}: o nome diz ${doNome}, a lista diz ${idioma}`] : []),
      ...(selados.some((p) => p.language === idioma) ? [`${slug}: o nome já diz ${idioma}, tire da lista`] : []),
    ];
  });
}

test("a lista do site não tem erro", () => {
  assert.deepEqual(problemas(SEALED_LANGUAGE, doSite), []);
});

test("a conferência pega: etiqueta contrária, carta, acessório, dois códigos e endereço que não existe", () => {
  const inventado = {
    singles: [{ slug: "carta-exemplo", name: "Carta Exemplo" }],
    accessories: [{ slug: "sleeve-exemplo", name: "Sleeve Exemplo" }],
    sealed: [
      { slug: "caixa-exemplo", name: "Booster Box Exemplo" },
      { slug: "caixa-ing", name: "Booster Box Exemplo", language: "Inglês" },
      { slug: "caixa-chn", name: "(CHN) Booster Box Exemplo" },
      { slug: "caixa-japonesa", name: "Booster Box Exemplo Japonesa" },
      { slug: "caixa-dupla", name: "Booster Box Exemplo" },
      { slug: "caixa-dupla", name: "Booster Box Exemplo X1" },
    ],
  };
  const de = (slug, idioma) => problemas({ [slug]: idioma }, inventado).join();
  assert.equal(de("caixa-exemplo", "Inglês"), "");
  assert.equal(de("caixa-japonesa", "Japonês"), "");
  assert.match(de("caixa-ing", "Japonês"), /o nome diz Inglês, a lista diz Japonês/);
  assert.match(de("caixa-ing", "Inglês"), /já diz Inglês/);
  assert.match(de("caixa-chn", "Inglês"), /o nome diz Chinês/);
  assert.match(de("caixa-japonesa", "Inglês"), /o nome diz Japonês/);
  assert.match(de("carta-exemplo", "Inglês"), /só selado/);
  assert.match(de("sleeve-exemplo", "Inglês"), /só selado/);
  assert.match(de("caixa-dupla", "Inglês"), /mais de um código/);
  assert.match(de("nao-existe", "Inglês"), /não é um selado/);
});

const JOGOS = { onepiece: "One Piece", pokemon: "Pokémon", riftbound: "Riftbound" };
const cru = (game, slug, name, mais = {}) => ({
  sku: `sealed|${game}|${name.toLowerCase()}|||`, kind: "sealed", game, gameLabel: JOGOS[game], slug, name,
  number: "", set: "", qty: 3, askBRL: 700, imageURL: `/uploads/${slug}.webp`, addedAt: "2026-12-01", ...mais,
});
const MARCADOS = [
  "onepiece-booster-box-one-piece-op18-the-dominance-of-god",
  "onepiece-booster-one-piece-op18-the-dominance-of-god",
  "onepiece-case-op18",
  "onepiece-gift-collection-one-piece-heroines",
  "riftbound-booster-box-radiance",
  "riftbound-case-radiance",
];
const SO_INGLES = ["onepiece-gift-collection-one-piece-heroines", "riftbound-booster-box-radiance"];
const COM_A_MARCA = MARCADOS.slice(0, 2);
const ETIQUETA = { Inglês: "ING", Japonês: "JAP", Português: "PT-BR" };
const dados = {
  items: [
    ...doSite.sealed.map((p) =>
      cru(p.game, p.slug, p.language ? `(${ETIQUETA[p.language]}) ${p.name}` : p.name),
    ),
    cru("pokemon", "pokemon-carta-exemplo", "Carta Exemplo", { kind: undefined, sku: "carta" }),
    cru("pokemon", "acessorios-exemplo", "Sleeve Exemplo", { kind: "accessory", game: "acessorios", sku: "sleeve" }),
  ],
  // O mesmo produto, vendido antes com outro endereço, sem etiqueta e com etiqueta.
  soldOut: [
    cru("riftbound", "radiance-antigo", "Booster Box Radiance Lacrada", { qty: 0 }),
    cru("onepiece", "op18-antigo", "(ING) Case OP18", { qty: 0 }),
  ],
};

const marca = (lista) => {
  for (const slug of Object.keys(SEALED_LANGUAGE)) {
    delete SEALED_LANGUAGE[slug];
  }
  Object.assign(SEALED_LANGUAGE, lista);
};

async function foto() {
  process.env.STOREFRONT_API = "http://loja";
  globalThis.fetch = async () => Response.json(dados);
  const c = await loadCatalog();
  const todos = [...c.sealed, ...c.soldOut.sealed];
  return {
    ordem: todos.map((p) => p.slug),
    esgotados: c.soldOut.sealed.map((p) => p.slug),
    caminhos: [...c.redirects],
    cartas: [c.singles, c.accessories],
    produto: Object.fromEntries(todos.map((p) => [p.slug, p])),
    google: Object.fromEntries(todos.map((p) => [p.slug, sealedProductJsonLd(p, 600)])),
    feed: Object.fromEntries((await buildFeed()).map((i) => [i.link, i])),
    guia: Object.fromEntries(todos.map((p) => [p.slug, [guia.collectionOf(p)?.slug, guia.contentsOf(p), guia.noticeOf(p)]])),
    prateleiras: guia.SEALED_SHELVES.map((s) => [s.slug, c.sealed.filter((p) => p.game === s.game && s.test(p)).map((p) => p.slug)]),
    colecoes: guia.liveCollections(c.sealed).map((l) => [l.collection.slug, l.items.map((p) => p.slug)]),
    busca: ["op18", "radiance", "heroines", "gem pack", "30 anos", "etb"].map((t) => searchCatalog(c, t).sealed.map((p) => p.slug)),
    llms: llmsLines(c),
  };
}

const mudou = (a, b) => Object.keys(a).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])).sort();

test("cada idioma, nos seis: só o idioma deles muda, e nada sai do lugar", async (t) => {
  const guardada = { ...SEALED_LANGUAGE };
  t.after(() => marca(guardada));
  marca({});
  const antes = await foto();
  assert.deepEqual(antes.esgotados.filter((s) => /antigo/.test(s)), []);
  for (const idioma of ["Inglês", "Japonês", "Português", "Chinês"]) {
    for (const slugs of [...MARCADOS.map((s) => [s]), MARCADOS]) {
      marca(Object.fromEntries(slugs.map((s) => [s, idioma])));
      const depois = await foto();
      const esperado = [...slugs].sort();
      assert.deepEqual(mudou(antes.produto, depois.produto), esperado);
      for (const s of slugs) {
        assert.deepEqual(depois.produto[s], { ...antes.produto[s], language: idioma, meta: depois.produto[s].meta });
      }
      assert.deepEqual(mudou(antes.google, depois.google), esperado);
      assert.deepEqual(mudou(antes.feed, depois.feed).map((l) => l.split("/").at(-1)), esperado);
      assert.equal(antes.llms.filter((l, i) => l !== depois.llms[i]).length, slugs.length);
      // "O que vem" vale para a edição em inglês. Sem idioma, dois já têm o texto e o perdem com
      // outro idioma; os dois do OP18 só têm o texto com a marca de Inglês.
      const texto = idioma === "Inglês" ? COM_A_MARCA : SO_INGLES;
      assert.deepEqual(mudou(antes.guia, depois.guia), esperado.filter((s) => texto.includes(s)));
      for (const igual of ["ordem", "esgotados", "caminhos", "cartas", "prateleiras", "colecoes", "busca"]) {
        assert.deepEqual(depois[igual], antes[igual], `${idioma}: ${igual}`);
      }
    }
  }
});

test("a etiqueta do nome manda, mesmo com a lista dizendo outra coisa", async (t) => {
  const guardada = { ...SEALED_LANGUAGE };
  t.after(() => marca(guardada));
  marca({});
  const antes = await foto();
  const comNome = doSite.sealed.filter((p) => p.language || /\(CHN\)/.test(p.name));
  marca(Object.fromEntries(comNome.map((p) => [p.slug, p.language === "Inglês" ? "Japonês" : "Inglês"])));
  assert.deepEqual(mudou(antes.produto, (await foto()).produto), []);
});

test("esgotado que volta com outro endereço: marcar um dos dois não separa", async (t) => {
  const guardada = { ...SEALED_LANGUAGE };
  t.after(() => marca(guardada));
  const marcas = [{}, { "riftbound-booster-box-radiance": "Inglês" }, { "radiance-antigo": "Inglês" }, { "onepiece-case-op18": "Japonês" }, { "riftbound-booster-box-radiance": "Inglês", "radiance-antigo": "Japonês" }];
  for (const lista of marcas) {
    marca(lista);
    const c = await foto();
    assert.deepEqual(c.esgotados.filter((s) => /antigo/.test(s)), [], JSON.stringify(lista));
    assert.ok(c.caminhos.some(([de, para]) => de === "radiance-antigo" && para === "/selado/riftbound-booster-box-radiance"));
    assert.ok(c.caminhos.some(([de, para]) => de === "op18-antigo" && para === "/selado/onepiece-case-op18"));
  }
});
