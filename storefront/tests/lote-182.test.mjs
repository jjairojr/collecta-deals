import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 182 (G594 e G595). Regras em review/lotes/lote-182.md; desenho em design.md, "Lote 182".
// O catálogo é o recorte público do lote 168a, sem dado de cliente.
process.env.STOREFRONT_API = "https://collecta-deals-production.up.railway.app";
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

const { MODEL_UPDATED, pageLastModified } = await import("../lib/sitemap-dates.ts");
const { default: sitemap } = await import("../app/sitemap.ts");
const { HOME_GUIDE_SLUGS, homeGuides } = await import("../lib/home-guides.ts");
const { GUIDES, guidePath } = await import("../lib/guides.ts");

const ms = (at) => new Date(at).getTime();
const caminho = (url) => new URL(url).pathname;
const FIXAS = ["/loja", "/torneios", "/politica-de-devolucao", "/frete", "/termos", "/privacidade", "/sobre"];

test("182.1: lastmod é o mais recente entre o item e o modelo, nunca no futuro", () => {
  // G1030: as datas são contadas a partir do modelo, que muda com o lote.
  const dia = 24 * 3600 * 1000;
  const agora = new Date(ms(MODEL_UPDATED.produto) + 6.5 * dia);
  const novo = new Date(ms(MODEL_UPDATED.produto) + 4 * dia + 9.5 * 3600 * 1000).toISOString().replace(".000Z", "Z");
  // Item mais novo que o modelo: vale o item, no texto original.
  assert.equal(pageLastModified("produto", novo, agora), novo);
  // Item mais velho: vale o modelo.
  assert.equal(pageLastModified("produto", "2026-03-01T00:00:00Z", agora), MODEL_UPDATED.produto);
  // Sem data ou com data quebrada: vale o modelo.
  assert.equal(pageLastModified("lista", undefined, agora), MODEL_UPDATED.lista);
  assert.equal(pageLastModified("produto", "", agora), MODEL_UPDATED.produto);
  assert.equal(pageLastModified("produto", "ontem", agora), MODEL_UPDATED.produto);
  // Item com data no futuro: fica "agora", nunca depois.
  assert.equal(pageLastModified("produto", "2099-01-01T00:00:00Z", agora), agora.toISOString());
  // Modelo depois do "agora" (build antes do dia): também fica "agora".
  const antes = new Date("2026-12-01T00:00:00Z");
  assert.equal(pageLastModified("guia", undefined, antes), antes.toISOString());
});

test("182.2: as datas dos modelos são dias válidos e não estão no futuro", () => {
  for (const [modelo, dia] of Object.entries(MODEL_UPDATED)) {
    assert.match(dia, /^\d{4}-\d{2}-\d{2}$/, modelo);
    assert.ok(!Number.isNaN(ms(dia)), modelo);
    assert.ok(ms(dia) <= Date.now(), `${modelo} no futuro`);
  }
});

test("182.3: o sitemap tem o mesmo número de endereços, sem repetidos, e nenhuma data no futuro", async () => {
  catalogo = base;
  const mapa = await sitemap();
  // 686 é o número da main 474c1b17 com este catálogo.
  assert.equal(mapa.length, 686);
  const urls = mapa.map((u) => u.url);
  assert.deepEqual(urls.filter((u, i) => urls.indexOf(u) !== i), []);
  const agora = Date.now();
  for (const u of mapa) {
    if (u.lastModified !== undefined) {
      assert.ok(ms(u.lastModified) <= agora, `${u.url} no futuro`);
    }
  }
  // Páginas fixas seguem sem data; todo o resto tem.
  const semData = mapa.filter((u) => u.lastModified === undefined).map((u) => caminho(u.url)).sort();
  assert.deepEqual(semData, [...FIXAS].sort());
});

test("182.4: cada página leva a data do seu modelo ou a do item, a mais recente", async () => {
  catalogo = base;
  const mapa = await sitemap();
  const de = (path) => mapa.find((u) => caminho(u.url) === path);
  assert.equal(de("/").lastModified, MODEL_UPDATED.home);
  assert.equal(de("/singles").lastModified, MODEL_UPDATED.lista);
  assert.equal(de("/selado").lastModified, MODEL_UPDATED.lista);
  assert.equal(de("/guia").lastModified, MODEL_UPDATED.guia);
  for (const g of GUIDES) {
    const esperado = ms(g.updated) > ms(MODEL_UPDATED.guia) ? g.updated : MODEL_UPDATED.guia;
    assert.equal(de(guidePath(g)).lastModified, esperado, g.slug);
  }
  // Produto: nunca antes do addedAt nem do modelo.
  for (const item of base.items.filter((i) => i.addedAt)) {
    const prefixo = item.kind === "sealed" ? "/selado/" : item.kind === "accessory" ? "/acessorio/" : "/carta/";
    const linha = de(`${prefixo}${item.slug}`);
    if (!linha) {
      continue;
    }
    assert.ok(ms(linha.lastModified) >= ms(item.addedAt), item.slug);
    assert.ok(ms(linha.lastModified) >= ms(MODEL_UPDATED.produto), item.slug);
  }
});

test("182.5: o endereço repetido (G563) ainda escolhe pelo addedAt, e a data futura vira agora", async (t) => {
  // G1030: o relógio fica 7 dias depois do modelo, que é o dia do deploy.
  t.mock.timers.enable({ apis: ["Date"], now: ms(MODEL_UPDATED.produto) + 7 * 24 * 3600 * 1000 });
  const viva = base.items.find((i) => i.kind !== "sealed" && i.kind !== "accessory");
  const esgotada = (slug, addedAt, sku) => ({ ...viva, sku, slug, qty: 0, addedAt });
  // Os dois cadastros são mais novos que o modelo: se a escolha usasse a data já trocada, empatava.
  const cedo = new Date(ms(MODEL_UPDATED.produto) + 2 * 3600 * 1000).toISOString();
  const tarde = new Date(ms(MODEL_UPDATED.produto) + 3 * 3600 * 1000).toISOString();
  catalogo = {
    ...base,
    soldOut: [
      ...base.soldOut,
      esgotada("teste-182-repetida", tarde, "teste|182|a"),
      esgotada("teste-182-repetida", cedo, "teste|182|b"),
      esgotada("teste-182-futuro", "2099-01-01T00:00:00Z", "teste|182|c"),
    ],
  };
  try {
    const antes = Date.now();
    const mapa = await sitemap();
    const repetida = mapa.filter((u) => caminho(u.url) === "/carta/teste-182-repetida");
    assert.equal(repetida.length, 1);
    assert.equal(repetida[0].lastModified, tarde);
    const futuro = mapa.find((u) => caminho(u.url) === "/carta/teste-182-futuro");
    assert.ok(ms(futuro.lastModified) <= Date.now());
    assert.ok(ms(futuro.lastModified) >= antes);
  } finally {
    catalogo = base;
  }
});

test("182.6: a home tem os 4 guias do Designer, e nenhum dá 404", () => {
  const links = homeGuides();
  assert.deepEqual(
    links.map((l) => l.label),
    ["Booster box: quantos pacotes vêm", "Blister triplo ou quádruplo", "Pokémon 30 anos: os produtos", "Como começar no One Piece"],
  );
  // Se um slug sumir de GUIDES, este teste falha antes do link sumir da home.
  for (const { slug } of HOME_GUIDE_SLUGS) {
    const guia = GUIDES.find((g) => g.slug === slug);
    assert.ok(guia, `guia ${slug} não existe`);
  }
  assert.deepEqual(
    links.map((l) => l.href),
    [
      "/guia/booster-box-pokemon-quantos-pacotes",
      "/guia/blister-triplo-ou-quadruplo",
      "/guia/pokemon-30-anos-produtos",
      "/guia/como-comecar-one-piece-card-game",
    ],
  );
  // Sem preço, estoque, nota, "novo" ou "mais lido".
  assert.doesNotMatch(links.map((l) => l.label).join(" "), /R\$|estoque|nota|★|novo|mais lido/i);
});

test("182.7: o bloco fica entre Selados Pokémon e Outros selados, com sombra que existe", () => {
  const home = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
  const pokemon = home.indexOf('title="Selados Pokémon"');
  const guias = home.indexOf('title="Antes de comprar"');
  const outros = home.indexOf("{/* Outros selados */}");
  assert.ok(pokemon > 0 && pokemon < guias && guias < outros);
  const bloco = home.slice(guias - 200, outros);
  assert.match(bloco, /eyebrow="GUIAS DA COLLECTA"/);
  assert.match(bloco, /size="sm"/);
  assert.match(bloco, /href: "\/guia"/);
  assert.match(bloco, /homeGuides|guides\.map/);
  // .sticker já dá a sombra de 6px; um [--sh:4px] não vence a classe do arcade.css.
  assert.match(bloco, /arcade-press sticker/);
  assert.doesNotMatch(bloco, /\[--sh:/);
  // O sobretítulo vai na fonte pixel, sem acento.
  assert.doesNotMatch("GUIAS DA COLLECTA", /[^\x00-\x7F]/);
});
