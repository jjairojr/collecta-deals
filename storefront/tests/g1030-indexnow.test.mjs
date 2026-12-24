import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1030: o IndexNow manda a página de produto que entrou ou mudou, pela mesma data do
// sitemap, e grava uma linha de log. Só dado inventado: o catálogo é o recorte público do
// lote 168a, os itens abaixo são fictícios, e a api.indexnow.org nunca é chamada (o fetch
// é falso e só guarda o pedido).
process.env.STOREFRONT_API = "https://api.exemplo.test";
process.env.STOREFRONT_TOKEN = "teste";
const SEGREDO = "segredo-de-teste-g1030";

const base = JSON.parse(readFileSync(new URL("./catalogo-168a.json", import.meta.url), "utf8"));
let catalogo = base;
let indexnow = { pedidos: [], status: 200, falha: false };
globalThis.fetch = async (url, init) => {
  const u = new URL(String(url));
  if (u.host === "api.indexnow.org") {
    if (indexnow.falha) {
      throw new TypeError("fetch failed");
    }
    indexnow.pedidos.push(JSON.parse(init.body));
    return new Response("", { status: indexnow.status });
  }
  if (u.pathname === "/api/storefront") {
    return new Response(JSON.stringify(catalogo), { headers: { "content-type": "application/json" } });
  }
  return new Response("", { status: 404 });
};

const { MODEL_UPDATED } = await import("../lib/sitemap-dates.ts");
const { indexNowPaths, productChanged, ITEM_WINDOW_MS, MODEL_WINDOW_MS, BATCH } = await import("../lib/indexnow.ts");
const { loadCatalog } = await import("../lib/catalog.ts");
const { GUIDES, guidePath } = await import("../lib/guides.ts");
const { GET } = await import("../app/api/indexnow/route.ts");

const H = 3600 * 1000;
const MODELO = new Date(MODEL_UPDATED.produto).getTime();
// Uma semana depois do modelo: o modelo já não conta, só o item.
const SEMANA = MODELO + 7 * 24 * H;
const iso = (t) => new Date(t).toISOString().replace(".000Z", "Z");

const TIPOS = {
  singles: { game: "onepiece", gameLabel: "One Piece", name: "Carta G1030", set: "OP01", number: "OP01-998", condition: "NM", prefixo: "/carta/" },
  sealed: { kind: "sealed", game: "pokemon", gameLabel: "Pokémon", name: "Caixa G1030", set: "SEALED", number: "", prefixo: "/selado/" },
  accessories: { kind: "accessory", game: "acessorios", gameLabel: "Acessórios", name: "Fichário G1030", set: "ACESSORIO", number: "", prefixo: "/acessorio/" },
};
const item = (tipo, slug, extra) => {
  const { prefixo, ...campos } = TIPOS[tipo];
  return { ...campos, sku: `teste|g1030|${slug}`, slug, qty: 1, askBRL: 100, cardBRL: 115, askUSD: 0, ...extra };
};

async function comCatalogo(extra, fn) {
  catalogo = { ...base, ...extra };
  try {
    return await fn(await loadCatalog());
  } finally {
    catalogo = base;
  }
}

const produtos = (c) => [
  ...c.singles.map((p) => `/carta/${p.slug}`),
  ...c.sealed.map((p) => `/selado/${p.slug}`),
  ...c.accessories.map((p) => `/acessorio/${p.slug}`),
  ...c.soldOut.singles.map((p) => `/carta/${p.slug}`),
  ...c.soldOut.sealed.map((p) => `/selado/${p.slug}`),
  ...c.soldOut.accessories.map((p) => `/acessorio/${p.slug}`),
];

test("G1030.1: a data do item conta nas 26 h; a mais nova entre addedAt e siteChangedAt", () => {
  const agora = SEMANA;
  assert.equal(ITEM_WINDOW_MS, 26 * H);
  assert.equal(productChanged({ slug: "a", addedAt: iso(agora - 2 * H) }, agora), true);
  assert.equal(productChanged({ slug: "a", addedAt: iso(agora - 26 * H) }, agora), true);
  assert.equal(productChanged({ slug: "a", addedAt: iso(agora - 27 * H) }, agora), false);
  // Carta antiga que mudou: entra pela mudança.
  assert.equal(productChanged({ slug: "a", addedAt: iso(MODELO - 30 * 24 * H), siteChangedAt: iso(agora - 3 * H) }, agora), true);
  // Mudança velha não tira o cadastro novo.
  assert.equal(productChanged({ slug: "a", addedAt: iso(agora - 3 * H), siteChangedAt: iso(agora - 30 * 24 * H) }, agora), true);
  // Sem nenhuma data, ou com data quebrada: só o modelo, que já passou.
  assert.equal(productChanged({ slug: "a" }, agora), false);
  assert.equal(productChanged({ slug: "a", siteChangedAt: "ontem" }, agora), false);
});

test("G1030.2: a data do modelo conta nas 48 h, e depois não", () => {
  assert.equal(MODEL_WINDOW_MS, 48 * H);
  const velho = { slug: "a", addedAt: iso(MODELO - 30 * 24 * H) };
  assert.equal(productChanged(velho, MODELO + 10 * H), true);
  assert.equal(productChanged(velho, MODELO + 47 * H), true);
  assert.equal(productChanged(velho, MODELO + 49 * H), false);
  // Item de 30 h, depois do modelo, com o modelo ainda nas 48 h: o modelo ainda manda a página.
  assert.equal(productChanged({ slug: "a", addedAt: iso(MODELO + 10 * H) }, MODELO + 40 * H), true);
  // Mudou às 05h UTC do dia do modelo: o cron do dia seguinte (34 h) ainda manda, com o
  // título novo.
  const madrugada = { slug: "a", addedAt: iso(MODELO - 30 * 24 * H), siteChangedAt: iso(MODELO + 5 * H) };
  assert.equal(productChanged(madrugada, MODELO + 34 * H), true);
  // Passadas as 48 h do modelo, só a data do item conta.
  assert.equal(productChanged(madrugada, MODELO + 49 * H), false);
  assert.equal(productChanged({ slug: "a", siteChangedAt: iso(MODELO + 30 * H) }, MODELO + 49 * H), true);
  assert.equal(productChanged({ slug: "a", siteChangedAt: iso(MODELO + 22 * H) }, MODELO + 49 * H), false);
});

test("G1030.3: uma semana depois do modelo, selado e acessório parados ficam de fora", async () => {
  await comCatalogo({}, async (c) => {
    const { paths, counts } = indexNowPaths(c, SEMANA);
    const lista = new Set(paths);
    for (const p of produtos(c)) {
      assert.equal(lista.has(p), false, p);
    }
    assert.equal(counts.cartas + counts.selados + counts.acessorios + counts.esgotados, 0);
    // As entradas e as listas continuam todo dia.
    for (const p of ["/", "/selado", "/singles", "/cartinhas-pokemon"]) {
      assert.ok(lista.has(p), p);
    }
    assert.ok(c.sealed.length > 0 && c.accessories.length > 0);
    assert.equal(paths.length, new Set(paths).size);
  });
});

test("G1030.4: com o modelo novo, toda página de produto entra, em estoque e esgotada", async () => {
  // O recorte não tem acessório esgotado: entra um inventado, parado há um mês.
  const acessorio = item("accessories", "teste-g1030-acessorio-esgotado", { qty: 0, addedAt: iso(MODELO - 30 * 24 * H) });
  await comCatalogo({ soldOut: [...base.soldOut, acessorio] }, async (c) => {
    const { paths, counts } = indexNowPaths(c, MODELO + 10 * H);
    const lista = new Set(paths);
    const todos = produtos(c);
    assert.ok(c.soldOut.singles.length > 0 && c.soldOut.sealed.length > 0);
    assert.deepEqual(c.soldOut.accessories.map((p) => p.slug), ["teste-g1030-acessorio-esgotado"]);
    assert.ok(lista.has("/acessorio/teste-g1030-acessorio-esgotado"));
    for (const p of todos) {
      assert.ok(lista.has(p), p);
    }
    assert.equal(counts.cartas, c.singles.length);
    assert.equal(counts.selados, c.sealed.length);
    assert.equal(counts.acessorios, c.accessories.length);
    assert.equal(counts.esgotados, c.soldOut.singles.length + c.soldOut.sealed.length + c.soldOut.accessories.length);
  });
});

test("G1030.5: carta, selado, acessório e esgotado que mudaram entram; os parados não", async () => {
  const agora = SEMANA;
  const velho = iso(MODELO - 30 * 24 * H);
  const mudou = iso(agora - 5 * H);
  const items = [...base.items];
  for (const tipo of Object.keys(TIPOS)) {
    items.push(item(tipo, `teste-g1030-${tipo}-mudou`, { addedAt: velho, siteChangedAt: mudou }));
    items.push(item(tipo, `teste-g1030-${tipo}-parado`, { addedAt: velho, siteChangedAt: velho }));
  }
  const esgotado = (slug, siteChangedAt) => item("singles", slug, { qty: 0, addedAt: velho, siteChangedAt });
  await comCatalogo(
    { items, soldOut: [...base.soldOut, esgotado("teste-g1030-vendida-hoje", mudou), esgotado("teste-g1030-vendida-antes", velho)] },
    async (c) => {
      const lista = new Set(indexNowPaths(c, agora).paths);
      for (const [tipo, { prefixo }] of Object.entries(TIPOS)) {
        assert.ok(lista.has(`${prefixo}teste-g1030-${tipo}-mudou`), tipo);
        assert.equal(lista.has(`${prefixo}teste-g1030-${tipo}-parado`), false, tipo);
      }
      assert.ok(c.soldOut.singles.some((p) => p.slug === "teste-g1030-vendida-hoje"));
      assert.ok(lista.has("/carta/teste-g1030-vendida-hoje"));
      assert.equal(lista.has("/carta/teste-g1030-vendida-antes"), false);
    },
  );
});

test("G1030.6: sem siteChangedAt, a carta segue a regra de hoje, pelo addedAt", async () => {
  const agora = SEMANA;
  const items = [
    ...base.items,
    item("singles", "teste-g1030-nova", { addedAt: iso(agora - 4 * H) }),
    item("singles", "teste-g1030-antiga", { addedAt: iso(agora - 40 * H) }),
  ];
  await comCatalogo({ items }, async (c) => {
    const lista = new Set(indexNowPaths(c, agora).paths);
    assert.ok(lista.has("/carta/teste-g1030-nova"));
    assert.equal(lista.has("/carta/teste-g1030-antiga"), false);
  });
});

// A rota inteira, com o relógio parado e o fetch falso.
async function rodar(t, agora, { cabecalho = `Bearer ${SEGREDO}`, segredo = SEGREDO } = {}) {
  t.mock.timers.enable({ apis: ["Date"], now: agora });
  const info = t.mock.method(console, "info", () => {});
  const warn = t.mock.method(console, "warn", () => {});
  const antes = process.env.CRON_SECRET;
  if (segredo === null) {
    delete process.env.CRON_SECRET;
  } else {
    process.env.CRON_SECRET = segredo;
  }
  try {
    const headers = cabecalho ? { authorization: cabecalho } : {};
    const res = await GET(new Request("https://collectatcg.com.br/api/indexnow", { headers }));
    const linhas = (m) => m.mock.calls.map((c) => c.arguments.join(" "));
    return { res, info: linhas(info), warn: linhas(warn) };
  } finally {
    if (antes === undefined) {
      delete process.env.CRON_SECRET;
    } else {
      process.env.CRON_SECRET = antes;
    }
  }
}

test("G1030.7: a rota manda a lista do dia e grava uma linha só com contagens", async (t) => {
  indexnow = { pedidos: [], status: 200, falha: false };
  const items = [...base.items, item("singles", "teste-g1030-rota", { addedAt: iso(SEMANA - 30 * 24 * H), siteChangedAt: iso(SEMANA - H) })];
  catalogo = { ...base, items };
  try {
    const { res, info, warn } = await rodar(t, SEMANA);
    assert.equal(res.status, 200);
    const corpo = await res.json();
    assert.equal(indexnow.pedidos.length, 1);
    const urls = indexnow.pedidos[0].urlList.map((u) => new URL(u).pathname);
    assert.equal(corpo.submitted, urls.length);
    assert.deepEqual(corpo.statuses, [200]);
    assert.ok(urls.includes("/carta/teste-g1030-rota"));
    // Selado e acessório parados já não vão todo dia.
    const c = await loadCatalog();
    assert.ok(c.sealed.length > 0 && c.accessories.length > 0);
    for (const p of [...c.sealed.map((s) => `/selado/${s.slug}`), ...c.accessories.map((a) => `/acessorio/${a.slug}`)]) {
      assert.equal(urls.includes(p), false, p);
    }
    assert.equal(warn.length, 0);
    assert.equal(info.length, 1);
    const linha = info[0];
    assert.match(linha, /^indexnow \{/);
    const campos = JSON.parse(linha.slice("indexnow ".length));
    assert.equal(campos.enviadas, urls.length);
    assert.equal(campos.cartas, 1);
    assert.deepEqual(campos.status, [200]);
    // Nada de URL, nome, chave ou segredo no log.
    assert.doesNotMatch(linha, /\/carta\/|collectatcg|teste-g1030|Carta G1030/);
    assert.doesNotMatch(linha, new RegExp(SEGREDO));
    assert.doesNotMatch(linha, new RegExp(indexnow.pedidos[0].key));
  } finally {
    catalogo = base;
  }
});

test("G1030.8: status fora de 200 e 202 e falha de rede saem como aviso", async (t) => {
  await t.test("202 é sucesso", async (t) => {
    indexnow = { pedidos: [], status: 202, falha: false };
    const { info, warn } = await rodar(t, SEMANA);
    assert.equal(info.length, 1);
    assert.equal(warn.length, 0);
  });
  await t.test("403 vira aviso", async (t) => {
    indexnow = { pedidos: [], status: 403, falha: false };
    const { res, info, warn } = await rodar(t, SEMANA);
    assert.equal(res.status, 200);
    assert.equal(info.length, 0);
    assert.equal(warn.length, 1);
    assert.match(warn[0], /"status":\[403\]/);
  });
  await t.test("rede caída: 502 e aviso", async (t) => {
    indexnow = { pedidos: [], status: 200, falha: true };
    const { res, info, warn } = await rodar(t, SEMANA);
    assert.equal(res.status, 502);
    assert.equal(info.length, 0);
    assert.equal(warn.length, 1);
    assert.match(warn[0], /"erro":"rede"/);
    // Nada de URL, nome, chave ou segredo no log da rede caída.
    assert.doesNotMatch(warn[0], /\/carta\/|\/selado\/|\/acessorio\/|\/guia\/|https?:|collectatcg|indexnow\.org|"\/"/);
    assert.doesNotMatch(warn[0], new RegExp(SEGREDO));
  });
});

test("G1030.9: sem segredo é 503 com aviso; cabeçalho errado é 401 sem enviar", async (t) => {
  await t.test("sem segredo", async (t) => {
    indexnow = { pedidos: [], status: 200, falha: false };
    const { res, warn } = await rodar(t, SEMANA, { segredo: null });
    assert.equal(res.status, 503);
    assert.equal(indexnow.pedidos.length, 0);
    assert.equal(warn.length, 1);
    assert.match(warn[0], /sem-segredo/);
  });
  await t.test("cabeçalho errado", async (t) => {
    indexnow = { pedidos: [], status: 200, falha: false };
    const { res, info, warn } = await rodar(t, SEMANA, { cabecalho: "Bearer outro" });
    assert.equal(res.status, 401);
    assert.equal(indexnow.pedidos.length, 0);
    assert.equal(info.length + warn.length, 0);
  });
});

test("G1030.10: com o modelo novo a rota manda todo produto, em lotes de 10.000", async (t) => {
  assert.equal(BATCH, 10_000);
  indexnow = { pedidos: [], status: 200, falha: false };
  const muitas = Array.from({ length: BATCH }, (_, i) => item("singles", `teste-g1030-lote-${i}`, { sku: `teste|g1030|lote|${i}`, addedAt: iso(MODELO - 30 * 24 * H) }));
  catalogo = { ...base, items: [...base.items, ...muitas] };
  try {
    const { res } = await rodar(t, MODELO + 10 * H);
    const corpo = await res.json();
    assert.ok(corpo.submitted > BATCH);
    assert.equal(indexnow.pedidos.length, 2);
    assert.equal(indexnow.pedidos[0].urlList.length, BATCH);
    assert.equal(indexnow.pedidos[1].urlList.length, corpo.submitted - BATCH);
    const urls = new Set(indexnow.pedidos.flatMap((p) => p.urlList.map((u) => new URL(u).pathname)));
    assert.ok(urls.has("/carta/teste-g1030-lote-0") && urls.has(`/carta/teste-g1030-lote-${BATCH - 1}`));
    assert.deepEqual(corpo.statuses, [200, 200]);
  } finally {
    catalogo = base;
  }
});

test("G1030.11: guia vai nas 26 h do updated, não nas 48 h", () => {
  const guia = [...GUIDES].sort((a, b) => b.updated.localeCompare(a.updated))[0];
  const dia = Date.parse(guia.updated);
  const de = (agora) => indexNowPaths({ singles: [], sealed: [], accessories: [], soldOut: { singles: [], sealed: [], accessories: [] }, games: [] }, agora);
  assert.ok(de(dia + 20 * H).paths.includes(guidePath(guia)));
  assert.ok(de(dia + 20 * H).counts.guias >= 1);
  assert.equal(de(dia + 30 * H).paths.includes(guidePath(guia)), false);
  assert.equal(de(dia + 30 * H).counts.guias, 0);
});

test("G1030.12: um caminho repetido vai uma vez só", async () => {
  // Selado inventado com o mesmo endereço da prateleira do jogo, que já vai todo dia.
  const repetido = item("sealed", "pokemon", { sku: "teste|g1030|repetido", addedAt: iso(SEMANA - 2 * H) });
  await comCatalogo({ items: [...base.items, repetido] }, async (c) => {
    const { paths, counts } = indexNowPaths(c, SEMANA);
    assert.ok(c.sealed.some((p) => p.slug === "pokemon"));
    assert.equal(counts.selados, 1);
    assert.equal(paths.filter((p) => p === "/selado/pokemon").length, 1);
    assert.equal(paths.length, new Set(paths).size);
  });
});
