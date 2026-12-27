import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1158: no carrinho, a foto e o nome levam à página do item, e o "Continuar comprando ›" fica
// junto do que falta para o frete grátis. G1162: a linha do carrinho e o aviso de adicionado
// usam o nome limpo da G1110, para o par Foil e normal não aparecer com o mesmo nome.
// Catálogo inventado, em cima do catalogo-168a.

const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const base = JSON.parse(readFileSync(new URL("./catalogo-168a.json", import.meta.url), "utf8"));

const carta = (slug, extra) => ({
  sku: `single|teste|${slug}`,
  slug,
  game: "onepiece",
  gameLabel: "One Piece",
  qty: 1,
  askBRL: 20,
  askUSD: 4,
  cardBRL: 22,
  condition: "NM",
  addedAt: "2026-12-20T10:00:00Z",
  ...extra,
});

const NOVAS = [
  carta("teste-capitao-045-op99-045-foil-nm", { name: "Capitão Teste (045)", number: "OP99-045", set: "OP99", variant: "Foil" }),
  carta("teste-capitao-045-op99-045-nm", { name: "Capitão Teste (045)", number: "OP99-045", set: "OP99" }),
];
const catalogo = { ...base, items: [...base.items, ...NOVAS] };
process.env.STOREFRONT_API = "https://teste.invalid";
process.env.STOREFRONT_TOKEN = "teste";
globalThis.fetch = async (url) =>
  new URL(String(url)).pathname === "/api/storefront"
    ? new Response(JSON.stringify(catalogo), { headers: { "content-type": "application/json" } })
    : new Response("", { status: 404 });

const { keepShoppingHref, lineHref, lineTitle, openSetPaths } = await import("../lib/cart-links.ts");
const { singleToCartLine, sealedToCartLine } = await import("../lib/cart-lines.ts");
const { savedCart } = await import("../lib/cart-add.ts");
const { setPath } = await import("../lib/sets.ts");
const { loadCatalog } = await import("../lib/catalog.ts");
const cat = await loadCatalog();
const por = (slug) => {
  const s = cat.singles.find((p) => p.slug === slug);
  assert.ok(s, `carta ${slug} no catálogo`);
  return s;
};
const foil = por("teste-capitao-045-op99-045-foil-nm");
const normal = por("teste-capitao-045-op99-045-nm");
const abertas = openSetPaths(cat.singles);
const jogos = { [foil.sku]: "onepiece", [normal.sku]: "onepiece", "sku-selado": "pokemon", "sku-acessorio": "pokemon", "sku-estranho": "xyz" };
const linha = (kind, sku, meta = "") => ({ kind, sku, meta });

test("G1162.1: o par Foil e normal fica com dois nomes no carrinho, e o do cadastro não muda", () => {
  const a = singleToCartLine(foil);
  const b = singleToCartLine(normal);
  assert.equal(a.name, b.name, "o nome do cadastro fica como está");
  assert.equal(lineTitle(a), "Capitão Teste OP99-045 Foil");
  assert.equal(lineTitle(b), "Capitão Teste OP99-045");
  assert.notEqual(lineTitle(a), lineTitle(b));
});

test("G1162.2: linha salva antes, sem o nome limpo, fica com o do cadastro; o nome limpo volta do salvo", () => {
  assert.equal(lineTitle({ name: "Selado X" }), "Selado X");
  assert.equal(lineTitle({ name: "Selado X", title: "" }), "Selado X");
  const salva = { ...singleToCartLine(foil), qty: 1 };
  assert.equal(savedCart(JSON.stringify([salva]))[0].title, "Capitão Teste OP99-045 Foil");
  const { title, ...antiga } = salva;
  assert.equal(savedCart(JSON.stringify([antiga])).length, 1);
  assert.equal(savedCart(JSON.stringify([{ ...salva, title: 5 }])).length, 0, "título que não é texto não entra");
});

test("G1162.3: a linha do carrinho, o item tirado, o Tirar e o aviso de adicionado usam o nome limpo", () => {
  const v = le("components/cart/CartView.tsx");
  const toast = le("components/cart/CartToast.tsx");
  assert.ok(!/\bl\.name\b|\bt\.line\.name\b/.test(v));
  assert.ok(!/shown\.name/.test(toast));
  assert.equal((toast.match(/\{lineTitle\(shown\)\}/g) ?? []).length, 3, "as duas linhas do nome e o texto do leitor de tela");
  // O nome limpo vem de onde a carta entra: a lista, a página da carta e o cart.tsx guardam.
  assert.match(le("lib/cart-lines.ts"), /name: item\.name,\s*title: cardName\(item\),/);
  assert.match(le("components/product/SingleDetailView.tsx"), /title: cardName\(item\),/);
  assert.match(le("lib/cart.tsx"), /title: line\.title,/);
});

test("G1158.1: a linha leva à página do item: carta, selado, kit e acessório", () => {
  assert.equal(lineHref({ kind: "single", slug: "teste-capitao-045-op99-045-foil-nm" }), "/carta/teste-capitao-045-op99-045-foil-nm");
  assert.equal(lineHref({ kind: "sealed", slug: "booster-x" }), "/selado/booster-x");
  assert.equal(lineHref({ kind: "accessory", slug: "sleeve-x" }), "/acessorio/sleeve-x");
  assert.equal(lineHref(sealedToCartLine({ slug: "booster-x", sku: "kit", kind: "sealed", name: "B", set: "", meta: "", price: 1 }, 1)), "/selado/booster-x");
});

test("G1158.2: a foto e o nome da linha são o mesmo link; a foto fica fora do Tab", () => {
  const v = le("components/cart/CartView.tsx");
  assert.match(v, /<Link\s+href=\{lineHref\(l\)\}\s+tabIndex=\{-1\}\s+aria-hidden="true"[^>]*>\s*<ArtPlaceholder/);
  assert.match(v, /<Link\s+href=\{lineHref\(l\)\}\s+className="font-display line-clamp-3[^"]*sm:line-clamp-2[^"]*"\s*>\s*\{lineTitle\(l\)\}\s*<\/Link>/);
});

test("G1158.3: o Continuar comprando vai à coleção da última carta que ainda abre", () => {
  const op99 = setPath("onepiece", "OP99");
  assert.ok(abertas.includes(op99));
  const c = linha("single", foil.sku, singleToCartLine(foil).meta);
  assert.equal(keepShoppingHref([linha("sealed", "sku-selado"), c], jogos, abertas), op99);
  assert.equal(keepShoppingHref([c, linha("sealed", "sku-selado")], jogos, abertas), op99, "a carta vale mesmo com selado depois");
  // Duas cartas de coleções diferentes: vale a última que entrou.
  const outra = cat.singles.find((s) => s.game === "onepiece" && s.set && s.set !== "OP99");
  assert.ok(outra && abertas.includes(setPath("onepiece", outra.set)));
  const o = linha("single", outra.sku, singleToCartLine(outra).meta);
  const comOutra = { ...jogos, [outra.sku]: "onepiece" };
  assert.equal(keepShoppingHref([o, c], comOutra, abertas), op99);
  assert.equal(keepShoppingHref([c, o], comOutra, abertas), setPath("onepiece", outra.set));
  // Coleção sem carta à venda não abre: vai à lista do jogo, sem 404.
  assert.equal(keepShoppingHref([linha("single", foil.sku, "OP98 · OP98-001")], jogos, abertas), "/singles/onepiece");
  assert.equal(keepShoppingHref([linha("single", foil.sku, "OP99-045 · Foil")], jogos, abertas), "/singles/onepiece", "sem sigla no meta");
  assert.equal(keepShoppingHref([linha("single", "sku-sumiu", "OP99 · OP99-045")], jogos, abertas), "/singles");
});

test("G1158.4: sem carta, os selados ou os acessórios do último item; carrinho vazio, as cartas", () => {
  assert.equal(keepShoppingHref([linha("sealed", "sku-selado")], jogos, abertas), "/selado/pokemon");
  assert.equal(keepShoppingHref([linha("sealed", "sku-estranho")], jogos, abertas), "/selado");
  assert.equal(keepShoppingHref([linha("sealed", "sku-selado"), linha("accessory", "sku-acessorio")], jogos, abertas), "/acessorios");
  assert.equal(keepShoppingHref([], jogos, abertas), "/singles");
});

test("G1158.5: o link fica junto da falta do frete grátis, nos reais e no envelope, e a frase da falta não muda", () => {
  const v = le("components/cart/CartView.tsx");
  // A 2ª caixa marcada é a dos reais; a 1ª é a dos boosters.
  const ini = v.lastIndexOf("<p data-frete-resumo");
  const caixa = v.slice(ini, v.indexOf("</p>", ini));
  assert.match(caixa, /`Faltam \$\{missing\} para o frete grátis\.`\}/);
  assert.match(caixa, /\{state === "missing" && \(\s*<>\s*\{" "\}\s*<KeepShoppingLink href=\{keepShopping\} \/>/);
  assert.match(v, /\{ENVELOPE_NOTE\}<\/p>\s*<p className="mt-2 text-\[11px\] text-muted">\s*\{freeShippingRule\(minBRL\)\}\s*<\/p>\s*<p className="mt-2 text-\[13px\]">\s*<KeepShoppingLink href=\{keepShopping\} \/>/);
  assert.equal((v.match(/<KeepShoppingLink /g) ?? []).length, 2);
  const link = v.slice(v.indexOf("function KeepShoppingLink"), v.indexOf("// The other rule"));
  assert.match(link, /<Link\s+data-continuar-comprando\s+href=\{href\}\s+className="[^"]*"\s*>\s*Continuar comprando ›\s*<\/Link>/);
  assert.equal((v.match(/>\s*Continuar comprando ›\s*</g) ?? []).length, 1);
  assert.match(le("app/carrinho/page.tsx"), /openSets=\{openSetPaths\(singles\)\}/);
});

// G1158 (ACEITE da #630): o QA mediu 43-43,5 px no Chrome e no WebKit, a 360 e 390, só com o
// py-3. A linha do texto de 13 px tem menos de 20 px, então o padding sozinho não chega a 44.
// O teste lê as classes do link e calcula a menor altura que o navegador pode dar.
const PX_POR_PASSO = 4; // Tailwind 4: --spacing = 0.25rem
const ALVO_PX = 44;

function classesDoLink() {
  const v = le("components/cart/CartView.tsx");
  const link = v.slice(v.indexOf("function KeepShoppingLink"), v.indexOf("// The other rule"));
  const m = link.match(/className="([^"]*)"/);
  assert.ok(m, "o link tem className fixo");
  return m[1].split(/\s+/).filter(Boolean);
}

// A altura mínima que só as classes garantem, sem contar com a altura da linha do texto.
function alturaGarantidaPx(classes) {
  let minH = 0;
  let py = 0;
  for (const c of classes) {
    const passo = c.match(/^min-h-(\d+(?:\.\d+)?)$/);
    const fixo = c.match(/^min-h-\[(\d+(?:\.\d+)?)px\]$/);
    const pad = c.match(/^py-(\d+(?:\.\d+)?)$/);
    if (passo) minH = Number(passo[1]) * PX_POR_PASSO;
    if (fixo) minH = Number(fixo[1]);
    if (pad) py = Number(pad[1]) * PX_POR_PASSO;
  }
  return Math.max(minH, 2 * py);
}

test("G1158.6: o Continuar comprando tem 44 px de toque garantidos pela altura mínima, não pela linha do texto", () => {
  const classes = classesDoLink();
  assert.ok(alturaGarantidaPx(classes) >= ALVO_PX, `altura garantida ${alturaGarantidaPx(classes)} px, pedido ${ALVO_PX} px`);
  // min-height só vale com caixa: num link inline, o navegador ignora.
  assert.ok(classes.includes("inline-block"), "inline-block para o min-h valer");
  // O -my-3 continua: a área cresce sem empurrar a linha da caixa do frete.
  assert.ok(classes.includes("-my-3") && classes.includes("py-3"));
  // A conta pega o caso reprovado: só py-3 dá 24 px garantidos, e o resto dependia da linha.
  assert.equal(alturaGarantidaPx(["-my-3", "inline-block", "py-3"]), 24);
  assert.equal(alturaGarantidaPx(["inline-block", "min-h-10", "py-3"]), 40);
  assert.equal(alturaGarantidaPx(["inline-block", "min-h-[44px]"]), 44);
});
