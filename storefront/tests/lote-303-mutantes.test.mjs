import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// PRE-LAB da cadeia #486-#488 (QA, 23/12): 5 mutantes vivos por falta de teste (Q6, Q9, Q11,
// Q15, Q18). Só testes: nenhuma regra muda. Cada teste trava uma regra que já está no código.
const faz = (fonte) => ({ url: `data:text/javascript,${encodeURIComponent(fonte)}`, shortCircuit: true });
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "@/lib/catalog") {
      return faz("export const loadCatalog = async () => globalThis.catalogoMutantes;");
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
const { default: SearchPage } = await import("../app/buscar/page.tsx");
const { CartProvider } = await import("../lib/cart.tsx");
const { createElement } = await import("react");
const { renderToStaticMarkup } = await import("react-dom/server");

const raw = JSON.parse(readFileSync(new URL("./busca-catalogo.json", import.meta.url), "utf8"));
// Itens de teste, com nome inventado e preço de teste. Nada do estoque real.
const S = (o) => ({ kind: "single", language: "", condition: "NM", price: 10, qty: 1, set: "", ...o });
const SE = (o) => ({ kind: "sealed", set: "", price: 10, qty: 1, ...o });
const A = (o) => ({ kind: "accessory", game: "acessorios", set: "", price: 10, qty: 1, ...o });
const base = {
  singles: raw.singles.map(S),
  sealed: raw.sealed.map(SE),
  accessories: raw.accessories.map(A),
  soldOut: { singles: [], sealed: [], accessories: [] },
};
const com = (extra, gone = []) => ({
  ...base,
  singles: [...base.singles, ...extra],
  soldOut: { ...base.soldOut, singles: [...base.soldOut.singles, ...gone] },
});

const pagina = async (catalogo, q) => {
  globalThis.catalogoMutantes = catalogo;
  const tree = await SearchPage({ searchParams: Promise.resolve({ q }) });
  return renderToStaticMarkup(createElement(CartProvider, null, tree))
    .replace(/<!-- -->/g, "")
    .replace(/&quot;/g, '"');
};
const texto = (html) => html.replace(/<[^>]+>/g, "");
const vezes = (html, slug) => html.split(`/selado/${slug}"`).length - 1;

test('Q6: a palavra que decidiu o jogo só vira sugestão com um esgotado do mesmo jogo', () => {
  // "kappa" decide One Piece: 4 de 6 cartas com a palavra (2/3). A parte "kappa delta" só acha
  // Pokémon e sai levando as duas palavras, então não sobra parte que acha estoque.
  const kappa = [1, 2, 3, 4].map((i) =>
    S({ slug: `t-kappa-${i}`, game: "onepiece", name: `Kappa ${i}`, set: "OP01", number: `OP01-07${i}` }),
  );
  const delta = S({ slug: "t-kappa-delta", game: "pokemon", name: "Kappa Delta", set: "SV1", number: "71" });
  const pkGone = S({ slug: "t-kappa-pk", game: "pokemon", name: "Kappa Omega", set: "SV1", number: "72", qty: 0 });
  const opGone = S({ slug: "t-kappa-op", game: "onepiece", name: "Kappa Sigma", set: "OP01", number: "OP01-079", qty: 0 });

  // Só o esgotado de outro jogo (Pokémon): não sugere "kappa".
  const outro = searchCatalog(com([...kappa, delta], [pkGone]), "kappa delta xyzw");
  assert.equal(outro.total, 0);
  assert.equal(outro.game, "onepiece");
  assert.deepEqual(outro.parts, []);

  // Com um esgotado do jogo (One Piece), sugere.
  const mesmo = searchCatalog(com([...kappa, delta], [opGone]), "kappa delta xyzw");
  assert.equal(mesmo.total, 0);
  assert.equal(mesmo.game, "onepiece");
  assert.deepEqual(mesmo.parts, ["kappa"]);
});

test('Q9: o "Em estoque agora" não repete o selado do jogo que já está na lista de sempre', async () => {
  // 3 selados no total, 1 da One Piece. Ele vem primeiro e não aparece de novo.
  const op = SE({ slug: "t-op-repete", game: "onepiece", name: "Booster Teste OP" });
  const pk = [1, 2].map((i) => SE({ slug: `t-pk-repete-${i}`, game: "pokemon", name: `Booster Teste PK ${i}` }));
  const catalogo = { ...base, sealed: [op, ...pk] };
  const html = await pagina(catalogo, "op99 xyzw");
  const bloco = html.slice(html.indexOf("Em estoque agora"));
  assert.ok(bloco.indexOf(`/selado/${op.slug}"`) < bloco.indexOf(`/selado/${pk[0].slug}"`));
  // O card do selado da One Piece aparece uma vez, como os outros.
  const um = vezes(bloco, pk[0].slug);
  assert.ok(um > 0);
  assert.equal(vezes(bloco, op.slug), um);
  assert.equal(vezes(bloco, pk[1].slug), um);
});

test("Q11: sem estoque, a palavra de exemplo do jogo sai da frase", async () => {
  // Sem nenhum Luffy em estoque, "luffy" não é sugerido; ficam "zoro" e "booster one piece".
  const semLuffy = {
    ...base,
    singles: base.singles.filter((s) => !/luffy/i.test(s.name)),
    sealed: base.sealed.filter((s) => !/luffy/i.test(s.name)),
  };
  assert.equal(searchCatalog(semLuffy, "luffy", { exact: true }).total, 0);
  assert.equal(searchGame(semLuffy, "op99 xyzw"), "onepiece");
  const frase = texto(await pagina(semLuffy, "op99 xyzw"));
  assert.match(frase, /ou busque uma palavra só, como zoro ou booster one piece\./);
  assert.doesNotMatch(frase, /luffy/);
  // Com o Luffy em estoque, a frase de sempre.
  assert.match(texto(await pagina(base, "op99 xyzw")), /como luffy, zoro ou booster one piece\./);
});

test("Q15: nome curto com letra sobrando vira o nome com mais cartas", () => {
  // "xiab" está a uma letra de "xia" (3 cartas) e de "xib" (1 carta): vira "xia".
  const xia = [1, 2, 3].map((i) =>
    S({ slug: `t-xia-${i}`, game: "onepiece", name: `Xia (teste ${i})`, set: "OP01", number: `OP01-06${i}` }),
  );
  const xib = S({ slug: "t-xib", game: "onepiece", name: "Xib", set: "OP01", number: "OP01-069" });
  for (const ordem of [[...xia, xib], [xib, ...xia]]) {
    const r = searchCatalog(com(ordem), "xiab");
    assert.equal(r.corrected, "xia");
    assert.deepEqual(r.singles.map((s) => s.slug).sort(), xia.map((s) => s.slug));
  }
});

test("Q18: com o esgotado, a parte em estoque é do jogo da busca (G1004)", () => {
  // "zeta umbreon" acha a carta esgotada da One Piece. "umbreon" só acha Pokémon em estoque:
  // não vira a parte em estoque.
  const zeta = S({ slug: "t-zeta", game: "onepiece", name: "Zeta Umbreon", set: "OP01", number: "OP01-059", qty: 0 });
  const umbreon = S({ slug: "t-umbreon-pk", game: "pokemon", name: "Umbreon ex (teste)", set: "SV8", number: "161" });
  const catalogo = com([umbreon], [zeta]);
  assert.ok(searchCatalog(catalogo, "umbreon").singles.length > 0);
  assert.ok(searchCatalog(catalogo, "umbreon").singles.every((s) => s.game === "pokemon"));
  const r = searchCatalog(catalogo, "zeta umbreon");
  assert.equal(r.total, 0);
  assert.deepEqual(r.soldOut.map((s) => s.slug), ["t-zeta"]);
  assert.equal(r.game, "onepiece");
  assert.equal(r.inStock, undefined);
  // Com uma carta da One Piece em estoque com "umbreon", ela é a parte.
  const op = S({ slug: "t-umbreon-op", game: "onepiece", name: "Umbreon (teste)", set: "OP01", number: "OP01-058" });
  const comOp = searchCatalog(com([umbreon, op], [zeta]), "zeta umbreon");
  assert.equal(comOp.game, "onepiece");
  assert.equal(comOp.inStock?.part, "umbreon");
});
