import "./hooks.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";

// G948: as páginas de jogo (/pokemon-tcg, /one-piece-card-game, /riftbound) são a chegada da busca.
// V1: no celular, botões e 1 frase de estoque logo abaixo do H1, e a 1ª grade antes do texto e do
// frete. V2: com menos de 6 selados, 6 cartas avulsas, da mais cara à mais barata. V3: a barra de
// abas rola até a aba do jogo e a marca como atual.
globalThis.__rota = "/";
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "next/link") {
      return next("next/link.js", ctx);
    }
    if (spec === "next/navigation") {
      return {
        url: "data:text/javascript,export const usePathname = () => globalThis.__rota",
        shortCircuit: true,
      };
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

const { HUB_SINGLES_BELOW, HUB_SINGLES_COUNT, hubSingles, stockLine } = await import("../lib/hub-shelf.ts");
const { TAB_FADE_LEFT, TAB_FADE_RIGHT, tabScroll } = await import("../lib/tab-scroll.ts");
const { GAME_HUBS } = await import("../lib/game-hubs.ts");
const { default: TabBar } = await import("../components/chrome/TabBar.tsx");
const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement } = await import("react");

const le = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const hub = le("components/hub/GameHubPage.tsx");

// ---------- V2 ----------

const cartas = (precos) => precos.map((price, i) => ({ slug: `c${i}`, price }));

test("V2: com menos de 6 selados, 6 cartas da mais cara à mais barata", () => {
  assert.equal(HUB_SINGLES_BELOW, 6);
  assert.equal(HUB_SINGLES_COUNT, 6);
  const lista = cartas([0.07, 120, 3.5, 980, 15, 980.5, 44, 7, 260]);
  const antes = lista.map((c) => c.slug);
  const seis = hubSingles(lista, 3);
  assert.deepEqual(
    seis.map((c) => c.price),
    [980.5, 980, 260, 120, 44, 15],
  );
  assert.deepEqual(lista.map((c) => c.slug), antes, "não reordena a lista do catálogo");
  assert.equal(hubSingles(lista, 5).length, 6, "5 selados: ainda entra");
  assert.equal(hubSingles(lista, 0).length, 6, "sem selado: entra");
});

test("V2: com 6 selados ou mais, nada muda", () => {
  const lista = cartas([1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(hubSingles(lista, 6), []);
  assert.deepEqual(hubSingles(lista, 40), []);
});

test("V2: com menos de 6 cartas, entram todas", () => {
  assert.deepEqual(
    hubSingles(cartas([2, 9, 4]), 3).map((c) => c.price),
    [9, 4, 2],
  );
  assert.deepEqual(hubSingles([], 3), []);
});

test("V2: a seção vem logo depois da grade de selados, com o card e a grade de sempre", () => {
  assert.match(hub, /const singles = hubSingles\(cards, boxes\.length\);/);
  const selados = hub.indexOf("title={`Selados ${gameName} em estoque`}");
  const avulsas = hub.indexOf("title={`Cartas avulsas ${gameName} em estoque`}");
  assert.ok(selados > 0 && avulsas > selados);
  assert.ok(avulsas < hub.indexOf("<SealedShelfLinks"), "antes das prateleiras e das coleções");
  const secao = hub.slice(avulsas, hub.indexOf("</section>", avulsas));
  assert.match(secao, /action=\{\{ label: "VER TODAS ›", href: `\/singles\/\$\{hub\.game\}` \}\}/);
  assert.match(secao, /grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 lg:gap-5/);
  assert.match(secao, /<TrackViewItemList\s+items=\{singles\}/);
  assert.match(secao, /<SingleCard key=\{s\.slug\} item=\{s\} showLanguage \/>/);
  assert.match(hub, /\{singles\.length > 0 && \(/);
});

// ---------- V1 ----------

// Preços em centavos, como no catálogo.
const selados = [{ price: 66999 }, { price: 438990 }, { price: 120000 }, { price: 9900, shipsFrom: "2027-01-10" }];

test("V1: a frase do celular diz 'selados'; a do computador segue igual", () => {
  const avulsas = [{ price: 7 }, { price: 300 }];
  assert.equal(
    stockLine(selados, avulsas, true, "selados"),
    "Em estoque hoje: 3 selados a partir de R$ 669,99 e 2 cartas avulsas a partir de R$ 0,07.",
  );
  assert.equal(
    stockLine(selados, avulsas),
    "Em estoque hoje: 3 produtos selados a partir de R$ 669,99 e 2 cartas avulsas a partir de R$ 0,07.",
  );
  assert.equal(stockLine(selados, avulsas, false), "Em estoque hoje: 3 produtos selados e 2 cartas avulsas.");
  assert.equal(stockLine([], [{ price: 500 }], true, "selados"), "Em estoque hoje: 1 cartas avulsas a partir de R$ 5,00.");
  assert.equal(stockLine([], []), "");
});

// A ordem dos filhos do bloco, como está no HTML (computador) e pela classe order-N (celular).
const bloco = hub.slice(hub.indexOf('<div className="flex flex-col md:block">'), hub.indexOf("<SealedShelfLinks"));
const marcas = {
  abertura: "<CategoryIntro",
  presente: "<GiftPickupLine",
  vitrine: "<GiftShelf",
  frete: "<ShippingFacts",
  botoes: "SELADOS {pixelText(gameName)}",
  frase: 'stockLine(boxes, cards, true, "selados")',
  selados: "Selados ${gameName} em estoque",
  avulsas: "Cartas avulsas ${gameName} em estoque",
};
const classeDeOrdem = {
  abertura: /<CategoryIntro className="[^"]*\border-(\d)\b/,
  presente: /<GiftPickupLine [^>]*className="[^"]*\border-(\d)\b/,
  vitrine: /<GiftShelf[^>]*?className="[^"]*\border-(\d)\b/,
  frete: /<ShippingFacts [^>]*className="[^"]*\border-(\d)\b/,
  botoes: /<div className="[^"]*\border-(\d)\b[^"]*">\s*\{boxes\.length > 0/,
  frase: /<p className="[^"]*\border-(\d)\b[^"]*">\s*\{stockLine\(boxes, cards, true, "selados"\)/,
  selados: /<section className="[^"]*\border-(\d)\b[^"]*">\s*<SectionHead\s+title=\{`Selados/,
  avulsas: /<section className="[^"]*\border-(\d)\b[^"]*">\s*<SectionHead\s+title=\{`Cartas avulsas/,
};
const ordem = (nome) => {
  const m = bloco.match(classeDeOrdem[nome]);
  assert.ok(m, `sem order-N em ${nome}`);
  return Number(m[1]);
};

test("V1: o bloco é coluna no celular e volta a ser block a partir de 768", () => {
  assert.ok(bloco.length > 0);
  assert.match(hub, /<div className="flex flex-col md:block">/);
});

test("V1 celular: botões, frase, selados, avulsas; depois texto, presente e frete", () => {
  const seq = ["botoes", "frase", "selados", "avulsas", "abertura", "presente", "vitrine", "frete"];
  const n = seq.map(ordem);
  assert.deepEqual(n, [...n].sort((a, b) => a - b), `ordem no celular: ${seq.map((s, i) => `${s}=${n[i]}`).join(" ")}`);
  assert.equal(new Set(n).size, n.length, "sem empate de ordem");
});

test("V1 computador: a ordem do HTML é a de antes", () => {
  const seq = ["abertura", "presente", "vitrine", "frete", "botoes", "frase", "selados", "avulsas"];
  const pos = seq.map((s) => bloco.indexOf(marcas[s]));
  assert.deepEqual(pos, [...pos].sort((a, b) => a - b));
});

test("V1: a frase curta só no celular; no computador ela segue dentro da abertura", () => {
  assert.match(hub, /<p className="order-2 [^"]*md:hidden">\s*\{stockLine\(boxes, cards, true, "selados"\)\}/);
  assert.match(hub, /\{hub\.lead\} <span className="hidden md:inline">\{stockLine\(boxes, cards\)\}<\/span> Pague por Pix/);
});

test("V1: margens do celular sem mudar as do computador", () => {
  assert.match(hub, /<div className="order-1 flex flex-wrap gap-3 md:mt-5">/, "botões colados no H1 só no celular");
  assert.match(hub, /<p className="order-2 mt-3 /, "frase colada nos botões");
  assert.match(hub, /<section className="order-3 mt-6 md:mt-10">/);
  assert.match(hub, /<section className="order-4 mt-8 md:mt-10">/);
  // Títulos das grades no tamanho "sm": 26 px no celular, 38 px no computador como antes.
  assert.equal((hub.match(/size="sm"/g) ?? []).length, 2, "as duas grades com título sm");
  assert.equal((hub.match(/size="md"/g) ?? []).length, 1, "o H1 segue md");
  assert.match(le("components/ui/SectionHead.tsx"), /sm: "text-\[26px\] sm:text-\[38px\]"/);
  assert.match(hub, /<CategoryIntro className="order-5 max-md:mt-8">/);
  assert.match(hub, /<ShippingFacts freeShippingMinBRL=\{freeShippingMinBRL\} className="order-8" \/>/);
  // As classes extras entram no fim, sem tirar as de antes.
  assert.match(le("components/singles/CategoryExtras.tsx"), /className=\{`mt-4 max-w-3xl text-\[15px\] leading-relaxed text-muted \$\{className\}`\}/);
  assert.match(
    le("components/ui/ShippingFacts.tsx"),
    /className=\{`mt-4 max-w-3xl rounded-\[10px\] border-2 border-outline bg-surface px-4 py-3 text-\[13px\] leading-relaxed text-white \$\{className\}`\}/,
  );
});

test("V1: no celular só SELADOS e CARTAS AVULSAS sob o H1; o presente segue no computador", () => {
  assert.match(hub, /\{gift && \(\s*<Link href=\{guidePath\(gift\)\} className=\{`\$\{chip\} max-md:hidden`\}>/);
  assert.equal((hub.match(/max-md:hidden/g) ?? []).length, 2, "no celular somem só o botão de presente e o VER TODOS repetido");
  assert.match(
    hub,
    /action=\{\{ label: "VER TODOS ›", href: `\/selado\/\$\{hub\.game\}`, className: "max-md:hidden" \}\}/,
    "VER TODOS dos selados some só no celular",
  );
  assert.match(hub, /action=\{\{ label: "VER TODAS ›", href: `\/singles\/\$\{hub\.game\}` \}\}/, "VER TODAS das avulsas fica");
});

test("SectionHead: a classe do link entra só quando vem; sem ela, o HTML é o de antes", async () => {
  const { default: SectionHead } = await import("../components/ui/SectionHead.tsx");
  const sem = renderToStaticMarkup(createElement(SectionHead, { title: "T", action: { label: "VER", href: "/x" } }));
  assert.match(sem, /<a class="inline-flex min-h-11 items-center font-pixel text-\[10px\] text-white" href="\/x">/);
  const com = renderToStaticMarkup(
    createElement(SectionHead, { title: "T", action: { label: "VER", href: "/x", className: "max-md:hidden" } }),
  );
  assert.match(com, /<a class="inline-flex min-h-11 items-center font-pixel text-\[10px\] text-white max-md:hidden" href="\/x">/);
});

// ---------- V3 ----------

test("V3: aba fora da tela à direita rola o mínimo, até sair da sombra", () => {
  assert.equal(TAB_FADE_LEFT, 40);
  assert.equal(TAB_FADE_RIGHT, 56);
  // Barra de 16 a 374 (390 de tela), ONE PIECE de 300 a 420.
  assert.equal(tabScroll({ left: 16, right: 374, scrollLeft: 0 }, { left: 300, right: 420 }), 102);
  // Mesma conta com a barra já rolada 10.
  assert.equal(tabScroll({ left: 16, right: 374, scrollLeft: 10 }, { left: 300, right: 420 }), 112);
  // A borda da sombra conta: a aba que termina em 318 (374 − 56) já está inteira.
  assert.equal(tabScroll({ left: 16, right: 374, scrollLeft: 0 }, { left: 200, right: 318 }), undefined);
  assert.equal(tabScroll({ left: 16, right: 374, scrollLeft: 0 }, { left: 200, right: 319 }), 1);
});

test("V3: aba visível não rola; aba sob a sombra da esquerda volta", () => {
  assert.equal(tabScroll({ left: 16, right: 374, scrollLeft: 0 }, { left: 16, right: 90 }), undefined, "HOME");
  // Rolada 100: a sombra da esquerda aparece e cobre de 16 a 56.
  assert.equal(tabScroll({ left: 16, right: 374, scrollLeft: 100 }, { left: 60, right: 140 }), undefined);
  assert.equal(tabScroll({ left: 16, right: 374, scrollLeft: 100 }, { left: 30, right: 110 }), 74);
  assert.equal(tabScroll({ left: 16, right: 374, scrollLeft: 3 }, { left: 10, right: 80 }), 0, "nunca menos que 0");
  // Com a barra deslocada (o Container tem margem), a conta usa a borda da barra, não a da tela.
  assert.equal(tabScroll({ left: 40, right: 398, scrollLeft: 100 }, { left: 50, right: 130 }), 70);
});

test("V3: só a barra rola, sem animação, ao abrir cada página", () => {
  const fonte = le("components/chrome/TabBar.tsx");
  const efeito = fonte.slice(fonte.indexOf("useLayoutEffect(() => {"), fonte.indexOf("}, [pathname]);"));
  assert.ok(efeito.length > 0);
  assert.match(efeito, /querySelector<HTMLElement>\('\[aria-current="page"\]'\)/);
  assert.match(efeito, /el\.scrollWidth <= el\.clientWidth/, "sem rolagem de lado (640 ou mais) nada muda");
  assert.match(efeito, /el\.scrollTo\(\{ left, behavior: "instant" \}\)/);
  assert.doesNotMatch(efeito, /scrollIntoView|window\.scroll/);
});

test("V3 (M11 do QA): a barra rola de novo a cada troca de página, sem recarregar", () => {
  // Com [] a barra só rolava na 1ª carga: ao ir de um jogo a outro pelo menu, a aba nova
  // podia ficar escondida.
  const fonte = le("components/chrome/TabBar.tsx");
  const inicio = fonte.indexOf("useLayoutEffect(() => {");
  assert.ok(inicio > 0);
  const fecho = fonte.slice(inicio).match(/\n {2}\}, \[([^\]]*)\]\);/);
  assert.ok(fecho, "o efeito fecha com a lista de dependências");
  assert.equal(fecho[1], "pathname");
});

test("V2 (M17 do QA): a lista de avulsas tem listId próprio na medição", () => {
  // hub_<jogo> é a lista dos selados; as avulsas não podem cair nela.
  const secao = hub.slice(hub.indexOf("title={`Cartas avulsas ${gameName} em estoque`}"));
  assert.match(secao, /<TrackViewItemList\s+items=\{singles\}\s+listId=\{`hub_\$\{hub\.game\}_avulsas`\}/);
  assert.match(hub, /<SealedGrid list=\{shown\} listId=\{`hub_\$\{hub\.game\}`\}/);
});

test("V3: o layout passa a página de cada jogo para a barra", () => {
  assert.match(le("app/layout.tsx"), /hub: hubFor\(g\.id\)\?\.path/);
  assert.deepEqual(
    GAME_HUBS.map((h) => [h.game, h.path]),
    [
      ["pokemon", "/pokemon-tcg"],
      ["onepiece", "/one-piece-card-game"],
      ["riftbound", "/riftbound"],
    ],
  );
});

const GAMES = [
  { id: "pokemon", name: "Pokémon", hub: "/pokemon-tcg" },
  { id: "onepiece", name: "One Piece", hub: "/one-piece-card-game" },
  { id: "riftbound", name: "Riftbound" },
];
const aba = (rota, id) => {
  globalThis.__rota = rota;
  const html = renderToStaticMarkup(createElement(TabBar, { games: GAMES, showAccessories: true }));
  const m = html.match(new RegExp(`<a (?=[^>]*aria-haspopup="menu")[^>]*href="/singles/${id}"[^>]*>`));
  assert.ok(m, `sem a aba ${id}`);
  return { tag: m[0], html };
};

test("V3: na página do jogo, a aba dele é a atual (aria-current) e acende no celular", () => {
  const { tag, html } = aba("/one-piece-card-game", "onepiece");
  assert.match(tag, /aria-current="page"/);
  const classes = tag.match(/class="([^"]*)"/)[1].split(/\s+/);
  assert.ok(classes.includes("max-md:bg-brand") && classes.includes("max-md:text-white"));
  assert.ok(!classes.includes("bg-brand"), "a partir de 768 a aba fica como antes");
  assert.equal(html.match(/aria-current="page"/g)?.length, 1, "só uma aba atual");
  assert.doesNotMatch(aba("/one-piece-card-game", "pokemon").tag, /aria-current/);
});

test("V3: fora da página do jogo, nenhuma aba de jogo é a atual", () => {
  for (const rota of ["/", "/singles/onepiece", "/selado/onepiece", "/one-piece-card-gamex"]) {
    for (const id of ["pokemon", "onepiece", "riftbound"]) {
      const { tag } = aba(rota, id);
      assert.doesNotMatch(tag, /aria-current/, `${rota} ${id}`);
      assert.doesNotMatch(tag, /max-md:bg-brand/, `${rota} ${id}`);
    }
  }
  // Jogo sem página própria: nunca é a atual, nem com a rota vazia.
  assert.doesNotMatch(aba("", "riftbound").tag, /aria-current/);
  assert.match(aba("/pokemon-tcg", "pokemon").tag, /aria-current="page"/);
});
