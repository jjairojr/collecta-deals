import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { loadCatalog, loadSingleDetail, loadSealedDetail, loadAccessoryDetail } = await import("../lib/catalog.ts");

// Só dado inventado. Um acessório que já foi selado (ou carta) traz os endereços antigos.
const cru = (slug, name, mais = {}) => ({
  sku: `accessory|${slug}`, kind: "accessory", game: "acessorios", gameLabel: "Acessórios", slug, name,
  number: "", set: "", qty: 2, askBRL: 90, imageURL: `/uploads/${slug}.webp`, addedAt: "2026-12-01", ...mais,
});
const selado = (slug, name, mais = {}) =>
  cru(slug, name, { kind: "sealed", game: "onepiece", gameLabel: "One Piece", sku: `sealed|${slug}`, askBRL: 700, ...mais });
const carta = (slug, name, mais = {}) =>
  cru(slug, name, { kind: undefined, game: "pokemon", gameLabel: "Pokémon", sku: `carta|${slug}`, number: "001", askBRL: 30, ...mais });

const NOVO = "acessorios-deck-box-inventado";
const base = () => ({
  items: [
    cru(NOVO, "Deck Box Inventado", { formerSlugs: ["onepiece-deckbox-inventado", "pokemon-deckbox-inventado-001"] }),
    selado("onepiece-booster-box-inventado", "Booster Box Inventado"),
    carta("pokemon-carta-viva-001", "Carta Viva"),
    cru("acessorios-sleeve-vivo", "Sleeve Vivo"),
  ],
  soldOut: [selado("onepiece-caixa-esgotada", "Caixa Esgotada", { qty: 0 })],
});

async function catalogo(dados) {
  process.env.STOREFRONT_API = "http://loja";
  globalThis.fetch = async () => Response.json(dados);
  return loadCatalog();
}
// G1330: a Lurantis de legacy-sold.json tem endereço antigo fixo em legacy-slugs.json, e esse
// caminho existe com qualquer dado da loja. Aqui só conta o campo formerSlugs, então ele sai da conta.
const FIXOS = new Set(Object.keys(JSON.parse(readFileSync(new URL("../lib/legacy-slugs.json", import.meta.url), "utf8"))));
const doCampo = (redirects) => Object.fromEntries([...redirects].filter(([de]) => !FIXOS.has(de)));
const caminhos = async (dados) => doCampo((await catalogo(dados)).redirects);
const r0 = (c) => doCampo(c.redirects);
const semCampo = (dados) => ({
  ...dados,
  items: dados.items.map(({ formerSlugs, ...it }) => it),
  soldOut: dados.soldOut.map(({ formerSlugs, ...it }) => it),
});

test("G1035.1: o endereço antigo leva ao /acessorio/ novo, de /selado/, /carta/ e /acessorio/", async () => {
  const dados = base();
  const r = await caminhos(dados);
  assert.equal(r["onepiece-deckbox-inventado"], `/acessorio/${NOVO}`);
  assert.equal(r["pokemon-deckbox-inventado-001"], `/acessorio/${NOVO}`);
  for (const load of [loadSealedDetail, loadSingleDetail, loadAccessoryDetail]) {
    globalThis.fetch = async () => Response.json(dados);
    assert.deepEqual(await load("onepiece-deckbox-inventado"), { redirect: `/acessorio/${NOVO}` });
  }
  globalThis.fetch = async () => Response.json(dados);
  const novo = await loadAccessoryDetail(NOVO);
  assert.equal(novo.item.slug, NOVO);
});

test("G1035.2: sem o campo, nada muda", async () => {
  const dados = base();
  const antes = await caminhos(semCampo(dados));
  assert.deepEqual(antes, {});
  const c = await catalogo(semCampo(dados));
  const d = await catalogo(dados);
  assert.deepEqual(
    [c.singles, c.sealed, c.accessories, c.soldOut].map((l) => JSON.stringify(l)),
    [d.singles, d.sealed, d.accessories, d.soldOut].map((l) => JSON.stringify(l)),
  );
  globalThis.fetch = async () => Response.json(semCampo(dados));
  assert.equal(await loadSealedDetail("onepiece-deckbox-inventado"), null);
});

test("G1035.3: slug antigo igual ao de outro item vivo ou esgotado não redireciona", async () => {
  const dados = base();
  dados.items[0].formerSlugs = [
    "onepiece-booster-box-inventado",
    "pokemon-carta-viva-001",
    "acessorios-sleeve-vivo",
    "onepiece-caixa-esgotada",
    "onepiece-deckbox-inventado",
  ];
  const r = await caminhos(dados);
  assert.deepEqual(r, { "onepiece-deckbox-inventado": `/acessorio/${NOVO}` });
  // O endereço que saiu do ar por ser o mesmo código de um selado continua do selado.
  const dois = base();
  dois.items.push(selado("onepiece-booster-box-inventado-2", "Booster Box Inventado", { sku: dois.items[1].sku, qty: 1 }));
  dois.items[0].formerSlugs = [];
  const antes = await caminhos(dois);
  assert.equal(Object.keys(antes).length, 1);
  const [repetido, destino] = Object.entries(antes)[0];
  assert.match(destino, /^\/selado\/onepiece-booster-box-inventado/);
  dois.items[0].formerSlugs = [repetido];
  assert.deepEqual(await caminhos(dois), antes);
  globalThis.fetch = async () => Response.json(dados);
  const vivo = await loadSealedDetail("onepiece-booster-box-inventado");
  assert.equal(vivo.item.slug, "onepiece-booster-box-inventado");
  globalThis.fetch = async () => Response.json(dados);
  const viva = await loadSingleDetail("pokemon-carta-viva-001");
  assert.equal(viva.item.slug, "pokemon-carta-viva-001");
});

test("G1035.4: valor estranho no campo é ignorado, e o próprio endereço não vira caminho", async () => {
  for (const formerSlugs of ["onepiece-deckbox-inventado", null, 7, {}, [], ["", 3, null, NOVO]]) {
    const dados = base();
    dados.items[0].formerSlugs = formerSlugs;
    assert.deepEqual(await caminhos(dados), {}, JSON.stringify(formerSlugs));
  }
  const dados = base();
  dados.items[0].formerSlugs = ["", "onepiece-deckbox-inventado", 3];
  assert.deepEqual(await caminhos(dados), { "onepiece-deckbox-inventado": `/acessorio/${NOVO}` });
});

// G1241: carta e selado também trazem endereço antigo (troca de jogo e lotes juntados).
test("G1035.5: carta e selado também trazem endereço antigo (G1241)", async () => {
  const dados = base();
  dados.items[1].formerSlugs = ["onepiece-caixa-de-antes"];
  dados.items[2].formerSlugs = ["pokemon-carta-de-antes-001"];
  const r = await caminhos(dados);
  assert.equal(r["onepiece-caixa-de-antes"], "/selado/onepiece-booster-box-inventado");
  assert.equal(r["pokemon-carta-de-antes-001"], "/carta/pokemon-carta-viva-001");
});

test("G1035.6: acessório esgotado que mudou de lista também leva ao endereço novo", async () => {
  const dados = base();
  dados.items.shift();
  dados.soldOut.push(cru(NOVO, "Deck Box Inventado", { qty: 0, formerSlugs: ["onepiece-deckbox-inventado"] }));
  const r = await caminhos(dados);
  assert.equal(r["onepiece-deckbox-inventado"], `/acessorio/${NOVO}`);
  globalThis.fetch = async () => Response.json(dados);
  assert.deepEqual(await loadSealedDetail("onepiece-deckbox-inventado"), { redirect: `/acessorio/${NOVO}` });
});

test("G1035.7: o mesmo código com dois endereços segue até o que fica no ar", async () => {
  const dados = base();
  const sku = dados.items[0].sku;
  dados.items.push(cru("acessorios-deck-box-inventado-2", "Deck Box Inventado", { sku, qty: 1 }));
  const c = await catalogo(dados);
  const vivo = c.accessories.find((p) => p.sku === sku).slug;
  assert.equal(c.accessories.filter((p) => p.sku === sku).length, 1);
  const sumiu = vivo === NOVO ? "acessorios-deck-box-inventado-2" : NOVO;
  assert.equal(r0(c)[sumiu], `/acessorio/${vivo}`);
  const r = Object.fromEntries(c.redirects);
  assert.equal(r["onepiece-deckbox-inventado"], `/acessorio/${vivo}`);
  assert.equal(r["onepiece-deckbox-inventado"], r["pokemon-deckbox-inventado-001"]);
});

// B1, B2 e B3 da QA: o endereço antigo é o de um selado que ainda tem página e é
// destino de outro endereço. O endereço que ficou segue no selado.
const casosB = [
  ["B1: 2 lotes no ar", "onepiece-caixa-x", "onepiece-caixa-x-2", (fs) => ({
    items: [
      cru(NOVO, "Deck Box Inventado", { formerSlugs: fs }),
      selado("onepiece-caixa-x", "Caixa X", { addedAt: "2026-11-01" }),
      selado("onepiece-caixa-x-2", "Caixa X", { sku: "sealed|onepiece-caixa-x", addedAt: "2026-11-20" }),
    ],
    soldOut: [],
  })],
  ["B2: 2 lotes esgotados", "onepiece-caixa-y", "onepiece-caixa-y-2", (fs) => ({
    items: [cru(NOVO, "Deck Box Inventado", { formerSlugs: fs })],
    soldOut: [
      selado("onepiece-caixa-y", "Caixa Y", { qty: 0, addedAt: "2026-10-01" }),
      selado("onepiece-caixa-y-2", "Caixa Y", { sku: "sealed|onepiece-caixa-y", qty: 0, addedAt: "2026-10-20" }),
    ],
  })],
  ["B3: gêmeo esgotado", "onepiece-caixa-z", "onepiece-caixa-z-lacrada", (fs) => ({
    items: [cru(NOVO, "Deck Box Inventado", { formerSlugs: fs }), selado("onepiece-caixa-z", "Caixa Z")],
    soldOut: [selado("onepiece-caixa-z-lacrada", "Caixa Z Lacrada", { sku: "sealed|outro", qty: 0 })],
  })],
];
for (const [nome, ficou, repetido, dados] of casosB) {
  test(`G1035.8 ${nome}: o endereço que ficou segue no selado`, async () => {
    const sem = await caminhos(dados([]));
    assert.deepEqual(sem, { [repetido]: `/selado/${ficou}` }, nome);
    const com = await caminhos(dados([ficou, "onepiece-deckbox-inventado"]));
    assert.deepEqual(com, { ...sem, "onepiece-deckbox-inventado": `/acessorio/${NOVO}` }, nome);
    globalThis.fetch = async () => Response.json(dados([ficou]));
    assert.deepEqual(await loadSealedDetail(repetido), { redirect: `/selado/${ficou}` }, nome);
    globalThis.fetch = async () => Response.json(dados([ficou]));
    assert.equal((await loadSealedDetail(ficou)).item.slug, ficou, nome);
  });
}

test("G1035.9: o endereço antigo segue até o lote que fica no ar, mesmo vindo do lote que sai", async () => {
  for (const comCampo of [0, 1]) {
    const dados = base();
    const sku = dados.items[0].sku;
    const fs = dados.items[0].formerSlugs;
    dados.items.push(cru("acessorios-deck-box-inventado-2", "Deck Box Inventado", { sku, qty: 1 }));
    const lotes = [dados.items[0], dados.items[4]];
    lotes.forEach((it, i) => { it.formerSlugs = i === comCampo ? fs : undefined; });
    const c = await catalogo(dados);
    const vivo = c.accessories.find((p) => p.sku === sku).slug;
    const r = r0(c);
    assert.equal(r["onepiece-deckbox-inventado"], `/acessorio/${vivo}`, String(comCampo));
    assert.equal(r["pokemon-deckbox-inventado-001"], `/acessorio/${vivo}`, String(comCampo));
  }
});
