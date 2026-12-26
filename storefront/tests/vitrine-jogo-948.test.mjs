import "./hooks.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";

// G948: as páginas de jogo (/pokemon-tcg, /one-piece-card-game, /riftbound) são a chegada da busca.
// V2: com menos de 6 selados, 6 cartas avulsas, da mais cara à mais barata. V3: a barra de abas
// rola até a aba do jogo e a marca como atual. (A V1 saiu: o topo do celular é o da G743.)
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

const { HUB_SINGLES_BELOW, HUB_SINGLES_COUNT, hubSingles } = await import("../lib/hub-shelf.ts");
const { TAB_FADE_LEFT, TAB_FADE_RIGHT, tabScroll, scrollToCurrentTab } = await import("../lib/tab-scroll.ts");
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
  // No celular (G743), sem classe de ordem: logo depois dos selados, antes dos botões e do texto.
  const abre = hub.slice(hub.lastIndexOf("<section", avulsas), avulsas);
  assert.match(abre, /<section className="mt-10 max-sm:mt-8 max-sm:flex max-sm:flex-col">/);
  assert.doesNotMatch(abre, /order-/);
  const fim = hub.indexOf("</section>", avulsas);
  assert.match(hub.slice(fim, hub.indexOf("<SealedShelfLinks")), /^<\/section>\s*\)\}\s*<\/div>\s*$/, "fecha o bloco do topo");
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
  // O efeito só chama a função testada abaixo; ele não escolhe a aba por conta própria. Na 1ª
  // vez (a carga) passa false; depois de cada troca de página, true.
  assert.match(
    efeito,
    /^useLayoutEffect\(\(\) => \{\s*scrollToCurrentTab\(scrollerRef\.current, navigated\.current\);\s*navigated\.current = true;\s*$/,
  );
  assert.match(fonte, /\n {2}const navigated = useRef\(false\);\n {2}useLayoutEffect\(\(\) => \{/);
  const funcao = le("lib/tab-scroll.ts");
  const corpo = funcao.slice(funcao.indexOf("export function scrollToCurrentTab"));
  assert.match(corpo, /el\.scrollWidth <= el\.clientWidth/, "sem rolagem de lado (640 ou mais) nada muda");
  assert.match(corpo, /el\.scrollTo\(\{ left, behavior: "instant" \}\)/);
  assert.doesNotMatch(corpo, /scrollIntoView|window\.scroll/);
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

// Item 5 do ACEITE da #440: a barra rolava até qualquer aba com aria-current. Em /acessorios,
// /torneios e /loja ela abria rolada, e no ar abre no começo. Agora só a aba de jogo faz rolar.
// A barra de mentira abaixo usa as abas que o TabBar desenha de verdade, uma ao lado da outra
// com 120 px cada, numa barra de 360 px. Todas as abas depois da 3ª ficam fora da tela.
const ABA_PX = 120;
const BARRA_PX = 360;
const atributos = (tag) => {
  const out = {};
  for (const m of tag.matchAll(/\s([a-zA-Z-:]+)(?:="([^"]*)")?/g)) {
    out[m[1]] = m[2] ?? "";
  }
  return out;
};
// O mesmo que o querySelector faz com seletores de atributo, como [a] e [a="b"], com ou sem a
// tag na frente. Qualquer outro seletor quebra o teste, para que um mutante não passe calado.
const casa = (seletor, tag, attrs) => {
  const m = seletor.match(/^([a-z]+)?((?:\[[^\]]+\])+)$/);
  if (!m) {
    throw new Error(`seletor que o teste não sabe ler: ${seletor}`);
  }
  if (m[1] && m[1] !== tag) {
    return false;
  }
  return [...m[2].matchAll(/\[([^\]=]+)(?:="([^"]*)")?\]/g)].every(([, nome, valor]) =>
    valor === undefined ? nome in attrs : attrs[nome] === valor,
  );
};
const barraDe = (rota) => {
  globalThis.__rota = rota;
  const html = renderToStaticMarkup(
    createElement(TabBar, {
      games: [
        { id: "pokemon", name: "Pokémon", hub: "/pokemon-tcg" },
        { id: "onepiece", name: "One Piece", hub: "/one-piece-card-game" },
        { id: "riftbound", name: "Riftbound", hub: "/riftbound" },
      ],
      showAccessories: true,
    }),
  );
  // Os itens da lista de cada jogo (role="menuitem") ficam na lista fechada, presa à aba do
  // jogo: eles ficam com a caixa da aba, e só as abas ocupam lugar na barra.
  let n = -1;
  const abas = [...html.matchAll(/<a\s[^>]*>/g)].map((m) => {
    const attrs = atributos(m[0]);
    if (attrs.role !== "menuitem") {
      n += 1;
    }
    return { attrs, caixa: { left: n * ABA_PX, right: (n + 1) * ABA_PX } };
  });
  const rolagens = [];
  // A caixa de cada aba anda com a rolagem da barra, como no navegador.
  const barra = {
    scrollWidth: (n + 1) * ABA_PX,
    clientWidth: BARRA_PX,
    scrollLeft: 0,
    getBoundingClientRect: () => ({ left: 0, right: BARRA_PX }),
    querySelector: (seletor) => {
      const achada = abas.find((a) => casa(seletor, "a", a.attrs));
      return achada
        ? {
            getBoundingClientRect: () => ({
              left: achada.caixa.left - barra.scrollLeft,
              right: achada.caixa.right - barra.scrollLeft,
            }),
          }
        : null;
    },
    scrollTo: (o) => rolagens.push(o),
  };
  return { abas, barra, rolagens };
};

test("G948 item 5: na carga, com aria-current numa aba que não é de jogo, a barra não rola", () => {
  for (const [rota, href] of [
    ["/acessorios", "/acessorios"],
    ["/acessorio/sleeve-x", "/acessorios"],
    ["/torneios", "/torneios"],
    ["/loja", "/loja"],
  ]) {
    const { abas, barra, rolagens } = barraDe(rota);
    const atual = abas.filter((a) => a.attrs["aria-current"] === "page");
    // Prova de que o caso existe: a aba atual está lá e fora da tela. Rolar até ela daria rolagem.
    assert.equal(atual.length, 1, `${rota}: uma aba atual`);
    assert.equal(atual[0].attrs.href, href, rota);
    assert.ok(atual[0].caixa.right > BARRA_PX - TAB_FADE_RIGHT, `${rota}: a aba atual fica fora da tela`);
    scrollToCurrentTab(barra, false);
    assert.deepEqual(rolagens, [], `${rota}: a barra abre no começo, como no ar`);
    // Nem com a aba meio cortada na ponta: na carga, a barra não rola para ela.
    barra.scrollLeft = atual[0].caixa.left + ABA_PX / 2 - BARRA_PX;
    scrollToCurrentTab(barra, false);
    assert.deepEqual(rolagens, [], `${rota}: carga com a aba cortada`);
  }
});

test("G948 item 5: na página do jogo, a barra segue rolando até a aba dele", () => {
  // HOME 0-120, Pokémon 120-240, One Piece 240-360, Riftbound 360-480. A sombra da direita
  // cobre de 304 a 360.
  const esperado = { "/one-piece-card-game": 56, "/riftbound": 176 };
  for (const [rota, left] of Object.entries(esperado)) {
    for (const depoisDaTroca of [false, true]) {
      const { barra, rolagens } = barraDe(rota);
      scrollToCurrentTab(barra, depoisDaTroca);
      assert.deepEqual(rolagens, [{ left, behavior: "instant" }], `${rota} ${depoisDaTroca}`);
    }
  }
  // Pokémon já está inteiro na tela: não rola. Na home, nenhuma aba de jogo é a atual.
  for (const rota of ["/pokemon-tcg", "/", "/singles/onepiece"]) {
    for (const depoisDaTroca of [false, true]) {
      const { barra, rolagens } = barraDe(rota);
      scrollToCurrentTab(barra, depoisDaTroca);
      assert.deepEqual(rolagens, [], `${rota} ${depoisDaTroca}`);
    }
  }
  // Sem rolagem de lado (640 ou mais), nada muda nem na página do jogo.
  const { barra, rolagens } = barraDe("/riftbound");
  barra.clientWidth = barra.scrollWidth;
  scrollToCurrentTab(barra, false);
  scrollToCurrentTab(barra, true);
  assert.deepEqual(rolagens, []);
  scrollToCurrentTab(null, true);
});

// 2º ACEITE da #440 (QA, 8baea939d4dc): no hub do One Piece a barra abre rolada e ACESSÓRIOS
// aparece pela metade na ponta. O toque abre /acessorios sem recarregar, e a aba acesa ficava
// cortada sob a sombra. Agora, depois da troca, ela rola o mínimo até ficar inteira.
test("2º ACEITE da #440: o caso da QA (390, One Piece em 186, toque em ACESSÓRIOS)", () => {
  // Medidas da QA a 390: barra de 16 a 374, rolada 186, ACESSÓRIOS de 314 a 448 (134 px).
  const { abas } = barraDe("/acessorios");
  const acessorios = abas.find((a) => a.attrs.href === "/acessorios");
  assert.equal(acessorios.attrs["aria-current"], "page");
  const rolagens = [];
  const barra = {
    scrollWidth: 900,
    clientWidth: 358,
    scrollLeft: 186,
    getBoundingClientRect: () => ({ left: 16, right: 374 }),
    querySelector: (seletor) =>
      casa(seletor, "a", acessorios.attrs)
        ? { getBoundingClientRect: () => ({ left: 314 - (barra.scrollLeft - 186), right: 448 - (barra.scrollLeft - 186) }) }
        : null,
    scrollTo: (o) => rolagens.push(o),
  };
  // Na carga direta a barra não se move.
  scrollToCurrentTab(barra, false);
  assert.deepEqual(rolagens, []);
  // Depois do toque: rola 130 (448 − 318), o mínimo para a aba sair da sombra da direita.
  scrollToCurrentTab(barra, true);
  assert.deepEqual(rolagens, [{ left: 316, behavior: "instant" }]);
  barra.scrollLeft = 316;
  const caixa = barra.querySelector('[data-tab][aria-current="page"]').getBoundingClientRect();
  assert.deepEqual(caixa, { left: 184, right: 318 });
  assert.ok(caixa.left >= 16 + TAB_FADE_LEFT, "fora da sombra da esquerda");
  assert.ok(caixa.right <= 374 - TAB_FADE_RIGHT, "fora da sombra da direita");
  // Já inteira: uma nova volta do efeito não mexe a barra.
  scrollToCurrentTab(barra, true);
  assert.equal(rolagens.length, 1);
});

test("2º ACEITE da #440: depois da troca, cada aba cortada fica inteira; inteira ou fora, parada", () => {
  for (const [rota, href] of [
    ["/acessorios", "/acessorios"],
    ["/acessorio/sleeve-x", "/acessorios"],
    ["/torneios", "/torneios"],
    ["/loja", "/loja"],
  ]) {
    // Cortada na ponta direita: metade na barra, metade fora.
    const cortada = barraDe(rota);
    const aba = cortada.abas.find((a) => a.attrs.href === href);
    cortada.barra.scrollLeft = aba.caixa.left + ABA_PX / 2 - BARRA_PX;
    scrollToCurrentTab(cortada.barra, true);
    assert.deepEqual(
      cortada.rolagens,
      [{ left: aba.caixa.right - (BARRA_PX - TAB_FADE_RIGHT), behavior: "instant" }],
      `${rota}: rola o mínimo`,
    );
    // Cortada sob a sombra da esquerda: volta o mínimo.
    const esquerda = barraDe(rota);
    esquerda.barra.scrollLeft = aba.caixa.left + ABA_PX / 2;
    scrollToCurrentTab(esquerda.barra, true);
    assert.deepEqual(esquerda.rolagens, [{ left: aba.caixa.left - TAB_FADE_LEFT, behavior: "instant" }], `${rota}: esquerda`);
    // Já inteira e fora das sombras: parada.
    const inteira = barraDe(rota);
    inteira.barra.scrollLeft = aba.caixa.left - 100;
    scrollToCurrentTab(inteira.barra, true);
    assert.deepEqual(inteira.rolagens, [], `${rota}: inteira`);
    // Toda fora da barra (nada dela aparece): parada, como pede a decisão do Lead.
    const fora = barraDe(rota);
    scrollToCurrentTab(fora.barra, true);
    assert.deepEqual(fora.rolagens, [], `${rota}: fora da barra`);
  }
});
