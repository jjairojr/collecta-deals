import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// Lote 194: busca no celular (G616 a G626). Casos do Designer em review/design.md,
// rodadas de 14/12 "busca no celular até o carrinho" e "One Piece e Riftbound".
const { searchCatalog } = await import("../lib/search.ts");

const NAVEGACAO =
  "data:text/javascript,export const useRouter=()=>({push(){},refresh(){},replace(){}});" +
  "export const usePathname=()=>'/buscar';export const useSearchParams=()=>new URLSearchParams();";

// G624 renderiza a tela sem resultado: o .tsx passa pelo TypeScript, como no lote 174.
registerHooks({
  resolve(spec, ctx, next) {
    // G626 renderiza os cards fora do App Router: a navegação é de mentira.
    if (spec === "next/navigation") {
      return { url: NAVEGACAO, shortCircuit: true };
    }
    // O pacote do Next não tem mapa de exports: "next/link" é "next/link.js".
    if (/^next\/[a-z-]+$/.test(spec) && spec !== "next/server") {
      return next(`${spec}.js`, ctx);
    }
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (!url.endsWith(".tsx")) {
      return next(url, ctx);
    }
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});
const renderizavel = async (p) => (await import(new URL(p, import.meta.url).href)).default;

const ler = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

const carta = (slug, name, set, number, extra = {}) => ({
  kind: "single",
  slug,
  game: "pokemon",
  name,
  set,
  number,
  condition: "NM",
  language: "",
  price: 1000,
  qty: 1,
  ...extra,
});
const selado = (slug, name, extra = {}) => ({ kind: "sealed", slug, game: "pokemon", name, set: "", price: 1000, qty: 1, ...extra });
const catalogo = ({ singles = [], sealed = [], accessories = [] } = {}) => ({
  singles,
  sealed,
  accessories,
  soldOut: { singles: [], sealed: [], accessories: [] },
});

// G616: os 3 Psyduck 199 (coleção de 193) vêm antes no catálogo, como no ar.
const NUMERO = catalogo({
  singles: [
    carta("psyduck-1", "Psyduck", "M2A", "199", { variant: "Art Rare JP" }),
    carta("psyduck-2", "Psyduck", "M2A", "199", { variant: "Art Rare JP" }),
    carta("psyduck-3", "Psyduck", "M2A", "199", { variant: "Art Rare JP" }),
    carta("charizard", "Charizard ex", "MEW", "199", { variant: "Special Illustration Rare" }),
    carta("outra-199", "Gardevoir ex", "PAL", "199"),
  ],
});

test("G616: 199/165 abre com a carta da coleção de 165 e nunca tira as outras", () => {
  const { byNumber } = searchCatalog(NUMERO, "199/165");
  assert.ok(byNumber);
  assert.deepEqual(
    byNumber.singles.map((s) => s.slug),
    ["charizard", "psyduck-1", "psyduck-2", "psyduck-3", "outra-199"],
  );
  assert.equal(byNumber.sameTotal, 1);
});

test("G616: número com letras (GG30/GG70) fica como estava", () => {
  const gg = catalogo({ singles: [carta("pikachu", "Pikachu", "CZGG", "GG30"), carta("mew", "Mew", "CZGG", "GG30")] });
  const r = searchCatalog(gg, "GG30/GG70");
  assert.deepEqual(r.byNumber.singles.map((s) => s.slug), ["pikachu", "mew"]);
  assert.equal(r.byNumber.sameTotal, 2);
});

test("G616: sem carta da coleção pedida, o exemplo é só o número, sem nome", () => {
  const src = ler("components/search/NoResults.tsx");
  assert.match(src, /const first = sameTotal > 0 \? singles\[0\] : undefined;/);
  assert.match(src, /Para ir direto, busque com o nome da carta e o número \$\{number\}\./);
  const { byNumber } = searchCatalog(catalogo({ singles: [carta("psyduck", "Psyduck", "M2A", "199")] }), "199/165");
  assert.equal(byNumber.sameTotal, 0);
});

test("G617: nota igual desempata pelo destaque, depois pela ordem do catálogo", () => {
  const cat = catalogo({
    sealed: [
      selado("mini-lata", "Mini Lata - Celebração de 30 Anos"),
      selado("blister", "Blister Triplo - Celebração de 30 Anos"),
      selado("caixa-jp", "Booster Box Coleção 30 Anos Japonesa", { featured: true }),
      selado("combo", "Combo de Pacotes - Celebração de 30 Anos"),
      selado("booster-jp", "Booster coleção de 30 Anos Japonês", { featured: true }),
    ],
  });
  assert.deepEqual(
    searchCatalog(cat, "30 anos").sealed.map((p) => p.slug),
    ["caixa-jp", "booster-jp", "mini-lata", "blister", "combo"],
  );
  // O destaque só desempata: nota maior continua na frente.
  assert.equal(searchCatalog(cat, "booster japones").sealed[0].slug, "booster-jp");
  assert.deepEqual(searchCatalog(cat, "mini lata").sealed.map((p) => p.slug), ["mini-lata"]);
});

test("G618: pikachu 30 anos acha o booster e a caixa 30 JP, e só eles", () => {
  const cat = catalogo({
    sealed: [
      selado("mini-lata", "Mini Lata - Celebração de 30 Anos"),
      selado("caixa-jp", "Booster Box Coleção 30 Anos Japonesa"),
      selado("booster-jp", "Booster coleção de 30 Anos Japonês"),
    ],
    singles: [carta("pikachu-vmax", "Pikachu VMAX", "CRZ", "TG29")],
  });
  const r = searchCatalog(cat, "pikachu 30 anos");
  assert.deepEqual(r.sealed.map((p) => p.slug), ["caixa-jp", "booster-jp"]);
  assert.equal(r.singles.length, 0);
  // "pikachu" sozinho: a carta continua em 1º, o booster vem em Selados.
  const so = searchCatalog(cat, "pikachu");
  assert.equal(so.order[0], "single");
  assert.deepEqual(so.sealed.map((p) => p.slug), ["caixa-jp", "booster-jp"]);
});

test("G623: league of legends, lol e legends trazem Riftbound", () => {
  const rb = (slug, name, extra) => ({ ...selado(slug, name), game: "riftbound", gameLabel: "Riftbound", ...extra });
  const cat = catalogo({
    sealed: [rb("rb-box", "Booster Box Origins"), selado("pk-box", "Booster Box Coleção 30 Anos Japonesa")],
    singles: [carta("rb-ahri", "Ahri, Alluring", "OGN", "66", { game: "riftbound" })],
  });
  for (const term of ["league of legends", "lol", "legends", "LoL"]) {
    const r = searchCatalog(cat, term);
    assert.deepEqual(r.sealed.map((p) => p.slug), ["rb-box"], term);
    assert.deepEqual(r.singles.map((p) => p.slug), ["rb-ahri"], term);
  }
  assert.equal(searchCatalog(cat, "lol").corrected, undefined);
});

test("G624: sem resultado, botão RIFTBOUND e a sugestão de uma busca de cada jogo", async () => {
  const NoResults = await renderizavel("../components/search/NoResults.tsx");
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const rb = { ...selado("rb-box", "Booster Box Origins"), game: "riftbound" };
  const cat = catalogo({
    sealed: [selado("booster-jp", "Booster coleção de 30 Anos Japonês"), rb],
    singles: [
      carta("charizard", "Charizard ex", "MEW", "199"),
      { ...carta("luffy", "Monkey.D.Luffy", "OP05", "OP05-119"), game: "onepiece" },
    ],
    accessories: [{ kind: "accessory", slug: "sleeve", game: "acessorios", name: "Sleeve Dragon Shield", set: "", price: 100, qty: 1 }],
  });
  const html = renderToStaticMarkup(createElement(NoResults, { term: "xyzw", parts: [], catalog: cat })).replace(/<!-- -->/g, "");
  const texto = html.replace(/<[^>]+>/g, "");
  assert.match(texto, /ou busque uma palavra só, como booster, charizard, luffy ou riftbound\./);
  const botoes = [...html.matchAll(/<a [^>]*>/g)]
    .map(([tag]) => [tag, tag.match(/href="([^"]*)"/)?.[1], tag.match(/class="([^"]*)"/)?.[1]])
    .filter(([, href]) =>
    ["/selado/pokemon", "/singles/pokemon", "/one-piece-card-game", "/riftbound", "/acessorios"].includes(href),
  );
  assert.deepEqual(botoes.map(([, href]) => href), ["/selado/pokemon", "/singles/pokemon", "/one-piece-card-game", "/riftbound", "/acessorios"]);
  assert.match(botoes[4][2], /col-span-2 sm:col-span-4 lg:col-span-1/);
  assert.match(html, /grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4 lg:grid-cols-5/);
  // Sem Riftbound em estoque, o botão e a sugestão somem.
  const semRb = { ...cat, sealed: cat.sealed.filter((p) => p.game !== "riftbound") };
  const sem = renderToStaticMarkup(createElement(NoResults, { term: "xyzw", parts: [], catalog: semRb }));
  assert.doesNotMatch(sem, /href="\/riftbound"/);
  assert.doesNotMatch(sem.replace(/<[^>]+>/g, ""), /riftbound/);
});

test("G625: nome de 4 letras corrige a partir de 5 digitadas, e palavra comum não vira carta", () => {
  const op = (slug, name, number) => ({ ...carta(slug, name, "OP01", number), game: "onepiece" });
  const rb = (slug, name, number) => ({ ...carta(slug, name, "OGN", number), game: "riftbound" });
  const cat = catalogo({
    singles: [
      op("zoro", "Roronoa Zoro", "OP01-025"),
      op("nami", "Nami", "OP01-016"),
      rb("jinx", "Jinx, Loose Cannon", "OGN-030"),
      rb("ahri", "Ahri, Alluring", "OGN-066"),
      carta("charizard", "Charizard ex", "MEW", "199"),
      carta("gardevoir", "Gardevoir ex", "PAL", "86"),
    ],
    sealed: [selado("mega", "Booster Mega Evolução"), selado("lata", "Lata Pokémon")],
  });
  for (const [typed, fixed] of [["zorro", "zoro"], ["namii", "nami"], ["nammi", "nami"], ["jinxx", "jinx"], ["ahrri", "ahri"]]) {
    const r = searchCatalog(cat, typed);
    assert.equal(r.corrected, fixed, typed);
    assert.ok(r.total > 0, typed);
  }
  // 4 letras digitadas seguem a regra de antes: só a letra que faltou, e para 5.
  for (const typed of ["gato", "zorr", "nams"]) {
    assert.equal(searchCatalog(cat, typed).corrected, undefined, typed);
  }
  // Palavra comum de 5 letras não vira nome de carta.
  for (const typed of ["gatos", "casas", "carro", "mesas", "nadas", "zorra", "jinga", "natal", "festa"]) {
    assert.equal(searchCatalog(cat, typed).corrected, undefined, typed);
  }
  // Nome de verdade a uma letra de outro não é erro de escrita.
  assert.equal(searchCatalog(cat, "latias").corrected, undefined);
});

test("G626: busca que mistura jogos diz o jogo em cada card; de um jogo só, não", async () => {
  const Results = await renderizavel("../components/search/Results.tsx");
  const { CartProvider } = await import("../lib/cart.tsx");
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const cat = catalogo({
    sealed: [{ ...selado("rb-radiance", "Booster Box Radiance"), game: "riftbound", gameLabel: "Riftbound", meta: "OGN" }],
    singles: [carta("samurott", "Hisuian Samurott VSTAR", "ASR", "102", { gameLabel: "Pokémon", variant: "Foil" })],
  });
  const html = (term) =>
    renderToStaticMarkup(
      createElement(CartProvider, null, createElement(Results, { term, result: searchCatalog(cat, term), tipo: "", ordem: "" })),
    ).replace(/<!-- -->/g, "");
  const tela = (term) =>
    html(term)
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ");
  const misto = tela("radiance");
  // G672: a linha do número fica inteira, e o jogo vem numa linha só dele, uma vez por card.
  assert.match(misto, /102\/189 · ASR · Foil Pokémon /);
  assert.equal(misto.match(/Pokémon/g).length, 1);
  assert.match(html("radiance"), /<p class="truncate text-xs text-muted">Pokémon<\/p>/);
  assert.match(misto, /Riftbound · OGN/);
  // G672: a setinha do botão da coleção não cai sozinha na última linha.
  assert.match(html("radiance"), /\(ASR\) · 1\u00a0›/);
  const so = tela("samurott");
  assert.match(so, /102\/189 · ASR · Foil/);
  assert.doesNotMatch(so, /Pokémon/);
  const linhaDoNumero = (term) => html(term).match(/<p class="flex min-w-0 text-xs text-muted">.*?<\/p>/)[0];
  assert.equal(linhaDoNumero("radiance"), linhaDoNumero("samurott"));
});
