import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1246: o guia de presente vira "Presente Pokémon até R$ 100", o ano todo, em
// /guia/presente-pokemon-ate-100. O endereço antigo leva a ele com 308. A prateleira vai até
// R$ 100, sem piso, do mais caro para o mais barato. No llms.txt e no llms-full.txt, até 8
// produtos dela, com o preço lido do catálogo.
// G1247: os títulos das ETB começam com "ETB" e cabem em 60, só em lib/titles.ts.

const { GUIDES, guideBySlug, guideFaq, guideMeta, shelfProducts } = await import("../lib/guides.ts");
const { GIFT_GUIDE_SLUG } = await import("../lib/gift-pickup.ts");
const { giftShelf, GIFT_SHELF_SHOWN } = await import("../lib/gift-search.ts");
const { llmsLines, GIFT_LLMS_SHOWN } = await import("../lib/llms.ts");
const { brl } = await import("../lib/format.ts");
const { sealedProductTitle, TITLE_MAX } = await import("../lib/titles.ts");
const { default: nextConfig } = await import("../next.config.mjs");

const le = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");
const guia = guideBySlug(GIFT_GUIDE_SLUG);

const sealed = (slug, name, reais, extra = {}) => ({
  kind: "sealed", game: "pokemon", gameLabel: "Pokémon", set: "", language: "Português", qty: 2,
  slug, name, price: Math.round(reais * 100), ...extra,
});
const catalogOf = (list) => ({
  sealed: list,
  singles: [],
  accessories: [],
  soldOut: { singles: [], sealed: [], accessories: [] },
  redirects: new Map(),
  games: [],
  navGames: [],
  live: false,
  freeShippingMinBRL: 0,
});
// Nomes inventados, no formato do ar.
const LIST = [
  sealed("box-darkrai", "(PT-BR) Box Mega Forças Mega Darkrai", 119.9),
  sealed("mini-lata", "(PT-BR) Mini Lata - Celebração de 30 Anos", 90),
  sealed("exato-100", "(PT-BR) Box Teste Cem Exato", 100),
  sealed("acima-100", "(PT-BR) Box Teste Cem e Um Centavo", 100.01),
  sealed("liga", "(PT-BR) Baralho Batalha de Liga Teste", 99),
  sealed("desafio", "(PT-BR) Desafio Estratégico - Megaevolução", 99),
  sealed("ing", "(ING) Box Inglês Teste", 95, { language: "Inglês" }),
  sealed("fora", "(PT-BR) Box Vem de Fora", 95, { shipsFrom: "EUA" }),
  sealed("pacote", "(PT-BR) Pacote Avulso Teste", 25),
  sealed("blister-45", "(PT-BR) Blister Quádruplo Megaevolução", 45),
  sealed("blister-30", "(PT-BR) Blister Unitário Teste", 30),
  sealed("quadruplo-70", "(PT-BR) Blister Quádruplo Teste", 70),
  sealed("lata-80", "(PT-BR) Lata Teste", 80),
  sealed("baralho-60", "(PT-BR) Baralho Batalha Teste", 60),
  sealed("kit-55", "(PT-BR) Kit Teste", 55),
];
const ORDEM = ["exato-100", "mini-lata", "lata-80", "quadruplo-70", "baralho-60", "kit-55", "blister-45", "blister-30", "pacote"];

test("G1246.1 /guia/presente-pokemon dá 308 para o endereço novo, e o slug sai de uma constante só", async () => {
  assert.equal(GIFT_GUIDE_SLUG, "presente-pokemon-ate-100");
  assert.equal(guia.slug, GIFT_GUIDE_SLUG);
  const redirects = await nextConfig.redirects();
  const r = redirects.find((x) => x.source === "/guia/presente-pokemon");
  assert.ok(r, "sem o redirect do guia antigo");
  // permanent: true é o 308 do Next. Sem `has` e sem `?` no destino, a query vai junto.
  assert.equal(r.permanent, true);
  assert.equal(r.destination, `/guia/${GIFT_GUIDE_SLUG}`);
  assert.equal(r.has, undefined);
  assert.doesNotMatch(r.destination, /\?/);
  // O endereço novo não é a origem de outro redirect.
  assert.equal(redirects.filter((x) => x.source.startsWith(`/guia/${GIFT_GUIDE_SLUG}`)).length, 0);
});

test("G1246.2 título, h1 e description novos, sem Natal no guia nem no llms", () => {
  assert.equal(guia.title, "Presente Pokémon até R$ 100: o que comprar");
  assert.equal(guia.metaTitle, "Presente Pokémon até R$ 100: o que comprar");
  assert.equal(guia.christmasMeta, undefined);
  // O mesmo title e a mesma description em qualquer dia, também antes do Natal.
  for (const hoje of ["2026-12-20T10:00:00", "2026-12-24T21:00:00", "2026-12-26T10:00:00", "2027-07-01T10:00:00"]) {
    assert.deepEqual(guideMeta(guia, hoje), { metaTitle: guia.metaTitle, description: guia.description }, hoje);
    assert.deepEqual(guideFaq(guia, hoje), guia.faq, hoje);
  }
  assert.doesNotMatch(JSON.stringify(guia), /natal/i);
  const linhas = llmsLines(catalogOf(LIST), "2026-12-26").join("\n");
  const guiaNoLlms = linhas.slice(linhas.indexOf(guia.title));
  assert.doesNotMatch(guiaNoLlms.slice(0, guiaNoLlms.indexOf("\n- [", 1)), /natal/i);
  // O llms-full repete as perguntas do guia com guideFaq.
  assert.doesNotMatch(guideFaq(guia, "2026-12-20T10:00:00").map((f) => f.q + f.a).join(" "), /natal/i);
  assert.match(le("app/llms-full.txt/route.ts"), /const lines = llmsLines\(catalog\);/);
});

test("G1246.3 prateleira: Português em estoque até R$ 100, sem piso, do mais caro ao mais barato", () => {
  assert.equal(guia.shelf.title, "Presentes até R$\u00a0100");
  assert.equal(guia.shelf.order, "desc");
  const list = shelfProducts(guia.shelf, LIST, []);
  assert.deepEqual(list.map((s) => s.slug), ORDEM);
  // Só este guia muda de ordem; os outros seguem do mais barato.
  assert.deepEqual(GUIDES.filter((g) => g.shelf?.order).map((g) => g.slug), [GIFT_GUIDE_SLUG]);
});

test("G1246.4 busca \"presente\": a mesma prateleira, com o mesmo título, os 4 mais caros até R$ 100", () => {
  const shelf = giftShelf("presente", catalogOf(LIST));
  assert.equal(shelf.title, guia.shelf.title);
  assert.equal(GIFT_SHELF_SHOWN, 4);
  assert.deepEqual(shelf.list.map((s) => s.slug), ORDEM.slice(0, 4));
});

test("G1246.5 llms: até 8 produtos debaixo do guia, com link do produto e o Pix do catálogo", () => {
  const linhas = llmsLines(catalogOf(LIST), "2026-12-26");
  const i = linhas.findIndex((l) => l.startsWith(`- [${guia.title}](`));
  assert.ok(i >= 0, "sem a linha do guia");
  assert.match(linhas[i], new RegExp(`/guia/${GIFT_GUIDE_SLUG}\\)`));
  const produtos = [];
  for (let j = i + 1; linhas[j]?.startsWith("  - ["); j++) produtos.push(linhas[j]);
  assert.equal(GIFT_LLMS_SHOWN, 8);
  assert.equal(produtos.length, 8);
  ORDEM.slice(0, 8).forEach((slug, k) => {
    const item = LIST.find((s) => s.slug === slug);
    assert.equal(produtos[k], `  - [${item.name}](https://www.collectatcg.com.br/selado/${slug}): ${brl(item.price)} no Pix`);
  });
  // Os outros guias não levam lista.
  assert.equal(linhas.filter((l) => l.startsWith("  - [")).length, 8);
  // Sem produto na faixa, só a linha do guia.
  const vazio = llmsLines(catalogOf(LIST.filter((s) => s.price > 10000)), "2026-12-26");
  const k = vazio.findIndex((l) => l.startsWith(`- [${guia.title}](`));
  assert.ok(k >= 0);
  assert.doesNotMatch(vazio[k + 1] ?? "", /^ {2}- \[/);
  // O preço muda no catálogo, a linha muda junto: nada escrito à mão.
  const caro = LIST.map((s) => (s.slug === "mini-lata" ? { ...s, price: 8990 } : s));
  assert.ok(llmsLines(catalogOf(caro), "2026-12-26").some((l) => l.includes(`/selado/mini-lata): ${brl(8990)} no Pix`)));
});

test("G1246.6 os lugares que abriam o guia leem a constante, sem passar pelo 308", () => {
  for (const arquivo of ["app/page.tsx", "app/selado/page.tsx", "components/search/NoResults.tsx", "lib/game-hubs.ts", "lib/gift-search.ts", "lib/llms.ts"]) {
    const src = le(arquivo);
    assert.match(src, /GIFT_GUIDE_SLUG/, arquivo);
    assert.doesNotMatch(src, /["'`/]presente-pokemon["'`/]/, arquivo);
  }
  assert.doesNotMatch(le("lib/guides.ts").replace(/\/\/.*$/gm, ""), /["'`/]presente-pokemon["'`/]/);
});

// Os nomes das ETB no ar em 26/12 (cadastro, sem mudança).
const etb = (slug, name, language, headline = name) => ({ kind: "sealed", game: "pokemon", gameLabel: "Pokémon", set: "", language, slug, name, headline });
// G1321 (main 8338dd52): as 3 ETB Pokémon Center ganharam o "O que vem" com 11 pacotes, e pacotes não saem
// do title, nem acima de 60. Ficam fora da lista de 60, no G1247.1b, com o mesmo title da main.
// No ar vale o title fixo da G1317 (lib/sealed-names.ts).
const PCS = [
  [etb("fogo-pc", "Coleção Treinador Avançado - Megaevolução 2 - Fogo Fantasmagórico - Pokémon Center", "Inglês"),
    "ETB Fogo Fantasmagórico Pokémon Center (11 pacotes) | Collecta"],
  [etb("herois-pc", "Coleção Treinador Avançado - Megaevolução 2.5 - Heróis Excelsos - Pokémon Center", "Inglês"),
    "ETB Heróis Excelsos Pokémon Center (11 pacotes) | Collecta"],
  [etb("30-pc", "Coleção Treinador Avançado - Celebração de 30 Anos - Pokémon Center", "Inglês"),
    "ETB Celebração de 30 Anos Pokémon Center (11 pacotes) | Collecta"],
];
const ETBS = [
  [etb("pitch-black", "Elite Trainer Box Pitch Black", "Inglês"),
    "ETB Pitch Black – Elite Trainer Box · Pokémon | Collecta"],
  [etb("reinado-delta", "Coleção Treinador Avançado (ETB) - Megaevolução 6 - Reinado Delta", "Português",
    "Elite Trainer Box Coleção Treinador Avançado - Megaevolução 6 - Reinado Delta"),
  "ETB Reinado Delta (9 pacotes) – Elite Trainer Box | Collecta"],
  // G1221: a marca e os pacotes ficam; com eles, "– Elite Trainer Box" não cabe em 60 nestas.
  [etb("prismaticas", "Coleção Treinador Avançado - Escarlate e Violeta 8.5 - Evoluções Prismáticas", "Inglês"),
    "ETB Evoluções Prismáticas (9 pacotes) | Collecta"],
  [etb("30-ing", "Coleção Treinador Avançado - Celebração de 30 Anos", "Inglês"),
    "ETB Celebração de 30 Anos (9 pacotes) | Collecta"],
];

test("G1247.1 toda ETB começa com \"ETB\", leva \"Elite Trainer Box\" quando cabe com a marca (G1221), e tem até 60", () => {
  for (const [item, esperado] of ETBS) {
    const t = sealedProductTitle(item).absolute;
    assert.equal(t, esperado, item.slug);
    assert.ok(t.startsWith("ETB "), item.slug);
    assert.ok(t.endsWith(" | Collecta"), item.slug);
    assert.ok(t.length <= TITLE_MAX, `${item.slug}: ${t.length}`);
  }
});

test("G1247.1b as 3 ETB Pokémon Center guardam os 11 pacotes (G1321) e, sem espaço, não levam \"Elite Trainer Box\"", () => {
  for (const [item, esperado] of PCS) {
    const t = sealedProductTitle(item).absolute;
    assert.equal(t, esperado, item.slug);
    assert.ok(t.startsWith("ETB "), item.slug);
    assert.doesNotMatch(t, /Elite Trainer Box|Coleção Treinador Avançado/, item.slug);
  }
});

test("G1247.2 sem caber nem com \"Elite Trainer Box\", fica \"ETB\" na frente com o idioma", () => {
  const longo = etb("longo", "Coleção Treinador Avançado - Megaevolução 9 - Coleção de Nome Bem Comprido - Pokémon Center", "Inglês");
  const t = sealedProductTitle(longo).absolute;
  assert.ok(t.startsWith("ETB Coleção de Nome Bem Comprido Pokémon Center"), t);
  assert.ok(t.length <= TITLE_MAX, `${t} (${t.length})`);
  assert.doesNotMatch(t, /Elite Trainer Box|Coleção Treinador Avançado/);
});

test("G1247.3 a mudança fica em lib/titles.ts; o nome do cadastro e a description não mudam", () => {
  const src = le("lib/titles.ts");
  assert.match(src, /const ETB_EN = "Elite Trainer Box";/);
  for (const [item] of [...PCS, ...ETBS]) {
    const antes = JSON.stringify(item);
    sealedProductTitle(item);
    assert.equal(JSON.stringify(item), antes, item.slug);
  }
});
