import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

// G742, G743 e G744: no celular, a lista de produtos vem logo depois do título. Este teste lê a
// árvore que cada página monta, sem navegador, e põe os filhos na ordem em que o celular mostra:
// num pai com max-sm:flex-col, pela classe max-sm:order-*, e nos outros, na ordem do HTML. Falha
// se qualquer coisa, além do caminho e dos títulos, aparecer antes da grade abaixo de 640 px.
const REACT = import.meta.resolve("react");
const faz = (fonte) => ({ url: `data:text/javascript,${encodeURIComponent(fonte)}`, shortCircuit: true });
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "next/navigation") {
      return faz(
        "export const notFound = () => { throw new Error('404'); };" +
          "export const redirect = (to) => { throw new Error('redirect ' + to); };" +
          "export const permanentRedirect = (to) => { throw new Error('redirect ' + to); };" +
          "export const useRouter=()=>({push(){},refresh(){},replace(){}});" +
          "export const usePathname=()=>'/';export const useSearchParams=()=>new URLSearchParams();",
      );
    }
    if (spec === "next/link") {
      return faz(`import { createElement } from "${REACT}"; export default ({ href, children, ...r }) => createElement('a', { href, ...r }, children);`);
    }
    if (spec === "next/image") {
      return faz(`import { createElement } from "${REACT}"; export default ({ src, alt }) => createElement('img', { src, alt });`);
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

// O catálogo de teste do lote 168a, lido pelo mesmo caminho da loja.
process.env.STOREFRONT_API = "https://teste.invalid";
process.env.STOREFRONT_TOKEN = "teste";
const cru = readFileSync(new URL("./catalogo-168a.json", import.meta.url), "utf8");
globalThis.fetch = async (url) =>
  new URL(String(url)).pathname === "/api/storefront"
    ? new Response(cru, { headers: { "content-type": "application/json" } })
    : new Response("", { status: 404 });

const { default: GameHubPage } = await import("../components/hub/GameHubPage.tsx");
const { default: CartinhasPage } = await import("../app/cartinhas-pokemon/page.tsx");
const { default: SeladoPage } = await import("../app/selado/[slug]/[colecao]/page.tsx");
const { default: AcessoriosPage } = await import("../app/acessorios/[categoria]/page.tsx");
const { default: GuiaPage } = await import("../app/guia/[slug]/page.tsx");
const { default: SectionHead } = await import("../components/ui/SectionHead.tsx");
const { default: SealedGrid } = await import("../components/SealedGrid.tsx");
const { default: SealedCard } = await import("../components/SealedCard.tsx");
const { default: Breadcrumb } = await import("../components/ui/Breadcrumb.tsx");
const { default: AlsoInCollection } = await import("../components/sealed/AlsoInCollection.tsx");
const { default: JsonLd } = await import("../components/seo/JsonLd.tsx");
const { GAME_HUBS } = await import("../lib/game-hubs.ts");
const { liveCollections, liveShelves } = await import("../lib/sealed-guide.ts");
const { liveCategories } = await import("../lib/accessory-guide.ts");
const { GUIDES } = await import("../lib/guides.ts");
const { loadCatalog } = await import("../lib/catalog.ts");
const catalogo = await loadCatalog();

const ehElemento = (n) => n !== null && typeof n === "object" && "type" in n && "props" in n;
const filhos = (n) => {
  const out = [];
  const anda = (c) => {
    if (Array.isArray(c)) {
      c.forEach(anda);
    } else if (ehElemento(c) && c.type === Fragment) {
      anda(c.props.children);
    } else if (c !== null && c !== undefined && c !== false && c !== true && c !== "") {
      out.push(c);
    }
  };
  anda(n.props?.children);
  return out;
};
const classe = (n) => (ehElemento(n) && typeof n.props.className === "string" ? n.props.className : "");
const ordem = (n) => {
  const c = classe(n);
  if (/(^|\s)max-sm:order-last(\s|$)/.test(c)) return Infinity;
  if (/(^|\s)max-sm:order-first(\s|$)/.test(c)) return -Infinity;
  const m = c.match(/(^|\s)max-sm:order-(\d+)(\s|$)/);
  return m ? Number(m[2]) : 0;
};
// Os filhos na ordem em que o celular mostra. Num pai sem flex-col no celular, é a ordem do HTML.
const naTela = (pai) => {
  const lista = filhos(pai);
  if (!/(^|\s)max-sm:flex-col(\s|$)/.test(classe(pai))) return lista;
  return lista.map((n, i) => ({ n, i })).sort((a, b) => ordem(a.n) - ordem(b.n) || a.i - b.i).map((x) => x.n);
};
// Tudo o que o celular mostra antes da primeira grade de selados, descendo da raiz até ela.
function antesDaGrade(raiz) {
  const caminho = [];
  const acha = (n) => {
    if (!ehElemento(n)) return false;
    if (n.type === SealedGrid) return true;
    for (const f of filhos(n)) {
      caminho.push([n, f]);
      if (acha(f)) return true;
      caminho.pop();
    }
    return false;
  };
  const raizes = Array.isArray(raiz) ? raiz : [raiz];
  const topo = { type: Fragment, props: { children: raizes } };
  assert.ok(acha(topo), "a página tem a grade de selados");
  const antes = [];
  for (const [pai, filho] of caminho) {
    const lista = naTela(pai);
    antes.push(...lista.slice(0, lista.indexOf(filho)));
  }
  return antes;
}
const nome = (n) =>
  ehElemento(n) ? (typeof n.type === "string" ? `<${n.type} class="${classe(n)}">` : n.type.name || "?") : JSON.stringify(n);
// O que pode vir antes da lista: o que não aparece (JsonLd), o caminho, os títulos sem o
// subtítulo no celular, a linha "Também" da coleção e uma caixa que só tem isso.
function permitido(n) {
  if (!ehElemento(n)) return false;
  if (n.type === JsonLd || n.type === Breadcrumb || n.type === AlsoInCollection) return true;
  if (n.type === SectionHead) {
    return n.props.eyebrowDesktopOnly === true && (!n.props.action || n.props.actionBelowOnMobile === true);
  }
  if (typeof n.type === "string" && /(^|\s)max-sm:hidden(\s|$)/.test(classe(n))) return true;
  if (typeof n.type === "string") {
    const fs = filhos(n);
    return fs.length > 0 && fs.every(permitido);
  }
  return false;
}
function confere(arvore, rotulo) {
  const antes = antesDaGrade(arvore);
  const fora = antes.filter((n) => !permitido(n)).map(nome);
  assert.deepEqual(fora, [], `${rotulo}: entrou acima da lista no celular`);
  return antes;
}
// A grade da página, para conferir a foto baixa.
function grade(arvore) {
  let achou = null;
  const anda = (n) => {
    if (achou || !ehElemento(n)) return;
    if (n.type === SealedGrid) achou = n;
    else filhos(n).forEach(anda);
  };
  anda({ type: Fragment, props: { children: arvore } });
  return achou;
}

const params = (o) => ({ params: Promise.resolve(o) });

/* ── G743 · os 3 hubs e as cartinhas ───────────────────────────────────────── */

test("G743: nos 3 hubs, só o título vem antes da lista no celular, com a foto baixa", async () => {
  assert.equal(GAME_HUBS.length, 3);
  for (const hub of GAME_HUBS) {
    const arvore = await GameHubPage({ hub });
    confere(arvore, hub.path);
    assert.equal(grade(arvore).props.shortPhoto, true, hub.path);
  }
});

test("G743: nas cartinhas Pokémon, só o título vem antes da lista no celular, com a foto baixa", async () => {
  const arvore = await CartinhasPage();
  confere(arvore, "/cartinhas-pokemon");
  assert.equal(grade(arvore).props.shortPhoto, true);
});

/* ── G742 · prateleiras, coleções e acessórios ────────────────────────────── */

test("G742: em toda prateleira e coleção selada no ar, só o caminho e o título vêm antes da lista", async () => {
  const paginas = [
    ...liveShelves(catalogo.sealed).map((s) => [s.shelf.game, s.shelf.slug]),
    ...liveCollections(catalogo.sealed).map((c) => [c.collection.game, c.collection.slug]),
  ];
  assert.ok(paginas.length >= 6, `${paginas.length} páginas no catálogo de teste`);
  let comTambem = 0;
  for (const [slug, colecao] of paginas) {
    const arvore = await SeladoPage(params({ slug, colecao }));
    const antes = confere(arvore, `/selado/${slug}/${colecao}`);
    comTambem += antes.some((n) => n.type === AlsoInCollection) ? 1 : 0;
    assert.equal(grade(arvore).props.shortPhoto, true, colecao);
  }
  assert.ok(comTambem > 0, "alguma coleção tem a linha Também acima da lista");
});

test("G742: em toda categoria de acessório no ar, só o caminho e o título vêm antes da lista", async () => {
  const categorias = liveCategories(catalogo.accessories);
  assert.ok(categorias.length >= 2);
  for (const { category } of categorias) {
    const arvore = await AcessoriosPage(params({ categoria: category.slug }));
    confere(arvore, `/acessorios/${category.slug}`);
    assert.equal(grade(arvore).props.shortPhoto, true, category.slug);
  }
});

/* ── G744 · a prateleira do guia com o botão de salto ─────────────────────── */

const secaoDaGrade = (arvore) => {
  let achou = null;
  const anda = (n) => {
    if (achou || !ehElemento(n)) return;
    if (n.type === "section" && filhos(n).some((f) => f.type === SealedGrid)) achou = n;
    else filhos(n).forEach(anda);
  };
  anda({ type: Fragment, props: { children: arvore } });
  return achou;
};

test("G744: no guia com salto, só o título da prateleira vem antes da grade, e a lista de nomes depois", async () => {
  const comSalto = GUIDES.filter((g) => g.shelf?.jump);
  assert.ok(comSalto.some((g) => g.slug === "presente-pokemon-ate-100"));
  for (const guia of comSalto) {
    const secao = secaoDaGrade(await GuiaPage(params({ slug: guia.slug })));
    assert.ok(secao, guia.slug);
    assert.match(secao.props.className, /max-sm:flex-col/);
    confere(secao, guia.slug);
    const tela = naTela(secao);
    const g = tela.findIndex((n) => n.type === SealedGrid);
    assert.deepEqual(tela.slice(g + 1).map((n) => n.type), ["ul"], "a lista de nomes vem depois da grade");
    const titulo = filhos(secao).find((n) => n.type === SectionHead);
    assert.equal(titulo.props.size, "xs");
    // O link do título vai para o fim (order-last) e vem antes dela no HTML: a lista de nomes
    // também precisa de order-last para o link ficar logo depois da grade.
    assert.equal(titulo.props.actionBelowOnMobile, true);
    assert.equal(ordem(tela.at(-1)), Infinity, "o link do título fica entre a grade e a lista de nomes");
  }
});

test("G744: no guia sem salto, a prateleira fica como antes", async () => {
  const semSalto = GUIDES.filter((g) => g.shelf && !g.shelf.jump);
  let vistos = 0;
  for (const guia of semSalto) {
    const secao = secaoDaGrade(await GuiaPage(params({ slug: guia.slug })));
    if (!secao) continue;
    vistos++;
    assert.equal(secao.props.className, "mt-10", guia.slug);
    const titulo = filhos(secao).find((n) => n.type === SectionHead);
    assert.equal(titulo.props.size, "md");
    assert.equal(titulo.props.eyebrowDesktopOnly, false);
    assert.equal(titulo.props.actionBelowOnMobile, false);
  }
  assert.ok(vistos > 0);
});

/* ── As peças: o título xs e a foto de 148 px só no celular ───────────────── */

test("SectionHead: o tamanho xs, o subtítulo só no computador e o link depois da grade no celular", () => {
  const html = renderToStaticMarkup(
    createElement(SectionHead, {
      title: "Selados em estoque",
      eyebrow: "LACRADO",
      size: "xs",
      eyebrowDesktopOnly: true,
      actionBelowOnMobile: true,
      action: { label: "VER TODOS ›", href: "/selado" },
    }),
  );
  assert.match(html, /text-\[22px\] sm:text-\[38px\]/);
  assert.match(html, /mb-3 sm:mb-6 flex flex-wrap items-end justify-between gap-3 max-sm:contents/);
  assert.match(html, /class="[^"]*max-sm:hidden[^"]*">LACRADO</);
  assert.match(html, /max-sm:order-last max-sm:mt-3 max-sm:self-start/);
  // As mesmas palavras do HTML.
  assert.ok(html.includes("Selados em estoque") && html.includes("LACRADO") && html.includes("VER TODOS ›"));
  // Sem as props, nada muda.
  const antes = renderToStaticMarkup(
    createElement(SectionHead, { title: "T", eyebrow: "E", size: "md", action: { label: "A", href: "/" } }),
  );
  assert.doesNotMatch(antes, /max-sm:/);
});

test("SealedCard: a foto baixa é de 148 px só abaixo de 640, e sem a prop fica em 196", () => {
  const item = catalogo.sealed[0];
  const baixa = renderToStaticMarkup(createElement(SealedCard, { item, shortPhoto: true }));
  const normal = renderToStaticMarkup(createElement(SealedCard, { item }));
  assert.match(baixa, /h-\[148px\] sm:h-\[196px\]/);
  assert.doesNotMatch(normal, /h-\[148px\]/);
  assert.match(normal, /h-\[196px\]/);
});

test("SealedGrid: a foto baixa chega a todo card da grade, também com a prioridade da G601", () => {
  const list = catalogo.sealed.slice(0, 3);
  const conta = (html) => (html.match(/h-\[148px\] sm:h-\[196px\]/g) ?? []).length;
  assert.equal(conta(renderToStaticMarkup(createElement(SealedGrid, { list, shortPhoto: true }))), 3);
  assert.equal(conta(renderToStaticMarkup(createElement(SealedGrid, { list, shortPhoto: true, priorityCount: 2 }))), 3);
  assert.equal(conta(renderToStaticMarkup(createElement(SealedGrid, { list }))), 0);
});

// A trilha de 640 a 1023 px fica inteira: o último pedaço some só abaixo de 640.
const trilhaDe = (arvore) => {
  let achou = null;
  const anda = (n) => {
    if (achou || !ehElemento(n)) return;
    if (n.type === Breadcrumb) achou = n;
    else filhos(n).forEach(anda);
  };
  anda({ type: Fragment, props: { children: arvore } });
  return achou;
};

test("Breadcrumb: o pedaço hideOnMobile some só abaixo de 640, e a trilha fica inteira de 640 para cima", () => {
  const html = renderToStaticMarkup(
    createElement(Breadcrumb, { items: [{ label: "ACESSORIOS", href: "/acessorios" }, { label: "SLEEVES", hideOnMobile: true }] }),
  );
  const m = html.match(/<span class="([^"]*)"><span class="mx-1\.5 text-faint">&gt;<\/span><span class="text-brand-soft">SLEEVES<\/span><\/span>/);
  assert.ok(m, html);
  const some = m[1].split(/\s+/).filter((c) => /(^|:)hidden$/.test(c));
  assert.deepEqual(some, ["max-sm:hidden"], "só abaixo de 640");
  assert.doesNotMatch(m[1], /(^|\s)(max-)?(md|lg|xl):/, "nada muda de 640 a 1023 nem acima");
});

test("G742: nas prateleiras, coleções e acessórios, o último pedaço da trilha usa hideOnMobile, não desktopOnly", async () => {
  const arvores = [];
  for (const s of liveShelves(catalogo.sealed)) arvores.push(await SeladoPage(params({ slug: s.shelf.game, colecao: s.shelf.slug })));
  for (const c of liveCollections(catalogo.sealed)) arvores.push(await SeladoPage(params({ slug: c.collection.game, colecao: c.collection.slug })));
  for (const { category } of liveCategories(catalogo.accessories)) arvores.push(await AcessoriosPage(params({ categoria: category.slug })));
  for (const arvore of arvores) {
    const itens = trilhaDe(arvore).props.items;
    const ultimo = itens[itens.length - 1];
    assert.equal(ultimo.hideOnMobile, true, ultimo.label);
    assert.ok(!ultimo.desktopOnly, ultimo.label);
    assert.ok(itens.slice(0, -1).every((i) => !i.hideOnMobile && !i.desktopOnly), "o resto da trilha aparece");
  }
});
