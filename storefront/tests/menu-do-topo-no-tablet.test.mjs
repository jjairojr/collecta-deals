import "./hooks.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";

// Lote 257 B (G794): de 640 a cerca de 1100 a barra de baixo do topo passava da tela e o
// INSERT COIN ficava por cima de A LOJA. Agora, de 640 a 1023, o fim da barra vai para o MAIS ▾
// (ACESSORIOS só até 767), o INSERT COIN só aparece de 1280 em diante, e até 1023, e em toda tela
// sem mouse, o toque no jogo abre a lista. Na barra de cima, a primeira frase corta com "…" e o
// P1 fica inteiro. Tudo por classe: nada mede a tela no navegador.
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

const { default: TabBar, MoreList, TOQUE_NAVEGA, toqueAbreLista } = await import(
  "../components/chrome/TabBar.tsx"
);
const { default: AnnouncementBar } = await import("../components/chrome/AnnouncementBar.tsx");
const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement } = await import("react");

const GAMES = [
  { id: "onepiece", name: "One Piece" },
  { id: "pokemon", name: "Pokémon", graded: true },
];
const barra = (rota, showAccessories = true) => {
  globalThis.__rota = rota;
  return renderToStaticMarkup(createElement(TabBar, { games: GAMES, showAccessories }));
};
const classeDo = (html, texto) => {
  const m = html.match(new RegExp(`<a [^>]*class="([^"]*)"[^>]*>${texto}</a>`));
  assert.ok(m, `sem o link ${texto}`);
  return m[1].split(/\s+/);
};
const botaoMais = (html) => {
  const m = html.match(/<button [^>]*class="([^"]*)"[^>]*>MAIS/);
  assert.ok(m, "sem o botão MAIS");
  return { tag: m[0], cls: m[1].split(/\s+/) };
};
const itensDaLista = (html) => [...html.matchAll(/role="menuitem"[^>]*>([^<]+)<\/a>/g)].map((m) => m[1]);

test("de 640 a 1023, TORNEIOS e A LOJA saem da barra; ACESSORIOS sai só até 767", () => {
  const html = barra("/");
  assert.ok(classeDo(html, "TORNEIOS").includes("sm:max-lg:hidden"));
  assert.ok(classeDo(html, "A LOJA").includes("sm:max-lg:hidden"));
  assert.ok(classeDo(html, "ACESSORIOS").includes("sm:max-md:hidden"));
  // no celular continuam na faixa que rola, e de 1024 em diante voltam todos
  for (const t of ["TORNEIOS", "A LOJA", "ACESSORIOS"]) {
    assert.ok(classeDo(html, t).includes("flex"));
    assert.ok(!classeDo(html, t).some((c) => c.startsWith("max-sm:hidden") || c === "hidden"));
  }
});

test("as abas ficam mais justas só entre 640 e 1023", () => {
  const html = barra("/");
  for (const t of ["HOME", "TORNEIOS"]) {
    const c = classeDo(html, t);
    assert.ok(c.includes("px-4") && c.includes("sm:px-3") && c.includes("lg:px-5"));
    assert.ok(!c.includes("sm:px-5"));
  }
  const jogo = html.match(/<a [^>]*aria-haspopup="menu"[^>]*class="([^"]*)"/)[1].split(" ");
  assert.ok(jogo.includes("sm:px-3") && jogo.includes("lg:px-5") && !jogo.includes("sm:px-5"));
});

test("o MAIS só aparece de 640 a 1023, logo depois de A LOJA, com a seta e aria-haspopup", () => {
  const html = barra("/");
  const { tag, cls } = botaoMais(html);
  assert.match(tag, /aria-haspopup="menu"/);
  assert.match(tag, /aria-expanded="false"/);
  assert.match(tag, /type="button"/);
  assert.ok(html.indexOf(">A LOJA</a>") < html.indexOf(">MAIS"));
  const caixa = html.match(/<div class="([^"]*)"><button [^>]*>MAIS/)[1].split(" ");
  assert.ok(caixa.includes("hidden") && caixa.includes("sm:max-lg:flex"));
  assert.ok(cls.includes("px-3") && cls.includes("py-4") && cls.includes("text-[#8a8a92]"));
  assert.match(html, /MAIS<svg[^>]*lucide-chevron-down/);
});

test("a lista do MAIS traz ACESSORIOS (só até 767), TORNEIOS e A LOJA, nessa ordem", () => {
  const html = renderToStaticMarkup(createElement(MoreList, { pathname: "/", showAccessories: true }));
  assert.deepEqual(itensDaLista(html), ["ACESSORIOS", "TORNEIOS", "A LOJA"]);
  assert.match(html, /class="sticker w-\[188px\]/);
  assert.ok(classeDo(html, "ACESSORIOS").includes("md:hidden"));
  assert.ok(!classeDo(html, "TORNEIOS").includes("md:hidden"));
  assert.doesNotMatch(html, /aria-current/);
});

test("sem acessórios à venda, a lista do MAIS tem só TORNEIOS e A LOJA", () => {
  const html = renderToStaticMarkup(createElement(MoreList, { pathname: "/", showAccessories: false }));
  assert.deepEqual(itensDaLista(html), ["TORNEIOS", "A LOJA"]);
  assert.doesNotMatch(barra("/", false), />ACESSORIOS</);
});

test("em /loja o MAIS fica aceso e A LOJA da lista tem aria-current", () => {
  const { cls } = botaoMais(barra("/loja"));
  assert.ok(cls.includes("bg-brand") && cls.includes("text-white"));
  const lista = renderToStaticMarkup(createElement(MoreList, { pathname: "/loja", showAccessories: true }));
  assert.match(lista, /aria-current="page"[^>]*>A LOJA</);
  assert.equal(lista.match(/aria-current/g).length, 1);
  // em /torneios também; na home não
  assert.ok(botaoMais(barra("/torneios")).cls.includes("bg-brand"));
  assert.ok(!botaoMais(barra("/")).cls.includes("bg-brand"));
});

test("em /acessorios o MAIS acende só até 767, onde ACESSORIOS está dentro dele", () => {
  const { cls } = botaoMais(barra("/acessorios"));
  assert.ok(cls.includes("max-md:bg-brand") && cls.includes("max-md:text-white"));
  assert.ok(!cls.includes("bg-brand"));
  assert.ok(classeDo(barra("/acessorios"), "ACESSORIOS").includes("bg-brand"));
});

test("o toque no jogo abre a lista até 1023 e em toda tela sem mouse; com mouse de 1024 em diante, navega", () => {
  assert.equal(TOQUE_NAVEGA, "(min-width: 1024px) and (hover: hover)");
  const perguntas = [];
  const tela = (resposta) => ({
    matchMedia: (q) => {
      perguntas.push(q);
      return { matches: resposta };
    },
  });
  assert.equal(toqueAbreLista(tela(false)), true);
  assert.equal(toqueAbreLista(tela(true)), false);
  assert.deepEqual(perguntas, [TOQUE_NAVEGA, TOQUE_NAVEGA]);
  const fonte = readFileSync(new URL("../components/chrome/TabBar.tsx", import.meta.url), "utf8");
  // a pergunta antiga (só a largura) saiu
  assert.doesNotMatch(fonte, /min-width: 640px/);
  assert.match(fonte, /if \(!toqueAbreLista\(window\)\) \{\s+e\.currentTarget\.blur\(\);\s+return;/);
});

test("a lista do toque vale em qualquer largura; a do mouse só de 1024 em diante com mouse", () => {
  const html = barra("/");
  assert.match(html, /lg:\[@media\(hover:hover\)\]:block/);
  assert.doesNotMatch(html, /sm:block/);
  const fonte = readFileSync(new URL("../components/chrome/TabBar.tsx", import.meta.url), "utf8");
  assert.equal((fonte.match(/className="fixed z-50"/g) || []).length, 2);
  assert.doesNotMatch(fonte, /fixed z-50 sm:hidden/);
  // Esc fecha a lista e devolve o foco ao botão
  assert.match(fonte, /e\.key === "Escape"[\s\S]{0,80}triggerRef\.current\?\.focus\(\)/);
});

test("o INSERT COIN só aparece de 1280 em diante", () => {
  const html = barra("/");
  const coin = html.match(/<span class="([^"]*)">INSERT COIN/)[1].split(" ");
  assert.ok(coin.includes("hidden") && coin.includes("xl:flex") && !coin.includes("sm:flex"));
});

test("barra de cima: a 1ª frase corta com …, a 2ª aparece de 1024 e a 3ª de 1280; o P1 não encolhe", () => {
  const html = renderToStaticMarkup(createElement(AnnouncementBar, { extra: ["X".repeat(120)] }));
  const grupo = html.match(/<span class="([^"]*)"><span class="flex min-w-0/)[1].split(" ");
  assert.ok(grupo.includes("min-w-0") && grupo.includes("overflow-hidden") && grupo.includes("whitespace-nowrap"));
  assert.match(html, /<span class="truncate">X{120}<\/span>/);
  assert.match(html, /<span class="hidden lg:inline">A LOJA DE CARTAS/);
  assert.match(html, /<span class="hidden xl:inline">CARTA ORIGINAL/);
  const p1 = html.match(/<span class="([^"]*)">P1 · CONVIDADO/)[1].split(" ");
  assert.ok(p1.includes("shrink-0") && p1.includes("ml-auto") && p1.includes("sm:block"));
  // o ponto que pisca não some quando a frase corta
  assert.match(html, /inline-block h-2 w-2 shrink-0 rounded-full/);
  // o celular continua com a faixa que corre, sem corte
  assert.match(html, /flex w-max animate-marquee sm:hidden/);
});
