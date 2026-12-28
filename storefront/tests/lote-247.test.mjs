import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// Lote 247 (design.md, "Becos sem saída no celular (15/12)"). Item 2, G258: a coleção que só
// existe entre as esgotadas abre a lista do jogo, por redirecionamento temporário, e não 404.
// A página da coleção roda de verdade, com o catálogo e a navegação do Next trocados.
const faz = (fonte) => ({ url: `data:text/javascript,${encodeURIComponent(fonte)}`, shortCircuit: true });
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "@/lib/catalog") {
      return faz(
        "export const loadCatalog = async () => globalThis.catalogo247;" +
          "export const scopeToGame = (c, g) => ({ singles: c.singles.filter((s) => s.game === g), games: [], navGames: [], sets: [], setLabels: {} });",
      );
    }
    if (spec === "next/navigation") {
      return faz(
        "const pare = (o) => { globalThis.saida247 = o; throw new Error('parou'); };" +
          "export const notFound = () => pare({ status: 404 });" +
          "export const redirect = (to) => pare({ status: 307, to });" +
          "export const permanentRedirect = (to) => pare({ status: 308, to });" +
          "export const useRouter=()=>({push(){},refresh(){},replace(){}});" +
          "export const usePathname=()=>'/';export const useSearchParams=()=>new URLSearchParams();",
      );
    }
    if (spec === "next/image") {
      return faz('export default function Image(p) { return globalThis.__h247("img", { src: p.src, alt: p.alt, className: p.className }); }');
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

globalThis.__h247 = (await import("react")).createElement;
const { default: SetPage } = await import("../app/singles/[jogo]/colecao/[set]/page.tsx");
const { soldOutSetTarget } = await import("../lib/sets.ts");
const { brl: brlDe } = await import("../lib/format.ts");
const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

// Cartas de teste, com nome e preço de teste. Nada do estoque real.
const C = (o) => ({ kind: "single", language: "", condition: "NM", variant: "", price: 10, qty: 1, name: "Carta Teste", ...o });
const VENDE = C({ slug: "t-pal-1", game: "pokemon", set: "PAL", number: "1" });
const VENDE_OP = C({ slug: "t-op01-1", game: "onepiece", set: "OP01", number: "OP01-001" });
const SO_ESGOTADA = C({ slug: "t-svi-1", game: "pokemon", set: "SVI", number: "1", qty: 0, soldOut: true });
const ESGOTADA_OP = C({ slug: "t-st31-1", game: "onepiece", set: "ST31", number: "ST31-001", qty: 0, soldOut: true });
const ESGOTADA_PAL = C({ slug: "t-pal-2", game: "pokemon", set: "PAL", number: "2", qty: 0, soldOut: true });

globalThis.catalogo247 = {
  singles: [VENDE, VENDE_OP],
  sealed: [],
  accessories: [],
  games: [],
  soldOut: { singles: [SO_ESGOTADA, ESGOTADA_OP, ESGOTADA_PAL], sealed: [], accessories: [] },
};

async function abre(jogo, set) {
  globalThis.saida247 = undefined;
  try {
    await SetPage({ params: Promise.resolve({ jogo, set }) });
    return { status: 200 };
  } catch (e) {
    if (!globalThis.saida247) {
      throw e;
    }
    return globalThis.saida247;
  }
}

test("G258: coleção só com esgotadas leva à lista do jogo, por redirecionamento temporário", async () => {
  assert.deepEqual(await abre("pokemon", "svi"), { status: 307, to: "/singles/pokemon" });
  assert.deepEqual(await abre("onepiece", "st31"), { status: 307, to: "/singles/onepiece" });
});

test("G258: sigla inventada segue 404, e a esgotada de outro jogo também", async () => {
  assert.deepEqual(await abre("pokemon", "xyz"), { status: 404 });
  // SVI é Pokémon: no endereço do One Piece ela não existe.
  assert.deepEqual(await abre("onepiece", "svi"), { status: 404 });
  assert.deepEqual(await abre("lorcanax", "svi"), { status: 404 });
});

test("G258: coleção com carta à venda não muda", async () => {
  // PAL tem uma à venda e uma esgotada: abre a coleção, sem redirecionar.
  assert.deepEqual(await abre("pokemon", "pal"), { status: 200 });
  assert.deepEqual(await abre("onepiece", "op01"), { status: 200 });
});

test("G258: a regra sozinha, com a sigla em qualquer grafia do endereço", () => {
  assert.equal(soldOutSetTarget([SO_ESGOTADA], "pokemon", "svi"), "/singles/pokemon");
  assert.equal(soldOutSetTarget([SO_ESGOTADA], "pokemon", "sv"), null);
  assert.equal(soldOutSetTarget([], "pokemon", "svi"), null);
});

// Item 1 (G746, G516/Y1): o esgotado ganha um botão de compra antes do WhatsApp.
const { default: SoldOutBox } = await import("../components/product/SoldOutBox.tsx");
const { relatedCards } = await import("../lib/related-cards.ts");
const { accessoryNext, cardNext, otherVersion, sealedNext, MORE_SEALED_ID } = await import("../lib/sold-out-next.ts");
const { createElement } = await import("react");
const { renderToStaticMarkup } = await import("react-dom/server");

const caixa = (props) =>
  renderToStaticMarkup(createElement(SoldOutBox, { name: "Carta Teste", price: 1000, path: "/carta/t", ...props }));
const WHATS = /<a[^>]*href="https:\/\/wa\.me[^"]*"[^>]*class="([^"]*)"[^>]*>PERGUNTAR NO WHATSAPP<\/a>/;

test("G746: sem próximo passo, a caixa fica como hoje", () => {
  for (const compact of [false, true]) {
    const html = caixa({ compact });
    assert.match(html, /Acabou o nosso estoque\. Pergunte no WhatsApp se vai chegar de novo\./);
    assert.equal((html.match(/<a /g) ?? []).length, 1);
    const cls = WHATS.exec(html)[1].split(" ");
    for (const c of ["bg-brand", "text-white", "sticker"]) {
      assert.ok(cls.includes(c), c);
    }
    assert.ok(!cls.includes("border-brand-soft"));
  }
});

test("G746: com próximo passo, a compra vem antes e o WhatsApp desce, em contorno, com o mesmo link", () => {
  const next = { label: "VER SELADOS", href: "/selado/pokemon", text: "Frase de teste." };
  for (const compact of [false, true]) {
    const html = caixa({ compact, next });
    const compra = html.indexOf('href="/selado/pokemon"');
    const whats = html.indexOf("PERGUNTAR NO WHATSAPP");
    assert.ok(compra > 0 && compra < whats);
    const botao = /<a class="([^"]*)" href="\/selado\/pokemon">VER SELADOS<\/a>/.exec(html)[1].split(" ");
    for (const c of ["bg-brand", "h-[52px]", "text-white", "sticker"]) {
      assert.ok(botao.includes(c), c);
    }
    assert.match(html, />Frase de teste\.</);
    assert.doesNotMatch(html, /Pergunte no WhatsApp se vai chegar de novo\./);
    const cls = WHATS.exec(html)[1].split(" ");
    for (const c of ["mt-3", "h-12", "border-4", "border-brand-soft", "text-brand-soft"]) {
      assert.ok(cls.includes(c), c);
    }
    assert.ok(!cls.includes("bg-brand"));
  }
  // O link e a mensagem do WhatsApp são os de hoje.
  assert.equal(WHATS.exec(caixa({ next })).input.match(/href="([^"]+wa\.me[^"]+)"/)[1], caixa({}).match(/href="([^"]+wa\.me[^"]+)"/)[1]);
});

test("G746: selado com irmão vai à grade da página; sem irmão, aos selados do jogo; sem selado do jogo, a todos", () => {
  assert.deepEqual(sealedNext("pokemon", 3, "GEM Pack", true), {
    label: "VER OUTROS PRODUTOS",
    href: `#${MORE_SEALED_ID}`,
    text: "Acabou o nosso estoque. Veja o que temos de GEM Pack, ou pergunte no WhatsApp se vai chegar de novo.",
  });
  assert.equal(sealedNext("pokemon", 1, "GEM Pack", true).label, "VER OUTRO PRODUTO");
  const sem = sealedNext("pokemon", 0, "GEM Pack", true);
  assert.deepEqual(sem, {
    label: "VER SELADOS",
    href: "/selado/pokemon",
    text: "Acabou o nosso estoque. Veja os outros selados, ou pergunte no WhatsApp se vai chegar de novo.",
  });
  assert.equal(sealedNext("pokemon", 2, undefined, true).href, "/selado/pokemon");
  assert.equal(sealedNext("riftbound", 0, undefined, false).href, "/selado");
  // A página marca a grade que o botão abre, abaixo do topo fixo.
  assert.match(le("app/selado/[slug]/page.tsx"), /<section id=\{MORE_SEALED_ID\} className="mt-10 scroll-mt-24">\s*<SectionHead\s*title=\{`Mais produtos de/);
});

test("G746: acessório vai à lista de acessórios, só se houver algum à venda", () => {
  assert.deepEqual(accessoryNext(true), {
    label: "VER ACESSORIOS",
    href: "/acessorios",
    text: "Acabou o nosso estoque. Veja os outros acessórios, ou pergunte no WhatsApp se vai chegar de novo.",
  });
  assert.equal(accessoryNext(false), undefined);
});

test("Y1: a versão escolhida é a mais barata com estoque", () => {
  const v = (slug, price, qty = 1, soldOut = false) => ({ slug, price, qty, soldOut });
  assert.equal(otherVersion([v("a", 30), v("b", 10, 0), v("c", 20), v("d", 5, 1, true)]).slug, "c");
  assert.equal(otherVersion([v("b", 10, 0)]), undefined);
  assert.equal(otherVersion([]), undefined);
});

test("G746 e Y1: carta com versão vai a ela; sem versão, à primeira grade; sem grade, à lista do jogo", () => {
  const versao = { slug: "t-op10-032-pa", number: "OP10-032-PA", condition: "NM", price: 4464 };
  assert.deepEqual(cardNext(versao, "grade", "/singles/onepiece"), {
    label: `OP10-032-PA · NM · ${brlDe(4464)} no Pix ›`,
    href: "/carta/t-op10-032-pa",
    text: "Esta acabou. Temos outra versão desta carta:",
  });
  const sem = { label: "VER OUTRAS CARTAS", text: "Acabou o nosso estoque. Veja outras cartas, ou pergunte no WhatsApp se vai chegar de novo." };
  assert.deepEqual(cardNext(undefined, "grade", "/singles/pokemon"), { ...sem, href: "#grade" });
  assert.deepEqual(cardNext(undefined, undefined, "/singles/pokemon"), { ...sem, href: "/singles/pokemon" });
  // Nada de "mesma carta", data ou reposição.
  for (const n of [cardNext(versao, undefined, undefined), sem]) {
    assert.doesNotMatch(n.text, /mesma carta|reposi|dia \d|semana/i);
  }
});

test("G746: a carta marca a primeira grade de cartas, e só as esgotadas ganham o botão", () => {
  const pagina = le("app/carta/[slug]/page.tsx");
  // G1159: a grade da coleção passou a vir antes da do personagem, e o alvo segue a ordem.
  assert.match(pagina, /const firstGrid = sameSet\.length > 0 \? GRID_SAME_SET : sameName\.length > 0 \? GRID_SAME_NAME : undefined;/);
  assert.match(pagina, /const soldOutNext = item\.soldOut\s*\? cardNext\(otherVersion\(versions\), firstGrid, cardsListPath\(item\.game, singles\)\)\s*: undefined;/);
  assert.match(pagina, /<section id=\{id\} className="mb-10 scroll-mt-24">/);
  assert.match(le("app/selado/[slug]/page.tsx"), /const soldOutNext = item\.soldOut\s*\? sealedNext\(/);
  assert.match(le("app/acessorio/[slug]/page.tsx"), /soldOutNext=\{item\.soldOut \? accessoryNext\(accessories\.length > 0\) : undefined\}/);
  for (const f of ["SingleDetailView.tsx", "SealedDetailView.tsx"]) {
    assert.match(le(`components/product/${f}`), /<SoldOutBox[\s\S]*?next=\{soldOutNext\}[\s\S]*?\/>/, f);
  }
});

// Os 15 pares de screens/rodada-1512-busca/pares-repetidos.txt (G767), com nome, coleção,
// número e versão como as páginas no ar mostravam em 23/12. Preços de teste.
const PARES = [
  ["onepiece", ["Charlotte Pudding (Alternate Art)", "OP11", "OP11-070"], ["Charlotte Pudding (Alternate Art)", "OP11", "OP11-070-AA", "Alternate Art"]],
  ["onepiece", ["Jewelry Bonney - PRB02-004 (Alternate Art)", "PRB2", "PRB02-004"], ["Jewelry Bonney (004) (Alternate Art)", "PRB2", "PRB02-004-AA", "Alternate Art"]],
  ["onepiece", ["Koala (Alternate Art)", "PRB", "OP05-006"], ["Koala (Alternate Art)", "OP05", "OP05-006-AA", "Alternate Art"]],
  ["onepiece", ["Lucy (Alternate Art)", "OP15", "OP15-002"], ["Lucy (Alternate Art)", "OP15", "OP15-002-AA", "Alternate Art"]],
  ["onepiece", ["Monkey.D.Dragon - OP07-015", "OP07", "OP07-015"], ["Monkey.D.Dragon (015)", "OP07", "OP07-015"]],
  ["onepiece", ["Nami", "OP02", "OP02-036"], ["Nami (036)", "OP02", "OP02-036"]],
  ["onepiece", ["Portgas.D.Ace (Parallel)", "OP02", "OP02-013"], ["Portgas.D.Ace", "OP02", "OP02-013-PAR", "Parallel"]],
  ["onepiece", ["Sabo (Alternate Art)", "OP15", "OP15-046"], ["Sabo (Alternate Art)", "OP15", "OP15-046-AA", "Alternate Art"]],
  ["onepiece", ["Shanks (Alternate Art)", "OP09", "OP09-004"], ["Shanks (004) (Alternate Art)", "OP09", "OP09-004-AA", "Alternate Art"]],
  ["onepiece", ["Trafalgar Law (Alternate Art)", "OP05", "OP05-069"], ["Trafalgar Law (Alternate Art)", "OP05", "OP05-069-AA", "Alternate Art"]],
  ["onepiece", ["Vinsmoke Reiju (Alternate Art)", "OP12", "OP12-063"], ["Vinsmoke Reiju (Alternate Art)", "OP12", "OP12-063-AA", "Alternate Art"]],
  ["pokemon", ["Charcadet", "MEP", "022", "Foil"], ["Charcadet (#022)", "MEP", "022", "Foil"]],
  ["pokemon", ["Tepig", "WHT", "096", "EN"], ["Tepig", "WHT", "096"]],
  ["riftbound", ["Charm", "OGN", "43"], ["Charm", "OGN", "43"]],
  ["riftbound", ["Defy", "OGN", "45"], ["Defy", "OGN", "45"]],
];

test("G767: nos 15 pares, a esgotada leva à versão à venda, nunca a carta de outro número", () => {
  const carta = (game, [name, set, number, variant = ""], i, lado) =>
    C({ slug: `t-par-${i}-${lado}`, game, name, set, number, variant, price: lado === "a" ? 20 : 10, qty: lado === "a" ? 0 : 1, soldOut: lado === "a" });
  const pares = PARES.map(([game, a, b], i) => [carta(game, a, i, "a"), carta(game, b, i, "b")]);
  // A loja inteira: as 15 à venda e mais uma carta de outro número com o mesmo nome em cada jogo.
  const loja = [
    ...pares.map(([, b]) => b),
    C({ slug: "t-nami-outra", game: "onepiece", name: "Nami", set: "OP01", number: "OP01-016" }),
    C({ slug: "t-tepig-outra", game: "pokemon", name: "Tepig", set: "SVI", number: "030" }),
  ];
  for (const [a, b] of pares) {
    const next = cardNext(otherVersion(relatedCards(a, loja).versions), "grade", `/singles/${a.game}`);
    assert.equal(next.href, `/carta/${b.slug}`, a.name);
    assert.equal(next.label, `${b.number} · NM · ${brlDe(10)} no Pix ›`, a.name);
    assert.doesNotMatch(next.text, /mesma carta|idioma|japon|ingl/i);
  }
});

test("G747: no celular, a página não encontrada encolhe e põe SELADOS e SINGLES lado a lado", async () => {
  const { default: NotFound } = await import("../app/not-found.tsx");
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const html = renderToStaticMarkup(createElement(NotFound));
  const classes = (re) => (html.match(re)?.[1] ?? "").split(/\s+/);
  // O cartão: menos espaço só abaixo de sm; acima, como hoje.
  const caixa = classes(/<div class="([^"]*max-w-\[1100px\][^"]*)"/);
  assert.ok(caixa.includes("py-5") && caixa.includes("sm:py-16") && !caixa.includes("py-12"));
  const cartao = classes(/<div class="(sticker sticker-5[^"]*)"/);
  for (const c of ["gap-4", "py-5", "sm:gap-5", "sm:py-12"]) {
    assert.ok(cartao.includes(c), c);
  }
  assert.ok(!cartao.includes("gap-5") && !cartao.includes("py-8"));
  const mascote = classes(/<img[^>]*class="([^"]*)"/);
  for (const c of ["h-14", "w-14", "sm:h-20", "sm:w-20"]) {
    assert.ok(mascote.includes(c), c);
  }
  // Os 3 botões em 2 colunas; ACESSORIOS na largura toda, embaixo.
  const nav = classes(/<nav[^>]*class="([^"]*)"/);
  assert.ok(nav.includes("grid-cols-2") && nav.includes("sm:flex") && !nav.includes("grid-cols-1"));
  const botoes = [...html.matchAll(/<a class="([^"]*)" href="\/(selado|singles|acessorios)"/g)].map((m) => [m[2], m[1].split(/\s+/)]);
  assert.deepEqual(botoes.map(([h]) => h), ["selado", "singles", "acessorios"]);
  assert.deepEqual(botoes.map(([, c]) => c.includes("max-sm:col-span-2")), [false, false, true]);
  // A página de erro usa o mesmo cartão e segue com os botões um embaixo do outro.
  assert.match(le("components/ui/ErrorScreen.tsx"), /grid w-full max-w-md grid-cols-1 gap-3 sm:flex/);
});
