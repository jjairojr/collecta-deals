import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// Lote 303 (Designer, design.md "Lote 303"). G1006: sem resultado, sugestões e "Em estoque
// agora" seguem o jogo da busca. G1007: apelidos One Piece (paralela, alt art, eneru). G1008:
// "mew" só casa o código MEW quando vem como código. A página é desenhada de verdade.
const faz = (fonte) => ({ url: `data:text/javascript,${encodeURIComponent(fonte)}`, shortCircuit: true });
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "@/lib/catalog") {
      return faz("export const loadCatalog = async () => globalThis.catalogo303;");
    }
    if (spec === "next/navigation") {
      return faz(
        "export const useRouter=()=>({push(){},refresh(){},replace(){}});" +
          "export const usePathname=()=>'/buscar';export const useSearchParams=()=>new URLSearchParams();",
      );
    }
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

const { searchCatalog, searchGame } = await import("../lib/search.ts");
const { inStockNow } = await import("../lib/gift-search.ts");
const { default: SearchPage } = await import("../app/buscar/page.tsx");
const { CartProvider } = await import("../lib/cart.tsx");
const { createElement } = await import("react");
const { renderToStaticMarkup } = await import("react-dom/server");

const raw = JSON.parse(readFileSync(new URL("./busca-catalogo.json", import.meta.url), "utf8"));
// Itens de teste, com nome de carta e preço de teste. Nada do estoque real.
const S = (o) => ({ kind: "single", language: "", condition: "NM", price: 10, qty: 1, set: "", ...o });
const SE = (o) => ({ kind: "sealed", set: "", price: 10, qty: 1, ...o });
const A = (o) => ({ kind: "accessory", game: "acessorios", set: "", price: 10, qty: 1, ...o });
const NAMI = [1, 2, 3, 4].map((i) =>
  S({ slug: `t-nami-${i}`, game: "onepiece", name: `Nami (teste ${i})`, set: "OP01", number: `OP01-01${i}` }),
);
const SANJI = S({ slug: "t-sanji-par", game: "onepiece", name: "Sanji", set: "OP06", number: "OP06-119", variant: "Parallel" });
const DRAGONITE = S({ slug: "t-dragonite-sp", game: "pokemon", name: "Dragonite S-P", set: "SVP", number: "201" });
const PIKACHU_AA = S({ slug: "t-pikachu-aa", game: "pokemon", name: "Pikachu (Alternate Art)", set: "SV8", number: "238", variant: "Alternate Art" });
const ENEL = S({ slug: "t-enel", game: "onepiece", name: "Enel", set: "OP05", number: "OP05-098", qty: 0 });
const ROGER = S({ slug: "t-roger", game: "onepiece", name: "Gol.D.Roger", set: "OP13", number: "OP13-118", qty: 0 });
const LUGIA = SE({ slug: "t-lugia", game: "pokemon", name: "Lugia Box Teste", qty: 0 });

const base = {
  singles: [...raw.singles.map(S), ...NAMI, SANJI, DRAGONITE],
  sealed: raw.sealed.map(SE),
  accessories: raw.accessories.map(A),
  soldOut: { singles: [ENEL, ROGER], sealed: [LUGIA], accessories: [] },
};
const com = (extra) => ({ ...base, singles: [...base.singles, ...extra] });
const ZORO = S({ slug: "t-zoro", game: "onepiece", name: "Roronoa Zoro (teste)", set: "OP01", number: "OP01-025" });

globalThis.catalogo303 = base;
const slugs = (list) => list.map((p) => p.slug);
const pagina = async (q) => {
  const tree = await SearchPage({ searchParams: Promise.resolve({ q }) });
  return renderToStaticMarkup(createElement(CartProvider, null, tree))
    .replace(/<!-- -->/g, "")
    .replace(/&quot;/g, '"');
};
const texto = (html) => html.replace(/<[^>]+>/g, "");
// Os selados do "Em estoque agora", na ordem da tela.
const emEstoque = (html) => {
  const bloco = html.slice(html.indexOf("Em estoque agora"));
  return base.sealed
    .map((s) => ({ s, at: bloco.indexOf(`/selado/${s.slug}"`) }))
    .filter((x) => x.at >= 0)
    .sort((a, b) => a.at - b.at)
    .map((x) => x.s);
};

test("G1006: o jogo pela regra do Designer, nesta ordem", () => {
  // 1) nome do jogo; 2) código de coleção; 3) a primeira palavra que decide.
  assert.equal(searchGame(base, "booster one piece"), "onepiece");
  assert.equal(searchGame(base, "pokémon luffy"), "pokemon");
  assert.equal(searchGame(base, "op99 xyzw"), "onepiece");
  assert.equal(searchGame(base, "ace sp"), "onepiece");
  assert.equal(searchGame(base, "umbreon alt art"), "pokemon");
  assert.equal(searchGame(base, "lugia alt art"), "pokemon");
  assert.equal(searchGame(base, "roger manga"), "onepiece");
  // Palavra de produto não decide e passa a vez.
  assert.equal(searchGame(base, "deck"), undefined);
  assert.equal(searchGame(base, "booster box"), undefined);
  assert.equal(searchGame(base, "booster charizard"), "pokemon");
  // Nada decide: sem jogo.
  assert.equal(searchGame(base, "xyzw"), undefined);
});

test("G1006: só palavra inteira conta, e acessório fica fora da conta", () => {
  // Hoje "zoro" só acha a N's Zoroark ex pelo começo da palavra: não decide.
  assert.equal(searchGame(base, "zoro"), undefined);
  assert.equal(searchGame(com([ZORO]), "zoro"), "onepiece");
  // O nome do jogo vem antes da palavra: "zoro pokemon" é Pokémon.
  assert.equal(searchGame(com([ZORO]), "zoro pokemon"), "pokemon");
  // 4 sleeves Alfa e 2 cartas One Piece Alfa: as sleeves não entram, decide One Piece.
  const alfa = {
    ...base,
    singles: [1, 2].map((i) => S({ slug: `t-alfa-${i}`, game: "onepiece", name: `Alfa ${i}`, set: "OP01", number: `OP01-09${i}` })),
    accessories: [1, 2, 3, 4].map((i) => A({ slug: `t-sleeve-alfa-${i}`, name: `Sleeve Alfa ${i}` })),
  };
  assert.equal(searchGame(alfa, "alfa"), "onepiece");
  // Os 2/3: 2 de 3 decide; 3 de 5 não.
  const beta = (op, pk) =>
    com([
      ...Array.from({ length: op }, (_, i) => S({ slug: `t-beta-op-${i}`, game: "onepiece", name: "Beta", set: "OP01", number: `OP01-08${i}` })),
      ...Array.from({ length: pk }, (_, i) => S({ slug: `t-beta-pk-${i}`, game: "pokemon", name: "Beta", set: "SV1", number: `8${i}` })),
    ]);
  assert.equal(searchGame(beta(2, 1), "beta"), "onepiece");
  assert.equal(searchGame(beta(3, 2), "beta"), undefined);
});

test("G1006: sai a parte de outro jogo, e a palavra do jogo esgotada vira sugestão", () => {
  assert.deepEqual(searchCatalog(base, "ace sp").parts, ["ace"]);
  const umbreon = searchCatalog(base, "umbreon alt art");
  // Sem "alt art" e sem o "art" sozinho, que acha uma Art Rare.
  assert.deepEqual(umbreon.parts, ["umbreon"]);
  // Sem o jogo, o "alt art" seria sugerido: só acha carta da One Piece e do Riftbound.
  assert.ok(searchCatalog(base, "xyzw alt art").parts.includes("alt art"));
  assert.deepEqual(searchCatalog(base, "roger manga").parts, ["roger"]);
  assert.deepEqual(searchCatalog(base, "lugia alt art").parts, ["lugia"]);
  // Sem jogo, tudo como hoje.
  assert.equal(searchCatalog(base, "xyzw").game, undefined);
});

test("G1006: a tela sugere pelo jogo e o Em estoque agora começa pelo selado dele", async () => {
  const op = await pagina("op99 xyzw");
  assert.match(texto(op), /ou busque uma palavra só, como luffy, zoro ou booster one piece\./);
  const primeiros = emEstoque(op);
  assert.equal(primeiros.length, 4);
  assert.deepEqual(
    primeiros.map((s) => s.game),
    ["onepiece", "onepiece", "onepiece", "onepiece"],
  );
  // Sem jogo: as palavras e a lista de sempre.
  const nada = await pagina("xyzw");
  assert.match(texto(nada), /ou busque uma palavra só, como booster, sleeve ou charizard\./);
  assert.deepEqual(slugs(emEstoque(nada)), slugs(inStockNow(base.sealed, 4)));
  // "roger manga": o link leva à tela de esgotado do Roger.
  const roger = await pagina("roger manga");
  assert.ok(roger.includes('href="/buscar?q=roger"'), roger);
  const esgotado = texto(await pagina("roger"));
  assert.match(esgotado, /Temos a página, mas está esgotado agora\./);
});

test("G1006: com poucos selados do jogo, a lista de sempre completa até 4", async () => {
  globalThis.catalogo303 = {
    ...base,
    sealed: [...base.sealed.filter((s) => s.game !== "onepiece"), SE({ slug: "t-op-unico", game: "onepiece", name: "Booster Teste OP" })],
  };
  try {
    const lista = emEstoqueDe(await pagina("op99 xyzw"), globalThis.catalogo303.sealed);
    assert.equal(lista.length, 4);
    assert.equal(lista[0].slug, "t-op-unico");
    assert.deepEqual(slugs(lista.slice(1)), slugs(inStockNow(globalThis.catalogo303.sealed, 4)).filter((s) => s !== "t-op-unico").slice(0, 3));
  } finally {
    globalThis.catalogo303 = base;
  }
});

function emEstoqueDe(html, sealed) {
  const bloco = html.slice(html.indexOf("Em estoque agora"));
  return sealed
    .map((s) => ({ s, at: bloco.indexOf(`/selado/${s.slug}"`) }))
    .filter((x) => x.at >= 0)
    .sort((a, b) => a.at - b.at)
    .map((x) => x.s);
}

test("G1007: paralela e arte alternativa na One Piece; eneru acha a Enel; Pokémon não muda", async () => {
  assert.deepEqual(slugs(searchCatalog(base, "sanji alternativa").singles), ["t-sanji-par"]);
  assert.deepEqual(searchCatalog(base, "luffy paralela").singles.map((s) => s.number), ["OP12-015-AA"]);
  assert.ok(searchCatalog(base, "sanji alt art").singles.some((s) => s.slug === "t-sanji-par"));
  const eneru = searchCatalog(base, "eneru");
  assert.equal(eneru.total, 0);
  assert.deepEqual(slugs(eneru.soldOut), ["t-enel"]);
  const tela = await pagina("eneru");
  assert.match(texto(tela), /Temos a página, mas está esgotado agora\./);
  assert.deepEqual(emEstoque(tela).map((s) => s.game), ["onepiece", "onepiece", "onepiece", "onepiece"]);
  // Pokémon não ganha "paralela"; o "alt art" dela segue.
  const pk = com([PIKACHU_AA]);
  assert.equal(searchCatalog(pk, "pikachu paralela").total, 0);
  assert.ok(!searchCatalog(pk, "paralela").singles.some((s) => s.game !== "onepiece"));
  assert.deepEqual(slugs(searchCatalog(pk, "pikachu alt art").singles), ["t-pikachu-aa"]);
});

test("G1008: mew só casa a coleção MEW como código", async () => {
  const r = searchCatalog(base, "mew ex 151");
  assert.equal(r.total, 0);
  const tela = await pagina("mew ex 151");
  assert.match(texto(tela), /Não achamos “mew ex 151”/);
  assert.doesNotMatch(texto(tela), /Charizard|Blastoise/);
  // Como código, segue: sozinho ou com o número logo depois.
  assert.ok(searchCatalog(base, "mew").singles.some((s) => s.set === "MEW" && !/mew/i.test(s.name)));
  assert.deepEqual(searchCatalog(base, "mew 199").singles.map((s) => s.name), ["Charizard ex"]);
  assert.deepEqual(searchCatalog(base, "charizard mew 199").singles.map((s) => s.name), ["Charizard ex"]);
  // Fora de jeito de código, não.
  assert.equal(searchCatalog(base, "mew charizard").total, 0);
  // O apelido 151 não é código: "charizard ex 151" segue achando.
  assert.ok(searchCatalog(base, "charizard ex 151").singles.some((s) => s.set === "MEW"));
});

test("G1008: a parte \"mew\" sozinha é código de novo, como a busca que o link abre", () => {
  // Sem carta Mew em estoque (só esgotada), "mew" sozinho acha a coleção MEW pelo código.
  const semMew = {
    ...base,
    singles: base.singles.filter((s) => !/^mew\b/i.test(s.name)),
    soldOut: { ...base.soldOut, singles: [...base.soldOut.singles, S({ slug: "t-mew", game: "pokemon", name: "Mew", set: "PAF", number: "232", qty: 0 })] },
  };
  assert.ok(searchCatalog(semMew, "mew").total > 0);
  assert.ok(searchCatalog(semMew, "mew xyzw").parts.includes("mew"));
  // Sem jogo decidido (um Mew esgotado de cada jogo), a parte "mew" é refeita como código e
  // acha as cartas da coleção MEW em estoque.
  const semJogo = {
    ...base,
    singles: base.singles.filter((s) => !/mew/i.test(s.name)),
    soldOut: {
      ...base.soldOut,
      singles: [
        ...base.soldOut.singles,
        S({ slug: "t-mew", game: "pokemon", name: "Mew", set: "PAF", number: "232", qty: 0 }),
        S({ slug: "t-mew-op", game: "onepiece", name: "Mew (teste)", set: "OP01", number: "OP01-099", qty: 0 }),
      ],
    },
  };
  const r = searchCatalog(semJogo, "mew xyzw");
  assert.equal(r.game, undefined);
  assert.deepEqual(r.parts, ["mew"]);
});

test("G1006: com a escrita corrigida, o jogo sai da frase corrigida", async () => {
  const r = searchCatalog(base, "lufy xyzw");
  assert.equal(r.game, "onepiece");
  const tela = await pagina("lufy xyzw");
  assert.deepEqual(emEstoque(tela).map((s) => s.game), ["onepiece", "onepiece", "onepiece", "onepiece"]);
});

test("aceite: nammi acha as 4 Nami", () => {
  const r = searchCatalog(base, "nammi");
  assert.equal(r.corrected, "nami");
  assert.deepEqual(slugs(r.singles).sort(), slugs(NAMI));
});
