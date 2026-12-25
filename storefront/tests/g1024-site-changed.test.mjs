import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1024: o sitemap usa a mais nova entre addedAt, siteChangedAt e a data do modelo.
// Só dado inventado: o catálogo é o recorte público do lote 168a, sem dado de cliente,
// e os itens de teste abaixo são fictícios.
process.env.STOREFRONT_API = "https://api.exemplo.test";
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

const { MODEL_UPDATED, newestItemDate } = await import("../lib/sitemap-dates.ts");
const { loadCatalog } = await import("../lib/catalog.ts");
const { default: sitemap } = await import("../app/sitemap.ts");

const ms = (at) => new Date(at).getTime();
const caminho = (url) => new URL(url).pathname;
// Depois do modelo e antes de hoje, para nenhuma data ser cortada para "agora".
const depois = (horas) => new Date(ms(MODEL_UPDATED.produto) + horas * 3600 * 1000).toISOString();
const CADASTRO = depois(10);
// G1169: as datas acima ficam até 30 h depois do modelo. No dia em que o modelo muda, elas
// caem no futuro e o sitemap corta para "agora". Nos testes do sitemap, o relógio fica 3 dias
// depois do modelo, e o resultado não depende da hora em que o teste roda.
const relogio = (t) => t.mock.timers.enable({ apis: ["Date"], now: ms(MODEL_UPDATED.produto) + 3 * 24 * 3600 * 1000 });
// Fuso de Brasília: no texto, "menor" que CADASTRO; na hora, mais nova. Prova que compara como hora.
const MUDOU = new Date(ms(MODEL_UPDATED.produto) + 30 * 3600 * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
const MUDOU_BR = (() => {
  const d = new Date(ms(MUDOU) - 3 * 3600 * 1000);
  return `${d.toISOString().slice(0, 19)}-03:00`;
})();

const TIPOS = {
  singles: { kind: undefined, game: "onepiece", gameLabel: "One Piece", name: "Carta G1024", set: "OP01", number: "OP01-999", condition: "NM", prefixo: "/carta/" },
  sealed: { kind: "sealed", game: "pokemon", gameLabel: "Pokémon", name: "Caixa de Booster G1024", set: "SEALED", number: "", prefixo: "/selado/" },
  accessories: { kind: "accessory", game: "acessorios", gameLabel: "Acessórios", name: "Fichário G1024", set: "ACESSORIO", number: "", prefixo: "/acessorio/" },
};
const item = (tipo, slug, extra) => {
  const { prefixo, ...campos } = TIPOS[tipo];
  return { ...campos, sku: `teste|g1024|${slug}`, slug, qty: 1, askBRL: 100, cardBRL: 115, askUSD: 0, ...extra };
};

async function comCatalogo(extra, fn) {
  catalogo = { ...base, ...extra };
  try {
    return await fn();
  } finally {
    catalogo = base;
  }
}

const porCaminho = (mapa, path) => mapa.filter((u) => caminho(u.url) === path);

test("G1024.1: a data mais nova do item, no texto original; vazia ou quebrada não conta", () => {
  assert.equal(newestItemDate(CADASTRO, undefined), CADASTRO);
  assert.equal(newestItemDate(undefined, MUDOU_BR), MUDOU_BR);
  assert.equal(newestItemDate(CADASTRO, MUDOU_BR), MUDOU_BR);
  assert.equal(newestItemDate(MUDOU_BR, CADASTRO), MUDOU_BR);
  // Mais velha que o cadastro: fica o cadastro.
  assert.equal(newestItemDate(CADASTRO, "2026-01-01T00:00:00Z"), CADASTRO);
  assert.equal(newestItemDate(CADASTRO, ""), CADASTRO);
  assert.equal(newestItemDate(CADASTRO, "ontem"), CADASTRO);
  assert.equal(newestItemDate("ontem", MUDOU_BR), MUDOU_BR);
  // Nenhuma válida: nada, e a página fica com a data do modelo. Nunca cria data.
  assert.equal(newestItemDate(undefined, undefined), undefined);
  assert.equal(newestItemDate("", "ontem"), undefined);
  assert.equal(newestItemDate(), undefined);
  // Compara como hora, não como texto: MUDOU_BR é "menor" no texto que MUDOU menos 1 h.
  const umaHoraAntes = new Date(ms(MUDOU) - 3600 * 1000).toISOString();
  assert.ok(MUDOU_BR < umaHoraAntes);
  assert.equal(newestItemDate(umaHoraAntes, MUDOU_BR), MUDOU_BR);
});

test("G1024.2: sem o campo, o catálogo não ganha a chave e o sitemap fica igual", async () => {
  const cat = await loadCatalog();
  for (const lista of [cat.singles, cat.sealed, cat.accessories]) {
    for (const p of lista) {
      assert.ok(!("siteChangedAt" in p), p.slug);
    }
  }
  const semCampo = await sitemap();
  // G1137: 685, sem a /singles/pagina/2, que saiu do sitemap.
  assert.equal(semCampo.length, 685);
  // Campo vazio, quebrado ou mais velho que tudo: o mesmo sitemap, linha por linha.
  for (const valor of ["", "quebrada", "2020-01-01T00:00:00Z"]) {
    const com = (l) => l.map((i) => ({ ...i, siteChangedAt: valor }));
    const mapa = await comCatalogo({ items: com(base.items), soldOut: com(base.soldOut) }, () => sitemap());
    assert.deepEqual(mapa, semCampo, `siteChangedAt "${valor}"`);
  }
});

for (const tipo of Object.keys(TIPOS)) {
  const { prefixo } = TIPOS[tipo];

  test(`G1024.3 ${tipo}: a mudança mais nova que o cadastro e o modelo vale, no texto original`, async (t) => {
    relogio(t);
    await comCatalogo(
      {
        items: [
          ...base.items,
          item(tipo, `teste-g1024-${tipo}-mudou`, { addedAt: CADASTRO, siteChangedAt: MUDOU_BR }),
          item(tipo, `teste-g1024-${tipo}-velha`, { addedAt: CADASTRO, siteChangedAt: "2026-02-01T00:00:00Z" }),
          item(tipo, `teste-g1024-${tipo}-so-mudou`, { siteChangedAt: MUDOU }),
          item(tipo, `teste-g1024-${tipo}-futuro`, { addedAt: CADASTRO, siteChangedAt: "2099-01-01T00:00:00Z" }),
        ],
      },
      async () => {
        const antes = Date.now();
        const mapa = await sitemap();
        const de = (slug) => {
          const linhas = porCaminho(mapa, `${prefixo}${slug}`);
          assert.equal(linhas.length, 1, slug);
          return linhas[0].lastModified;
        };
        assert.equal(de(`teste-g1024-${tipo}-mudou`), MUDOU_BR);
        assert.equal(de(`teste-g1024-${tipo}-velha`), CADASTRO);
        assert.equal(de(`teste-g1024-${tipo}-so-mudou`), MUDOU);
        // Futuro: fica "agora", nunca depois.
        const futuro = de(`teste-g1024-${tipo}-futuro`);
        assert.ok(ms(futuro) >= antes && ms(futuro) <= Date.now(), futuro);
      },
    );
  });

  test(`G1024.4 ${tipo}: entre lotes do mesmo produto, vale a mudança mais nova, nas duas ordens`, async (t) => {
    relogio(t);
    const sku = `teste|g1024|${tipo}-lotes`;
    const lote = (addedAt, siteChangedAt) => ({
      ...item(tipo, `teste-g1024-${tipo}-lotes`, { addedAt, ...(siteChangedAt === undefined ? {} : { siteChangedAt }) }),
      sku,
    });
    const casos = [
      // [lote a, lote b, esperado]
      [lote(CADASTRO, MUDOU_BR), lote(depois(20), new Date(ms(MUDOU) - 3600 * 1000).toISOString()), MUDOU_BR],
      [lote(CADASTRO, MUDOU), lote(depois(20)), MUDOU],
      [lote(CADASTRO, "quebrada"), lote(depois(20), MUDOU), MUDOU],
      [lote(CADASTRO), lote(depois(20)), undefined],
    ];
    for (const [a, b, esperado] of casos) {
      for (const ordem of [[a, b], [b, a]]) {
        const p = await comCatalogo({ items: [...base.items, ...ordem] }, async () => {
          const lista = (await loadCatalog())[tipo].filter((x) => x.sku === sku);
          assert.equal(lista.length, 1, "um produto só");
          return lista[0];
        });
        assert.equal(p.qty, 2);
        if (esperado === undefined) {
          assert.ok(!("siteChangedAt" in p), "sem a chave");
        } else {
          assert.equal(p.siteChangedAt, esperado);
        }
      }
    }
  });
}

test("G1024.5: o endereço repetido (G563) ainda escolhe pelo addedAt; a mudança é a de quem ficou", async (t) => {
    relogio(t);
  const viva = base.items.find((i) => i.kind !== "sealed" && i.kind !== "accessory");
  const esgotada = (slug, sku, extra) => ({ ...viva, sku, slug, qty: 0, ...extra });
  const cedo = depois(2);
  const tarde = depois(3);
  const casos = [
    // O cadastro mais novo fica, sem mudança; a mudança do outro não entra.
    [esgotada("teste-g1024-rep-a", "teste|g1024|a1", { addedAt: tarde }), esgotada("teste-g1024-rep-a", "teste|g1024|a2", { addedAt: cedo, siteChangedAt: MUDOU }), tarde],
    // O cadastro mais novo fica e tem mudança: ela vale.
    [esgotada("teste-g1024-rep-b", "teste|g1024|b1", { addedAt: tarde, siteChangedAt: MUDOU_BR }), esgotada("teste-g1024-rep-b", "teste|g1024|b2", { addedAt: cedo }), MUDOU_BR],
  ];
  for (const [a, b, esperado] of casos) {
    for (const ordem of [[a, b], [b, a]]) {
      await comCatalogo({ soldOut: [...base.soldOut, ...ordem] }, async () => {
        const mapa = await sitemap();
        const linhas = porCaminho(mapa, `/carta/${a.slug}`);
        assert.equal(linhas.length, 1);
        assert.equal(linhas[0].lastModified, esperado, a.slug);
      });
    }
  }
});
