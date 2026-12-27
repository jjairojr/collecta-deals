import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G1052 (design.md, "G1052 + G1003 OP18"): a busca de uma coleção de One Piece que acha só
// cartas, sem nenhum selado dela à venda, ganha abaixo de "N produtos em estoque" a linha "Não
// temos selado da OP14 agora. Pergunte no WhatsApp se a loja consegue trazer." Catálogo inventado.
const faz = (fonte) => ({ url: `data:text/javascript,${encodeURIComponent(fonte)}`, shortCircuit: true });
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "next/link") {
      return faz(`import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
        export default ({ href, children, prefetch, ...p }) => createElement("a", { href, ...p }, children);`);
    }
    if (spec === "next/image") {
      return faz("export default () => null");
    }
    if (spec === "next/navigation") {
      return faz(`export const useSearchParams = () => new URLSearchParams("");
        export const useRouter = () => ({ replace() {}, push() {} }); export const usePathname = () => "/buscar";`);
    }
    if (spec === "@/lib/cart") {
      return faz(`const n = () => {}; export const useCart = () => ({ lines: [], soldOut: [], count: 0, total: 0,
        lastAdded: null, add: n, ensure: n, setQty: n, remove: n, clear: n, settle: n, reprice: n, cap: n });`);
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

const { createElement: h } = await import("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const { searchCatalog, missingSealed } = await import("../lib/search.ts");
const { whatsappURL } = await import("../lib/whatsapp.ts");
const { default: Results } = await import("../components/search/Results.tsx");
const { default: NoResults } = await import("../components/search/NoResults.tsx");

const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const texto = (html) =>
  html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, "").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/\s+/g, " ").trim();
const LINHA = (code) => `Não temos selado da ${code} agora. Pergunte no WhatsApp se a loja consegue trazer.`;

let n = 0;
const carta = (name, set, number, extra = {}) => ({
  kind: "single", slug: `carta-${++n}`, sku: `c${n}`, game: "onepiece", gameLabel: "One Piece", name, set, number,
  condition: "NM", language: "EN", price: 1990, qty: 1, ...extra,
});
const selado = (name, extra = {}) => ({
  kind: "sealed", slug: `selado-${++n}`, sku: `s${n}`, game: "onepiece", gameLabel: "One Piece", name, set: "",
  meta: "", price: 80000, qty: 2, ...extra,
});
const acessorio = (name) => ({ ...selado(name), kind: "accessory", game: "acessorios", gameLabel: "Acessórios" });
const catalogo = ({ singles = [], sealed = [], accessories = [], soldOut = {} } = {}) => ({
  singles, sealed, accessories,
  soldOut: { singles: [], sealed: [], accessories: [], ...soldOut },
  redirects: new Map(), games: [], navGames: [], live: false, freeShippingMinBRL: 0, freeShippingBooster: null,
  pixInSite: true, cardInSite: true,
});

const CARTAS_OP14 = [carta("Luffy Inventado", "OP14", "OP14-001"), carta("Zoro Inventado", "OP14", "OP14-034")];
// Outra coleção à venda: a regra é por coleção, não "nenhum selado no site".
const CAIXA_OP18 = selado("Booster Box One Piece OP18 Inventada");

const busca = (cat, term) => {
  const result = searchCatalog(cat, term);
  return { result, code: missingSealed(cat, term, result) };
};
const tela = (term, result, code) =>
  renderToStaticMarkup(h(Results, { term, result, tipo: "", ordem: "", missingSealed: code }));

test("G1052.1: \"op14\" com 2 cartas OP14 e nenhum selado mostra a linha, logo abaixo de \"N produtos em estoque\"", () => {
  const cat = catalogo({ singles: CARTAS_OP14, sealed: [CAIXA_OP18] });
  const { result, code } = busca(cat, "op14");
  assert.equal(result.singles.length, 2);
  assert.equal(result.sealed.length, 0);
  assert.equal(code, "OP14");

  const html = tela("op14", result, code);
  const status = html.indexOf('role="status"');
  const linha = html.indexOf("Não temos selado da OP14 agora.");
  assert.ok(status > 0 && linha > status, "a linha vem depois do status");
  assert.match(texto(html), /2 produtos em estoque ?Não temos selado da OP14 agora\. Pergunte no WhatsApp se a loja consegue trazer\./);
  assert.equal(html.split("Não temos selado").length, 2, "uma vez só");

  // Na grade "Tudo" (carta e acessório), a linha fica antes da barra Tudo / Cartas / Acessórios.
  const mista = catalogo({ singles: CARTAS_OP14, accessories: [acessorio("Sleeve OP14 Inventada")] });
  const tudo = busca(mista, "op14");
  assert.equal(tudo.code, "OP14");
  const grade = tela("op14", tudo.result, tudo.code);
  const nav = grade.indexOf('aria-label="Tipo de produto"');
  const l2 = grade.indexOf("Não temos selado da OP14 agora.");
  assert.ok(grade.indexOf('role="status"') < l2 && l2 < nav, "status, linha e depois a barra de tipos");

  // Sem o código, a tela fica como era.
  assert.doesNotMatch(tela("op14", result, undefined), /Não temos selado/);
  // A página calcula a linha e passa para a lista; o NoResults não recebe nada.
  const pagina = le("app/buscar/page.tsx");
  assert.match(pagina, /<Results[\s\S]*?missingSealed=\{missingSealed\(catalog, term, result\)\}[\s\S]*?\/>/);
  assert.equal(pagina.split("missingSealed(").length, 2);
});

test("G1052.2: \"OP-14\", \"op 14\" e o código com 1 palavra de selado dão o mesmo; ST e EB também", () => {
  const cat = catalogo({ singles: CARTAS_OP14, sealed: [CAIXA_OP18] });
  for (const term of ["OP-14", "op 14", "Op14", " op14 "]) {
    assert.equal(busca(cat, term).code, "OP14", term);
  }
  // Com a palavra de selado, a busca do site hoje não acha carta (a carta não tem "caixa"):
  // a regra aceita o termo, e quem decide é a condição de achar carta.
  const { result } = busca(cat, "op14");
  for (const term of ["caixa op14", "booster op14", "op14 box", "display OP-14", "pacote op 14", "selado op14", "boosters op14"]) {
    assert.equal(missingSealed(cat, term, result), "OP14", term);
  }
  assert.equal(searchCatalog(cat, "caixa op14").total, 0, "caixa op14 hoje vai para a tela sem resultado");
  // G1375: duas palavras de selado também são a busca da coleção ("op09 booster box").
  assert.equal(missingSealed(cat, "booster box op14", result), "OP14");
  // Uma palavra que não é de selado, ainda não.
  assert.equal(missingSealed(cat, "caixa op14 japonesa", result), undefined);

  const st = catalogo({ singles: [carta("Zoro Deck Inventado", "ST-32", "ST32-001")] });
  for (const term of ["st-32", "ST32", "st 32"]) {
    assert.equal(busca(st, term).code, "ST-32", term);
  }
  const eb = catalogo({ singles: [carta("Nami Inventada", "EB03", "EB03-010")] });
  assert.equal(busca(eb, "eb03").code, "EB03");
  const prb = catalogo({ singles: [carta("Ace Inventado", "PRB2", "PRB02-005")] });
  assert.equal(busca(prb, "prb2").code, "PRB2");
});

test("G1052.3: uma caixa OP14 à venda tira a linha, mesmo que a busca não traga a caixa", () => {
  const caixa = selado("Booster Box One Piece OP-14 Inventada");
  const cat = catalogo({ singles: CARTAS_OP14, sealed: [CAIXA_OP18, caixa] });
  const { result, code } = busca(cat, "op14");
  assert.equal(result.sealed.length, 1);
  assert.equal(code, undefined);
  // O catálogo inteiro conta: o resultado sem selado, mas a caixa à venda no site.
  const soCartas = searchCatalog(catalogo({ singles: CARTAS_OP14 }), "op14");
  assert.equal(missingSealed(cat, "op14", soCartas), undefined);
  // O nome sem espaço e sem hífen: "OP 14" e "OP-14" são a OP14; "ST-32 - Zoro" é a ST-32.
  const espacada = catalogo({ singles: CARTAS_OP14, sealed: [selado("ONE PIECE OP 14 Inventado DOUBLE PACK")] });
  assert.equal(missingSealed(espacada, "op14", soCartas), undefined);
  // A busca acha o selado pela sigla do cadastro, sem a sigla no nome: também sem linha.
  const pelaSigla = catalogo({ singles: CARTAS_OP14, sealed: [selado("Booster Box The Azure Sea Inventada", { set: "OP14" })] });
  const r = busca(pelaSigla, "op14");
  assert.equal(r.result.sealed.length, 1);
  assert.equal(r.code, undefined);
  const deck = catalogo({ sealed: [selado("Deck Inicial - ST-32 - Zoro Inventado")] });
  const cartasSt = searchCatalog(catalogo({ singles: [carta("Zoro Deck Inventado", "ST-32", "ST32-001")] }), "st-32");
  assert.equal(missingSealed(deck, "st-32", cartasSt), undefined);
});

test("G1052.4: uma caixa OP14 em pré-venda também tira a linha", () => {
  const pre = selado("Booster Box One Piece OP-14 Inventada", { shipsFrom: "2027-01-20" });
  const cat = catalogo({ singles: CARTAS_OP14, sealed: [pre] });
  assert.equal(busca(cat, "op14").code, undefined);
  const soCartas = searchCatalog(catalogo({ singles: CARTAS_OP14 }), "op14");
  assert.equal(missingSealed(cat, "op14", soCartas), undefined);
});

test("G1052.5: a caixa OP14 esgotada, com cartas em estoque, deixa a linha", () => {
  const esgotada = { ...selado("Booster Box One Piece OP14 Inventada"), qty: 0, soldOut: true };
  const cat = catalogo({ singles: CARTAS_OP14, sealed: [CAIXA_OP18], soldOut: { sealed: [esgotada] } });
  const { result, code } = busca(cat, "op14");
  assert.equal(result.singles.length, 2);
  assert.equal(code, "OP14");
  assert.match(texto(tela("op14", result, code)), new RegExp(LINHA("OP14").replace(/\./g, "\\.")));
});

test("G1052.6: com nome de carta ou número, não tem linha", () => {
  const cat = catalogo({ singles: CARTAS_OP14 });
  for (const term of ["luffy op14", "op14 luffy", "op14-034", "op14 034", "OP14-001", "zoro op 14"]) {
    const { result, code } = busca(cat, term);
    assert.ok(result.singles.length > 0, `${term} acha carta`);
    assert.equal(code, undefined, term);
  }
});

test("G1052.7: código que o site não conhece não tem linha", () => {
  const cat = catalogo({ singles: [carta("op99 Inventada", "OP99", "OP99-001")] });
  for (const term of ["op99", "OP-99", "eb04x", "op1"]) {
    assert.equal(missingSealed(cat, term, searchCatalog(cat, "op99")), undefined, term);
  }
  assert.ok(searchCatalog(cat, "op99").singles.length > 0);
});

test("G1052.8: Pokémon e Riftbound não têm linha", () => {
  const pk = (set) => carta(`Pikachu Inventado ${set}`, set, `${set}-001`, { game: "pokemon", gameLabel: "Pokémon" });
  for (const set of ["SV9", "SV1"]) {
    const cat = catalogo({ singles: [pk(set)] });
    const { result, code } = busca(cat, set.toLowerCase());
    assert.equal(result.singles.length, 1, set);
    assert.equal(result.sealed.length, 0, set);
    assert.equal(code, undefined, set);
  }
  const rb = catalogo({ singles: [carta("Jinx Inventada", "OGN", "OGN-001", { game: "riftbound", gameLabel: "Riftbound" })] });
  assert.equal(busca(rb, "ogn").code, undefined);
});

test("G1052.9: \"op14\" sem carta não tem linha, e a tela sem resultado fica a de sempre", () => {
  const cat = catalogo({ sealed: [CAIXA_OP18] });
  const { result, code } = busca(cat, "op14");
  assert.equal(result.total, 0);
  assert.equal(code, undefined);
  // A página só usa a linha dentro do "if (result.total > 0)".
  const pagina = le("app/buscar/page.tsx");
  const lista = pagina.slice(pagina.indexOf("if (result.total > 0) {"), pagina.indexOf("const cap = priceCap(term);"));
  assert.match(lista, /missingSealed\(catalog, term, result\)/);
  // A tela sem resultado tem a regra dela (G1053), sem a linha nem o link desta.
  assert.doesNotMatch(pagina.slice(pagina.indexOf("const cap = priceCap(term);")), /missingSealed\(|<MissingSealed/);
  assert.doesNotMatch(le("components/search/NoResults.tsx"), /<MissingSealed\b|Pergunte no WhatsApp/);
  const html = renderToStaticMarkup(h(NoResults, { term: "op14", parts: result.parts, catalog: cat }));
  assert.match(texto(html), /Não achamos “op14”/);
  assert.doesNotMatch(html, /Não temos selado/);
});

test("G1052.10: o link abre o WhatsApp com a mensagem do desenho, e nada promete aviso", () => {
  const cat = catalogo({ singles: CARTAS_OP14 });
  const { result, code } = busca(cat, "op 14");
  const html = tela("op 14", result, code);
  const href = whatsappURL("Procurei selado da OP14 no site e não achei. Vocês conseguem trazer?").replace(/&/g, "&amp;");
  const link = html.match(/<a[^>]*>Pergunte no WhatsApp<\/a>/)?.[0] ?? "";
  assert.ok(link.includes(`href="${href}"`), link);
  assert.match(link, /target="_blank"/);
  const fonte = le("components/search/MissingSealed.tsx");
  assert.match(fonte, /ASK_TO_BRING_ORIGIN = "busca_colecao"/);
  assert.match(fonte, /origin=\{ASK_TO_BRING_ORIGIN\}/);
  const linha = texto(html).match(/Não temos selado[^]*?trazer\./)?.[0];
  assert.equal(linha, LINHA("OP14"));
  assert.doesNotMatch(linha, /avis|quando chegar|chega|data|prazo/i);
  assert.doesNotMatch(le("components/search/MissingSealed.tsx"), /avis/i);
});
